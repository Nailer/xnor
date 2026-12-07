// Compiles the demo specs and circuits into src/lib/specs/demo.json, which the web app, the fork test and the
// seed script all read. Run: node scripts/specs.ts
import { writeFileSync } from 'node:fs';
import { compile } from '../src/lib/xnorlang/index.ts';
import { toHex } from '../src/lib/tap02.ts';

const specs = [
  {
    slug: 'majority',
    label: 'Majority of three',
    name: 'Majority of three',
    blurb: 'Yes when at least two of three voters say yes. The classic tie-breaker for a three-person group.',
    source: '// Yes when at least two of three friends say yes\nin a, b, c\nout yes = (a and b) or (a and c) or (b and c)',
  },
  {
    slug: 'adult',
    label: 'Adult check',
    name: 'Adult check (age 18 or more)',
    blurb: 'A 7-bit age goes in; yes comes out when it is 18 or more. The gate an app puts in front of age-limited features.',
    source: '// A 7-bit age (0 to 127). Yes when 18 or more.\nin age[7]\nout adult = age >= 18',
  },
  {
    slug: 'votes4',
    label: 'Count four votes',
    name: 'Count four votes',
    blurb: 'Four yes/no votes in; how many said yes comes out, as a 3-bit number.',
    source: '// How many of four votes are yes (0 to 4)\nin v[4]\nout yes[3] = count(v)',
  },
  {
    slug: 'add2',
    label: 'Add two numbers',
    name: 'Add two 2-bit numbers',
    blurb: 'Two numbers from 0 to 3 go in; their sum, 0 to 6, comes out. The first step of every counter and score.',
    source: '// Add two 2-bit numbers\nin x[2], y[2]\nout sum[3] = x + y',
  },
  {
    slug: 'mux',
    label: 'Pick one of two',
    name: 'Pick one of two (a multiplexer)',
    blurb: 'A switch s picks which of two wires comes out: x when s is 0, y when s is 1.',
    source: '// Pick x when s is 0, y when s is 1\nin s, x, y\nout z = s ? y : x',
  },
  {
    slug: 'bigger',
    label: 'Bigger than',
    name: 'Is a bigger than b? (two 4-bit numbers)',
    blurb: 'Two numbers from 0 to 15 go in; yes comes out when the first is bigger. The rule behind every high score.',
    source: '// Is a bigger than b? (two 4-bit numbers)\nin a[4], b[4]\nout bigger = a > b',
  },
];

// The first three are always taped out and claimed at launch. The two extra wrong ones are taped out and claimed
// only when the launch wallet holds enough OKB, so more judges each have a wrong claim of their own to catch.
const circuits = [
  { slug: 'majority-6', spec: 'majority', note: 'Correct: the compiler output for the majority spec.', source: specs[0].source },
  {
    slug: 'majority-cheat',
    spec: 'majority',
    note: 'Wrong on purpose: "a and (b or c)" agrees on 7 of 8 rows but says no on row 6 (b and c yes, a no). It is the smallest claim, so it wins unless someone catches it.',
    source: '// Looks right, and is one gate smaller...\nin a, b, c\nout yes = a and (b or c)',
  },
  { slug: 'adult-gate', spec: 'adult', note: 'Correct: the compiler output for the adult check.', source: specs[1].source },
  {
    slug: 'majority-cheat-b',
    spec: 'majority',
    note: 'Wrong on purpose: "b and (a or c)" agrees on 7 of 8 rows but says no on row 5 (a and c yes, b no).',
    source: '// Another one gate smaller...\nin a, b, c\nout yes = b and (a or c)',
  },
  {
    slug: 'majority-cheat-c',
    spec: 'majority',
    note: 'Wrong on purpose: "c and (a or b)" agrees on 7 of 8 rows but says no on row 3 (a and b yes, c no).',
    source: '// And one more...\nin a, b, c\nout yes = c and (a or b)',
  },
];

const out = {
  generated: 'node scripts/specs.ts',
  specs: specs.map((s) => {
    const c = compile(s.source);
    if (c.check.mismatches) throw new Error(`${s.slug}: compiler check failed`);
    return { ...s, nIn: c.nIn, nOut: c.nOut, table: '0x' + toHex(c.table!), gates: c.gates };
  }),
  circuits: circuits.map((x) => {
    const c = compile(x.source);
    return { ...x, nIn: c.nIn, nOut: c.nOut, gates: c.gates, depth: c.depth, ref: '0x' + toHex(c.ref), nand: '0x' + toHex(c.nand) };
  }),
};
writeFileSync(new URL('../src/lib/specs/demo.json', import.meta.url), JSON.stringify(out, null, 2) + '\n');
for (const s of out.specs) console.log(`spec ${s.slug}: ${s.nIn} in, ${s.nOut} out, ${s.gates} gates`);
for (const x of out.circuits) console.log(`circuit ${x.slug}: ${x.gates} gates, depth ${x.depth}, ${x.ref.length / 2 - 1} bytes as REFs`);
