/**
 * Synthesis: program → AND-inverter graph → two-input NAND gates → TAP-02 netlist.
 *
 * The AIG hashes structurally and folds constants as it is built, so shared logic is built once. Mapping turns
 * every AND node into one NAND (whose output is the node's complement) and adds an inverter only where a positive
 * value is really needed. TAP-02 takes a circuit's outputs from its last nOut signals, so each output gets a
 * trailing gate of its own: the gate that already computes it when nothing else uses that gate, a copy otherwise.
 */
import { evaluate, type BitAlgebra, type Program } from './lang.ts';

/** Literal = node * 2 + complement. Node 0 is constant false, so literal 0 is false and literal 1 is true. */
export type Lit = number;

export class Aig {
  readonly nIn: number;
  /** fanins of AND nodes; inputs are nodes 1..nIn and have no fanins. */
  readonly f0: number[] = [];
  readonly f1: number[] = [];
  private readonly table = new Map<number, number>();

  constructor(nIn: number) {
    this.nIn = nIn;
    for (let i = 0; i <= nIn; i++) {
      this.f0.push(-1);
      this.f1.push(-1);
    }
  }

  input(i: number): Lit {
    return (i + 1) * 2;
  }
  isInput(node: number) {
    return node >= 1 && node <= this.nIn;
  }
  get size() {
    return this.f0.length - 1 - this.nIn;
  }

  and(a: Lit, b: Lit): Lit {
    if (a === 0 || b === 0) return 0;
    if (a === 1) return b;
    if (b === 1) return a;
    if (a === b) return a;
    if (a === (b ^ 1)) return 0;
    if (a > b) [a, b] = [b, a];
    const key = a * 0x4000000 + b;
    const hit = this.table.get(key);
    if (hit !== undefined) return hit * 2;
    const node = this.f0.length;
    this.f0.push(a);
    this.f1.push(b);
    this.table.set(key, node);
    return node * 2;
  }
}

export function aigAlgebra(g: Aig): BitAlgebra<Lit> {
  const not = (a: Lit) => a ^ 1;
  return {
    zero: 0,
    one: 1,
    not,
    and: (a, b) => g.and(a, b),
    or: (a, b) => not(g.and(not(a), not(b))),
    // The classic four-NAND XOR: t = ¬(a·b), then ¬(¬(a·t) · ¬(b·t)). As AND nodes: a·¬t and b·¬t, joined by an
    // OR. It never needs ¬a or ¬b, and it shares a·b with anything else that uses it (an adder's carry, say).
    xor: (a, b) => {
      const t = not(g.and(a, b));
      return not(g.and(not(g.and(a, t)), not(g.and(b, t))));
    },
  };
}

/** A gate input: a constant (signal 0 or 1), a circuit input, or another gate. */
export type Sig = { k: 'c'; v: 0 | 1 } | { k: 'i'; i: number } | { k: 'g'; g: number };

export interface Gate {
  a: Sig;
  b: Sig;
}

export interface Mapped {
  nIn: number;
  nOut: number;
  /** Gates in netlist order: inner gates first, then one trailing gate per output, in output order. */
  gates: Gate[];
  /** Index in `gates` where the output gates start. */
  firstOut: number;
}

