/**
 * TAP-02: TapeOut circuit netlist format and evaluation semantics.
 *
 * A TypeScript port of the TAP's reference implementation (assets/tap-02/reference.py, MIT): decoder, encoder,
 * well-formedness check, one-beat evaluator and LSB-first bit packing. Every function follows the Specification
 * section named in its comment. A word-parallel evaluator computes 32 rows of a truth table per pass.
 */

export const NAND = 0x00;
export const LATCH = 0x01;
export const REF = 0x02;
export const MAX_SIGNALS = 1 << 24;
export const MAX_PINS = 1 << 16;
const MAX_GATES = 2 ** 32 - 1;

/** The version of TAP-02 these tools implement (§7, requirement 4). */
export const TAP02_VERSION = 'TAP-02 draft, updated 2026-10-04';

export class IllFormed extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'IllFormed';
  }
}

export interface Element {
  op: typeof NAND | typeof LATCH | typeof REF;
  /** NAND: [a, b]; LATCH: [d]; REF: its inputs. */
  ins: number[];
  /** REF only: lowercase 0x-address of the processor and the circuit id. */
  cpu?: string;
  cid?: bigint;
  nOut: number;
  /** Index of the first signal this element produces. */
  firstOut: number;
  /** Byte offset of the record in the netlist. */
  at: number;
}

export interface Circuit {
  nIn: number;
  nOut: number;
  elements: Element[];
  nSignals: number;
  /** REF targets, keyed by refKey(cpu, cid). */
  subs: Map<string, Circuit>;
  nState: number;
  nGates: number;
  stateBase: number[];
}

export const refKey = (cpu: string, cid: bigint) => `${cpu.toLowerCase()}#${cid}`;

/** §2: decode records. Checks record lengths before reading (§7, requirement 2). */
export function decode(data: Uint8Array, nIn: number): Element[] {
  let p = 0;
  let next = 2 + nIn;
  const els: Element[] = [];
  const take = (k: number) => {
    if (p + k > data.length) throw new IllFormed(`truncated record at byte ${p}`);
    const b = data.subarray(p, p + k);
    p += k;
    return b;
  };
  const u24 = () => {
    const b = take(3);
    return (b[0] << 16) | (b[1] << 8) | b[2];
  };
  while (p < data.length) {
    const at = p;
    const op = take(1)[0];
    let e: Element;
    if (op === NAND) {
      e = { op: NAND, ins: [u24(), u24()], nOut: 1, firstOut: 0, at };
    } else if (op === LATCH) {
      e = { op: LATCH, ins: [u24()], nOut: 1, firstOut: 0, at };
    } else if (op === REF) {
      const cpu = '0x' + toHex(take(20));
      const cid = BigInt('0x' + toHex(take(8)));
      const ni = take(1)[0];
      const no = take(1)[0];
      const ins: number[] = [];
      for (let i = 0; i < ni; i++) ins.push(u24());
      e = { op: REF, ins, cpu, cid, nOut: no, firstOut: 0, at };
    } else {
      throw new IllFormed(`unknown opcode 0x${op.toString(16).padStart(2, '0')} at byte ${p - 1}`);
    }
    e.firstOut = next;
    next += e.nOut;
    els.push(e);
  }
  return els;
}

/** §2: encode records back to bytes. */
export function encode(els: Element[]): Uint8Array {
  const out: number[] = [];
  const u24 = (v: number) => out.push((v >> 16) & 0xff, (v >> 8) & 0xff, v & 0xff);
  for (const e of els) {
    out.push(e.op);
    if (e.op === REF) {
      out.push(...fromHex(e.cpu!.slice(2).padStart(40, '0')));
      out.push(...fromHex(e.cid!.toString(16).padStart(16, '0')));
      out.push(e.ins.length, e.nOut);
    }
    for (const s of e.ins) u24(s);
  }
  return Uint8Array.from(out);
}

export type Resolver = (cpu: string, cid: bigint) => Circuit | null | undefined;

