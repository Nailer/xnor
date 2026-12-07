/**
 * Audits a claim in the browser: decodes the claimed circuit from X Layer (with every circuit it REFs), runs all
 * rows with the TAP-02 reference semantics, and compares them with the spec's answer sheet. Free and private:
 * it only reads. The contract is still the judge: a row found here is then checked on chain with `check`.
 */
import { keccak256, type Address } from 'viem';
import { loadChip } from './chain/circuits.ts';
import { truthTable, type Circuit } from './tap02.ts';

export interface Audit {
  rows: number;
  /** Rows whose answer differs from the spec, in order (at most 4,096). */
  wrong: number[];
  /** The circuit's own answer sheet, packed like the spec's. */
  table: Uint8Array;
  circuit: Circuit;
}

const cache = new Map<string, Promise<Audit>>();

export function compareTables(expected: Uint8Array, actual: Uint8Array, nIn: number, nOut: number): number[] {
  const rb = (nOut + 7) >> 3;
  const wrong: number[] = [];
  for (let r = 0; r < 2 ** nIn; r++) {
    for (let k = 0; k < rb; k++) {
      if (expected[r * rb + k] !== actual[r * rb + k]) {
        wrong.push(r);
        break;
      }
    }
  }
  return wrong;
}

export function auditCircuit(cpu: Address, id: bigint, spec: { table: Uint8Array; nIn: number; nOut: number }): Promise<Audit> {
  // The whole sheet is in the key: two specs with the same pins can differ only in their last rows.
  const key = `${cpu.toLowerCase()}#${id}@${spec.nIn}/${spec.nOut}:${keccak256(spec.table)}`;
  let p = cache.get(key);
  if (!p) {
    p = (async () => {
      const circuit = await loadChip(cpu, id);
      if (circuit.nIn !== spec.nIn || circuit.nOut !== spec.nOut) throw new Error('The circuit has different pins from the spec.');
      if (circuit.nState !== 0) throw new Error('The circuit has memory, so it cannot match an answer sheet.');
      const table = truthTable(circuit);
      return { rows: 2 ** spec.nIn, wrong: compareTables(spec.table, table, spec.nIn, spec.nOut), table, circuit };
    })();
    p.catch(() => cache.delete(key));
    cache.set(key, p);
  }
  return p;
}

/** Output bits of row `row` from a packed answer sheet. */
export function rowOutputs(table: Uint8Array, row: number, nOut: number): number[] {
  const rb = (nOut + 7) >> 3;
  return Array.from({ length: nOut }, (_, o) => (table[row * rb + (o >> 3)] >> (o & 7)) & 1);
}

/** Packed bytes of one row, as `eval` returns them. */
export function rowBytes(table: Uint8Array, row: number, nOut: number): Uint8Array {
  const rb = (nOut + 7) >> 3;
  return table.slice(row * rb, row * rb + rb);
}

export const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);
