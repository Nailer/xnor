// Run the gas helper locally, against the anvil fork: node scripts/relayer-dev.ts
// Reads the relayer key from contracts/.env (never printed) and serves http://127.0.0.1:8788/api/relay.
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';

const env = readFileSync(new URL('../../contracts/.env', import.meta.url), 'utf8');
for (const line of env.split('\n')) {
  const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
  if (m && m[1] === 'RELAYER_PRIVATE_KEY') process.env.RELAYER_PRIVATE_KEY ??= m[2].trim();
}
const local = JSON.parse(readFileSync(new URL('../../contracts/deployments/local.json', import.meta.url), 'utf8'));
process.env.XLAYER_RPC_URL ??= 'http://127.0.0.1:8545';
process.env.XNOR_ADDRESS ??= local.xnor;

const api = (await import('../api/relay.ts')) as Record<string, (r: Request) => Promise<Response> | Response>;
const port = Number(process.env.PORT ?? 8788);

createServer(async (req, res) => {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const handler = api[req.method ?? 'GET'];
  const response = handler
    ? await handler(
        new Request(`http://127.0.0.1${req.url}`, {
          method: req.method,
          headers: req.headers as Record<string, string>,
          body: req.method === 'POST' ? Buffer.concat(chunks) : undefined,
        }),
      )
    : new Response('Method not allowed', { status: 405 });
  res.writeHead(response.status, Object.fromEntries(response.headers));
  res.end(Buffer.from(await response.arrayBuffer()));
  console.log(req.method, req.url, response.status);
}).listen(port, '127.0.0.1', () => console.log(`gas helper on http://127.0.0.1:${port} for Xnor ${process.env.XNOR_ADDRESS}`));