/** §3: decode and check well-formedness. REF targets come from `resolve` (already loaded circuits). */
export function load(data: Uint8Array, nIn: number, nOut: number, resolve?: Resolver): Circuit {
  if (!(nIn >= 0 && nIn <= MAX_PINS && nOut >= 1 && nOut <= MAX_PINS)) {
    throw new IllFormed(nOut === 0 ? 'no outputs' : 'too many pins');
  }
  const els = decode(data, nIn);
  const nSignals = 2 + nIn + els.reduce((n, e) => n + e.nOut, 0);
  if (nSignals > MAX_SIGNALS) throw new IllFormed('more than 2^24 signals');
  if (nSignals - 2 - nIn < nOut) throw new IllFormed('too few signals for outputs');
  const c: Circuit = { nIn, nOut, elements: els, nSignals, subs: new Map(), nState: 0, nGates: 0, stateBase: [] };
  for (const e of els) {
    for (const s of e.ins) {
      const limit = e.op === LATCH ? nSignals : e.firstOut;
      if (s >= limit) {
        throw new IllFormed(e.op === LATCH ? 'LATCH d out of range' : `${e.op === NAND ? 'NAND' : 'REF'}: future signal`);
      }
    }
    c.stateBase.push(c.nState);
    if (e.op === LATCH) {
      c.nState += 1;
    } else if (e.op === REF) {
      if (!resolve) throw new IllFormed('REF without a resolver');
      const sub = resolve(e.cpu!, e.cid!);
      if (!sub) throw new IllFormed('REF: target not a registered CPU or no circuit');
      if (sub.nIn !== e.ins.length || sub.nOut !== e.nOut) throw new IllFormed('REF: pin mismatch');
      if (sub.nState > MAX_SIGNALS) throw new IllFormed('REF size');
      c.subs.set(refKey(e.cpu!, e.cid!), sub);
      c.nState += sub.nState;
      c.nGates += sub.nGates;
    }
  }
  c.nGates += els.filter((e) => e.op !== REF).length;
  if (c.nState > MAX_SIGNALS || c.nGates > MAX_GATES) throw new IllFormed('size overflow');
  return c;
}

/** §4: one beat. `state` and `inputs` are bit arrays. Returns the new state and the outputs. */
export function beat(c: Circuit, state: number[], inputs: number[]): { newState: number[]; outputs: number[] } {
  if (state.length !== c.nState || inputs.length !== c.nIn) throw new Error('wrong vector length');
  const a: number[] = [0, 1, ...inputs];
  const newState = state.slice();
  c.elements.forEach((e, i) => {
    const base = c.stateBase[i];
    if (e.op === NAND) a.push(1 - (a[e.ins[0]] & a[e.ins[1]]));
    else if (e.op === LATCH) a.push(state[base]);
    else {
      const sub = c.subs.get(refKey(e.cpu!, e.cid!))!;
      const r = beat(
        sub,
        state.slice(base, base + sub.nState),
        e.ins.map((s) => a[s]),
      );
      for (let k = 0; k < sub.nState; k++) newState[base + k] = r.newState[k];
      a.push(...r.outputs);
    }
  });
  c.elements.forEach((e, i) => {
    if (e.op === LATCH) newState[c.stateBase[i]] = a[e.ins[0]];
  });
  return { newState, outputs: a.slice(a.length - c.nOut) };
}

/** All signal values of one combinational beat (for drawing wires). */
export function signals(c: Circuit, inputs: number[]): number[] {
  if (c.nState !== 0) throw new Error('has latch: use step');
  const a: number[] = [0, 1, ...inputs];
  for (const e of c.elements) {
    if (e.op === NAND) a.push(1 - (a[e.ins[0]] & a[e.ins[1]]));
    else if (e.op === REF) {
      const sub = c.subs.get(refKey(e.cpu!, e.cid!))!;
      a.push(...beat(sub, [], e.ins.map((s) => a[s])).outputs);
    } else throw new Error('has latch: use step');
  }
  return a;
}

