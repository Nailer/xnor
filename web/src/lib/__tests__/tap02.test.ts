import { describe, expect, it } from 'vitest';
import vectors from '../tap02-vectors.json';
import { runVectors } from '../conformance.ts';
import { beat, decode, encode, fromHex, load, pack, refKey, toHex, truthTable, unpack, type Circuit } from '../tap02.ts';

type Ref = { cpu: string; id: number; nIn: number; nOut: number; netlist: string };
function resolver(refs: Ref[]) {
  const loaded = new Map<string, Circuit>();
  const resolve = (cpu: string, cid: bigint): Circuit | null => {
    const key = refKey(cpu, cid);
    if (loaded.has(key)) return loaded.get(key)!;
    const r = refs.find((x) => refKey(x.cpu, BigInt(x.id)) === key);
    if (!r) return null;
    const c = load(fromHex(r.netlist), r.nIn, r.nOut, resolve);
    loaded.set(key, c);
    return c;
  };
  return resolve;
}

describe('TAP-02 vectors', () => {
  for (const v of vectors.valid) {
    it(`evaluates ${v.name} exactly as the TAP says`, () => {
      const bytes = fromHex(v.netlist);
      const c = load(bytes, v.nIn, v.nOut, resolver(v.refs as Ref[]));
      expect(c.nState).toBe(v.nState);
      expect('0x' + toHex(encode(decode(bytes, v.nIn)))).toBe(v.netlist.toLowerCase());
      if ('truthTable' in v && v.truthTable) {
        for (const row of v.truthTable) {
          const ins = unpack(fromHex(row.inputs), v.nIn);
          expect(toHex(pack(beat(c, [], ins).outputs))).toBe(row.outputs);
        }
        // the word-parallel table agrees with the vectors too
        const table = truthTable(c);
        const rb = (v.nOut + 7) >> 3;
        v.truthTable.forEach((row, r) => expect(toHex(table.subarray(r * rb, r * rb + rb))).toBe(row.outputs));
      }
      if ('beats' in v && v.beats) {
        let state = new Array(c.nState).fill(0);
        for (const b of v.beats) {
          expect(toHex(pack(state))).toBe(b.state);
          const r = beat(c, state, unpack(fromHex(b.inputs), v.nIn));
          expect(toHex(pack(r.outputs))).toBe(b.outputs);
          expect(toHex(pack(r.newState))).toBe(b.newState);
          state = r.newState;
        }
      }
    });
  }

  for (const v of vectors.illFormed) {
    it(`rejects ${v.name}`, () => {
      expect(() => load(fromHex(v.netlist), v.nIn, v.nOut, resolver(v.refs as Ref[]))).toThrow();
    });
  }

  it('the runner on the conformance page passes every vector too', () => {
    const results = runVectors();
    expect(results).toHaveLength(vectors.valid.length + vectors.illFormed.length + vectors.packingEdgeCases.cases.length);
    expect(results.filter((r) => !r.pass)).toEqual([]);
  });

  it('reads inputs leniently, as the contracts do (§5)', () => {
    const nand = vectors.valid.find((x) => x.name === 'nand')!;
    const c = load(fromHex(nand.netlist), 2, 1);
    for (const k of vectors.packingEdgeCases.cases) {
      expect(toHex(pack(beat(c, [], unpack(fromHex(k.inputs), 2)).outputs))).toBe(k.outputs);
    }
  });
});