/** Maps output literals of an AIG to NAND gates in TAP-02 order. */
export function mapToNand(g: Aig, outs: Lit[]): Mapped {
  const gates: Gate[] = [];
  const nandOf = new Map<number, number>(); // node → gate computing ¬node
  const invOf = new Map<number, number>(); // node → gate computing node
  const inputInv = new Map<number, number>(); // input → gate computing ¬input
  const make = (a: Sig, b: Sig) => gates.push({ a, b }) - 1;

  const nodeNand = (node: number): number => {
    let gi = nandOf.get(node);
    if (gi === undefined) {
      const a = sig(g.f0[node]);
      const b = sig(g.f1[node]);
      gi = make(a, b);
      nandOf.set(node, gi);
    }
    return gi;
  };
  const sig = (lit: Lit): Sig => {
    const node = lit >> 1;
    const neg = lit & 1;
    if (node === 0) return { k: 'c', v: neg ? 1 : 0 };
    if (g.isInput(node)) {
      if (!neg) return { k: 'i', i: node - 1 };
      let gi = inputInv.get(node);
      if (gi === undefined) {
        gi = make({ k: 'i', i: node - 1 }, { k: 'i', i: node - 1 });
        inputInv.set(node, gi);
      }
      return { k: 'g', g: gi };
    }
    if (neg) return { k: 'g', g: nodeNand(node) };
    let gi = invOf.get(node);
    if (gi === undefined) {
      const n = nodeNand(node);
      gi = make({ k: 'g', g: n }, { k: 'g', g: n });
      invOf.set(node, gi);
    }
    return { k: 'g', g: gi };
  };

  const producers = outs.map(sig);
  // An output that is just an input becomes not(not x): make that inverter now, so it counts as used.
  const buffers = producers.map((p) => (p.k === 'i' ? (sig(g.input(p.i) ^ 1) as { k: 'g'; g: number }) : null));
  const uses = new Array(gates.length).fill(0);
  for (const gt of gates) {
    if (gt.a.k === 'g') uses[gt.a.g]++;
    if (gt.b.k === 'g') uses[gt.b.g]++;
  }
  for (const b of buffers) if (b) uses[b.g] += 2;

  // Pick each output's trailing gate.
  const moved = new Set<number>();
  const trailing: Gate[] = [];
  producers.forEach((p, k) => {
    if (p.k === 'g' && uses[p.g] === 0 && !moved.has(p.g)) {
      moved.add(p.g);
      trailing.push(gates[p.g]);
    } else if (p.k === 'g') {
      trailing.push({ ...gates[p.g] }); // copy: same inputs, same answer
    } else if (p.k === 'i') {
      const inv = buffers[k]!;
      trailing.push({ a: inv, b: inv }); // not(not x)
    } else {
      const other: Sig = { k: 'c', v: p.v ? 0 : 1 };
      trailing.push({ a: other, b: other }); // nand(0,0) = 1, nand(1,1) = 0
    }
  });

  // Renumber: inner gates keep their order (minus moved ones), trailing gates go last.
  const inner = gates.map((_, i) => i).filter((i) => !moved.has(i));
  const pos = new Map<number, number>();
  inner.forEach((old, i) => pos.set(old, i));
  const remap = (s: Sig): Sig => (s.k === 'g' ? { k: 'g', g: pos.get(s.g)! } : s);
  const out: Gate[] = inner.map((i) => ({ a: remap(gates[i].a), b: remap(gates[i].b) }));
  for (const t of trailing) out.push({ a: remap(t.a), b: remap(t.b) });
  return { nIn: g.nIn, nOut: outs.length, gates: out, firstOut: inner.length };
}

/** Builds the AIG of a parsed program and maps it. */
export function synthesize(prog: Program): Mapped & { aigNodes: number } {
  const g = new Aig(prog.nIn);
  const ins: Lit[] = [];
  for (let i = 0; i < prog.nIn; i++) ins.push(g.input(i));
  const outs = evaluate(prog, aigAlgebra(g), ins);
  const mapped = mapToNand(g, outs);
  return { ...mapped, aigNodes: g.size };
}

/** Signal index of a gate input in the netlist (TAP-02 §2). */
export function signalOf(s: Sig, nIn: number): number {
  return s.k === 'c' ? s.v : s.k === 'i' ? 2 + s.i : 2 + nIn + s.g;
}

export interface NandCell {
  /** Processor holding a one-gate NAND circuit (2 inputs, 1 output). */
  cpu: string;
  id: bigint;
}

/** Processor 0 on X Layer, circuit #105: one NAND gate. Tape-outs made of REFs to it need no transistor tokens. */
export const XLAYER_NAND_CELL: NandCell = { cpu: '0x839bdd6fa7a66416a609a735e11de5411b98574e', id: 105n };

/** NAND records: 7 bytes per gate. */
export function emitNand(m: Mapped): Uint8Array {
  const out = new Uint8Array(m.gates.length * 7);
  m.gates.forEach((gt, i) => {
    const a = signalOf(gt.a, m.nIn);
    const b = signalOf(gt.b, m.nIn);
    out.set([0x00, a >> 16, (a >> 8) & 0xff, a & 0xff, b >> 16, (b >> 8) & 0xff, b & 0xff], i * 7);
  });
  return out;
}

/** REF records to a one-gate NAND cell: 37 bytes per gate. */
export function emitRef(m: Mapped, cell: NandCell = XLAYER_NAND_CELL): Uint8Array {
  const head = new Uint8Array(31);
  head[0] = 0x02;
  const cpu = cell.cpu.slice(2).padStart(40, '0');
  for (let i = 0; i < 20; i++) head[1 + i] = parseInt(cpu.slice(i * 2, i * 2 + 2), 16);
  let id = cell.id;
  for (let i = 7; i >= 0; i--) {
    head[21 + i] = Number(id & 0xffn);
    id >>= 8n;
  }
  head[29] = 2;
  head[30] = 1;
  const out = new Uint8Array(m.gates.length * 37);
  m.gates.forEach((gt, i) => {
    const a = signalOf(gt.a, m.nIn);
    const b = signalOf(gt.b, m.nIn);
    out.set(head, i * 37);
    out.set([a >> 16, (a >> 8) & 0xff, a & 0xff, b >> 16, (b >> 8) & 0xff, b & 0xff], i * 37 + 31);
  });
  return out;
}