/** §5: pack bits LSB first into ceil(n/8) bytes. */
export function pack(bits: number[]): Uint8Array {
  const out = new Uint8Array((bits.length + 7) >> 3);
  bits.forEach((v, i) => {
    if (v) out[i >> 3] |= 1 << (i & 7);
  });
  return out;
}

/** §5: unpack as the deployed evaluator reads: missing bytes read as 0, extra bytes and bits are ignored. */
export function unpack(data: Uint8Array, n: number): number[] {
  const bits: number[] = [];
  for (let i = 0; i < n; i++) bits.push(i >> 3 < data.length ? (data[i >> 3] >> (i & 7)) & 1 : 0);
  return bits;
}

/** Input row r as bits: input i is bit i of r. */
export function rowBits(row: number, nIn: number): number[] {
  const bits: number[] = [];
  for (let i = 0; i < nIn; i++) bits.push(Math.floor(row / 2 ** i) % 2);
  return bits;
}

/**
 * Word-parallel truth table of a combinational circuit: 32 rows per pass. Returns, for each row, the packed
 * outputs (ceil(nOut/8) bytes), concatenated in row order — the same layout Xnor stores on chain.
 */
export function truthTable(c: Circuit): Uint8Array {
  if (c.nState !== 0) throw new Error('has latch: use step');
  if (c.nIn > 20) throw new Error('too many inputs for a full truth table');
  const rows = 2 ** c.nIn;
  const rb = (c.nOut + 7) >> 3;
  const out = new Uint8Array(rows * rb);
  for (let base = 0; base < rows; base += 32) {
    const lanes = Math.min(32, rows - base);
    const mask = lanes === 32 ? 0xffffffff : (2 ** lanes - 1) >>> 0;
    const ins: number[] = [];
    for (let i = 0; i < c.nIn; i++) {
      let w = 0;
      for (let k = 0; k < lanes; k++) if (Math.floor((base + k) / 2 ** i) % 2) w |= 1 << k;
      ins.push(w >>> 0);
    }
    const outs = wordBeat(c, ins, mask);
    for (let k = 0; k < lanes; k++) {
      for (let o = 0; o < c.nOut; o++) if ((outs[o] >>> k) & 1) out[(base + k) * rb + (o >> 3)] |= 1 << (o & 7);
    }
  }
  return out;
}

function wordBeat(c: Circuit, ins: number[], mask: number): number[] {
  const a: number[] = [0, mask, ...ins];
  for (const e of c.elements) {
    if (e.op === NAND) a.push((~(a[e.ins[0]] & a[e.ins[1]]) & mask) >>> 0);
    else if (e.op === REF) a.push(...wordBeat(c.subs.get(refKey(e.cpu!, e.cid!))!, e.ins.map((s) => a[s]), mask));
    else throw new Error('has latch: use step');
  }
  return a.slice(a.length - c.nOut);
}

/** Longest path in gates from any input to any output (REFs count their own depth). */
export function depth(c: Circuit): number {
  const d: number[] = new Array(2 + c.nIn).fill(0);
  for (const e of c.elements) {
    if (e.op === NAND) d.push(Math.max(d[e.ins[0]], d[e.ins[1]]) + 1);
    else if (e.op === LATCH) d.push(0);
    else {
      const sub = c.subs.get(refKey(e.cpu!, e.cid!))!;
      const inner = depth(sub);
      const from = Math.max(0, ...e.ins.map((s) => d[s]));
      for (let k = 0; k < e.nOut; k++) d.push(from + inner);
    }
  }
  return Math.max(0, ...d.slice(d.length - c.nOut));
}

export function toHex(b: Uint8Array): string {
  let s = '';
  for (const x of b) s += x.toString(16).padStart(2, '0');
  return s;
}

export function fromHex(hex: string): Uint8Array {
  const h = hex.startsWith('0x') ? hex.slice(2) : hex;
  if (h.length % 2 !== 0 || /[^0-9a-fA-F]/.test(h)) throw new Error('bad hex');
  const out = new Uint8Array(h.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(h.slice(i * 2, i * 2 + 2), 16);
  return out;
}
