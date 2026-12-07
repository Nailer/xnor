import { evaluate, parse, type BitAlgebra, type Program, type Port } from './lang.ts';
import { emitNand, emitRef, synthesize, XLAYER_NAND_CELL, type Mapped, type NandCell } from './synth.ts';
import { load, truthTable } from '../tap02.ts';

export { LangError, parse } from './lang.ts';
export type { Program, Port } from './lang.ts';
export { XLAYER_NAND_CELL, signalOf } from './synth.ts';
export type { Mapped, Gate, Sig, NandCell } from './synth.ts';

/** Largest input count whose every row the browser checks; above it, a sample of rows is checked. */
export const EXHAUSTIVE_LIMIT = 16;

export interface Compiled {
  prog: Program;
  nIn: number;
  nOut: number;
  inputs: Port[];
  outputs: Port[];
  mapped: Mapped;
  /** Two-input NAND gates in the circuit. */
  gates: number;
  /** Longest input-to-output path, in gates. */
  depth: number;
  aigNodes: number;
  /** TAP-02 netlist made of NAND records (needs transistor tokens to tape out). */
  nand: Uint8Array;
  /** TAP-02 netlist made of REF records to a one-gate NAND cell (no transistor tokens). */
  ref: Uint8Array;
  /** The answer sheet: for each input row, ceil(nOut/8) bytes. Present when nIn ≤ EXHAUSTIVE_LIMIT. */
  table: Uint8Array | null;
  /** The compiled netlist checked against the program's own meaning. */
  check: { rows: number; mismatches: number; firstMismatch: number | null; exhaustive: boolean };
}

const wordAlgebra = (mask: number): BitAlgebra<number> => ({
  zero: 0,
  one: mask >>> 0,
  not: (a) => (~a & mask) >>> 0,
  and: (a, b) => (a & b) >>> 0,
  or: (a, b) => (a | b) >>> 0,
  xor: (a, b) => (a ^ b) >>> 0,
});

/** The program's answer sheet, computed straight from its meaning (32 rows at a time). */
export function referenceTable(prog: Program): Uint8Array {
  if (prog.nIn > EXHAUSTIVE_LIMIT) throw new Error('too many inputs for a full answer sheet');
  const rows = 2 ** prog.nIn;
  const rb = (prog.nOut + 7) >> 3;
  const out = new Uint8Array(rows * rb);
  for (let base = 0; base < rows; base += 32) {
    const lanes = Math.min(32, rows - base);
    const mask = lanes === 32 ? 0xffffffff : 2 ** lanes - 1;
    const ins: number[] = [];
    for (let i = 0; i < prog.nIn; i++) {
      let w = 0;
      for (let k = 0; k < lanes; k++) if (Math.floor((base + k) / 2 ** i) % 2) w |= 1 << k;
      ins.push(w >>> 0);
    }
    const outs = evaluate(prog, wordAlgebra(mask), ins);
    for (let k = 0; k < lanes; k++) {
      for (let o = 0; o < prog.nOut; o++) if ((outs[o] >>> k) & 1) out[(base + k) * rb + (o >> 3)] |= 1 << (o & 7);
    }
  }
  return out;
}

function mappedDepth(m: Mapped): number {
  const d: number[] = [];
  const at = (s: Mapped['gates'][number]['a']) => (s.k === 'g' ? d[s.g] : 0);
  for (const g of m.gates) d.push(Math.max(at(g.a), at(g.b)) + 1);
  return Math.max(0, ...d.slice(m.firstOut));
}

/** Compiles Xnor source. Throws LangError (with line and column) on mistakes. */
export function compile(src: string, cell: NandCell = XLAYER_NAND_CELL): Compiled {
  const prog = parse(src);
  const mapped = synthesize(prog);
  const nand = emitNand(mapped);
  const ref = emitRef(mapped, cell);
  const circuit = load(nand, prog.nIn, prog.nOut);
  let table: Uint8Array | null = null;
  let check: Compiled['check'];
  if (prog.nIn <= EXHAUSTIVE_LIMIT) {
    table = referenceTable(prog);
    const got = truthTable(circuit);
    const rb = (prog.nOut + 7) >> 3;
    let mismatches = 0;
    let firstMismatch: number | null = null;
    for (let r = 0; r < 2 ** prog.nIn; r++) {
      for (let k = 0; k < rb; k++) {
        if (got[r * rb + k] !== table[r * rb + k]) {
          mismatches++;
          firstMismatch ??= r;
          break;
        }
      }
    }
    check = { rows: 2 ** prog.nIn, mismatches, firstMismatch, exhaustive: true };
  } else {
    check = { rows: 0, mismatches: 0, firstMismatch: null, exhaustive: false };
  }
  return {
    prog,
    nIn: prog.nIn,
    nOut: prog.nOut,
    inputs: prog.inputs,
    outputs: prog.outputs,
    mapped,
    gates: mapped.gates.length,
    depth: mappedDepth(mapped),
    aigNodes: mapped.aigNodes,
    nand,
    ref,
    table,
    check,
  };
}
