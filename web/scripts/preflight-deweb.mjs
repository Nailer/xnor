// Preflight for the copy of Xnor stored on X Layer (TapeOut DeWEB).
//
//   node scripts/preflight-deweb.mjs dist-deweb
//
// Checks a build folder against the rules the TapeKit gateway applies when it serves a site:
// paths (SPEC §6), file size (350 chunks of 24,000 bytes), a known content type for every file, and no
// off-chain references in HTML or CSS (SPEC §8: the regexes below are the gateway's own, from purity.js).
// It also refuses a web build: only a build made with VITE_HOSTING=deweb talks to nothing but X Layer.
//
// Exits 1 on any problem. Nothing is sent anywhere: this only reads the folder.

import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const CHUNK = 24_000;
export const MAX_FILE = 350 * CHUNK;

/** Content types by extension. A file with any other extension is refused rather than sent as octet-stream. */
export const TYPES = {
  html: 'text/html; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  mjs: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  json: 'application/json',
  webmanifest: 'application/manifest+json',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  ico: 'image/x-icon',
  woff2: 'font/woff2',
  woff: 'font/woff',
  txt: 'text/plain; charset=utf-8',
  wasm: 'application/wasm',
};

// ── The gateway's static purity scan (TapeKit kernel purity.js, SPEC §8) ──
const ATTR = /\b(?:src|href|action|poster|data|formaction|background)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi;
const SRCSET = /\bsrcset\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
const CSS_URL = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s]*))\s*\)/gi;
const CSS_IMPORT = /@import\s+(?:"([^"]*)"|'([^']*)')/gi;
const META_REFRESH = /<meta[^>]+http-equiv\s*=\s*["']?refresh[^>]*content\s*=\s*["'][^"']*url=([^"'>\s]+)/gi;
const isExternal = (u) => /^(?:https?|wss?|ftp):/i.test(String(u).trim()) || String(u).trim().startsWith('//');

function collect(re, text) {
  const out = [];
  re.lastIndex = 0;
  let m;
  while ((m = re.exec(text))) {
    const v = (m[1] ?? m[2] ?? m[3] ?? '').trim();
    if (!v) continue;
    for (const c of re === SRCSET ? v.split(',').map((s) => s.trim().split(/\s+/)[0]) : [v]) if (isExternal(c)) out.push(c);
  }
  return out;
}
export const scanHtml = (t) => [ATTR, SRCSET, CSS_URL, CSS_IMPORT, META_REFRESH].flatMap((re) => collect(re, t));
export const scanCss = (t) => [CSS_URL, CSS_IMPORT].flatMap((re) => collect(re, t));

/** Why a site path would not be served as written, or null if it is fine (SPEC §6 normalizePath). */
export function pathProblem(p) {
  if (p !== p.normalize('NFC')) return 'is not in Unicode NFC form';
  if (/[\0-\x1f\x7f]/.test(p)) return 'has a control character';
  if (/[?#%\\]/.test(p)) return 'has ?, #, % or a backslash, which a browser cannot request as written';
  if (p.startsWith('/') || p.includes('//')) return 'is not a clean relative path';
  if (p.split('/').some((s) => s === '.' || s === '..' || s === '')) return 'has an empty, . or .. segment';
  if (/\s/.test(p)) return 'has a space';
  return null;
}

/** Read a build folder: every file with its site path, bytes, type, SHA-256 and chunk count, plus problems found. */
export function scanDir(dir) {
  const files = [];
  const problems = [];
  const walk = (d) => {
    for (const name of readdirSync(d).sort()) {
      const full = join(d, name);
      if (statSync(full).isDirectory()) walk(full);
      else {
        const path = relative(dir, full).split(sep).join('/');
        if (name === '.DS_Store') continue;
        const bytes = readFileSync(full);
        const ext = (path.match(/\.([^./]+)$/)?.[1] ?? '').toLowerCase();
        const type = TYPES[ext];
        const f = {
          path,
          bytes,
          size: bytes.length,
          type: type ?? 'application/octet-stream',
          sha256: `0x${createHash('sha256').update(bytes).digest('hex')}`,
          chunks: Math.max(1, Math.ceil(bytes.length / CHUNK)),
        };
        files.push(f);
        const bad = pathProblem(path);
        if (bad) problems.push(`${path}: the path ${bad}.`);
        if (!type) problems.push(`${path}: no content type for ".${ext}". Add it to TYPES if it belongs on chain.`);
        if (f.size === 0) problems.push(`${path}: the file is empty.`);
        if (f.size > MAX_FILE) problems.push(`${path}: ${f.size} bytes is over the ${MAX_FILE}-byte limit for one file.`);
        if (/\.html?$/i.test(path)) for (const u of scanHtml(bytes.toString('utf8'))) problems.push(`${path}: off-chain reference ${u}`);
        if (/\.css$/i.test(path)) for (const u of scanCss(bytes.toString('utf8'))) problems.push(`${path}: off-chain reference ${u}`);
        if (/\.m?js$/i.test(path) && /(?:127\.0\.0\.1|localhost):\d{2,5}/.test(bytes.toString('utf8')))
          problems.push(`${path}: points at a local node (a fork rehearsal build?). Build with npm run build:deweb.`);
      }
    }
  };
  walk(dir);
  const index = files.find((f) => f.path === 'index.html');
  if (!index) problems.push('There is no index.html at the top of the folder.');
  else if (!/<html[^>]*\sdata-hosting="deweb"/.test(index.bytes.toString('utf8')))
    problems.push('index.html is a web build (it would call the gas helper and other nodes). Build with npm run build:deweb.');
  return { files, problems };
}

const kb = (n) => `${(n / 1000).toFixed(1)} kB`;

function main() {
  const dir = process.argv[2] ?? 'dist-deweb';
  const { files, problems } = scanDir(dir);
  const total = files.reduce((s, f) => s + f.size, 0);
  const chunks = files.reduce((s, f) => s + f.chunks, 0);
  const width = Math.max(...files.map((f) => f.path.length));
  for (const f of [...files].sort((a, b) => b.size - a.size))
    console.log(`  ${f.path.padEnd(width)}  ${kb(f.size).padStart(9)}  ${String(f.chunks).padStart(3)} chunk${f.chunks > 1 ? 's' : ' '}  ${f.type}`);
  console.log(`\n${files.length} files, ${kb(total)}, ${chunks} chunks of up to ${CHUNK.toLocaleString('en-US')} bytes.`);
  if (problems.length) {
    console.error(`\nNot ready for DeWEB:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
    process.exit(1);
  }
  console.log('Ready for DeWEB: paths, sizes and types are valid, and nothing in HTML or CSS points off chain.');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) main();
