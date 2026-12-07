import { describe, expect, it } from 'vitest';
import { compile, LangError, XLAYER_NAND_CELL } from '../xnorlang/index.ts';
import { fromHex, load, refKey, toHex, truthTable, type Circuit } from '../tap02.ts';

const NAND_CELL = load(fromHex('0x00000002000003'), 2, 1);
const cellResolver = (cpu: string, cid: bigint): Circuit | null =>
  refKey(cpu, cid) === refKey(XLAYER_NAND_CELL.cpu, XLAYER_NAND_CELL.id) ? NAND_CELL : null;

const rowsOf = (table: Uint8Array, rb: number) => Array.from({ length: table.length / rb }, (_, r) => table.subarray(r * rb, r * rb + rb));
const value = (b: Uint8Array) => b.reduce((v, x, i) => v + x * 256 ** i, 0);

function expectTable(src: string, f: (row: number) => number) {
  const c = compile(src);
  expect(c.check.mismatches).toBe(0);
  const rb = (c.nOut + 7) >> 3;
  rowsOf(c.table!, rb).forEach((b, r) => expect([r, value(b)]).toEqual([r, f(r)]));
  // the REF build computes the same answers through the NAND cell
  const viaRef = truthTable(load(c.ref, c.nIn, c.nOut, cellResolver));
  expect(toHex(viaRef)).toBe(toHex(c.table!));
  return c;
}

describe('compiler', () => {
  it('builds majority of three in 6 NAND gates', () => {
    const c = expectTable('in a, b, c\nout yes = (a and b) or (a and c) or (b and c)', (r) => (r === 3 || r >= 5 ? 1 : 0));
    expect(c.gates).toBe(6);
    expect(toHex(c.table!)).toBe('0000000100010101');
    expect(c.nand.length).toBe(6 * 7);
    expect(c.ref.length).toBe(6 * 37);
    expect(load(c.ref, 3, 1, cellResolver).nGates).toBe(6);
  });

  it('compares a 7-bit age with a number', () => {
    expectTable('in age[7]\nout adult = age >= 18', (r) => (r >= 18 ? 1 : 0));
    expectTable('in age[7]\nout teen = age >= 13 and age <= 19', (r) => (r >= 13 && r <= 19 ? 1 : 0));
    expectTable('in x[4]\nout five = x == 5\nout notfive = x != 5\nout small = x < 3\nout big = x > 12', (r) =>
      (r === 5 ? 1 : 0) | (r !== 5 ? 2 : 0) | (r < 3 ? 4 : 0) | (r > 12 ? 8 : 0),
    );
  });

  it('adds and counts', () => {
    expectTable('in a[3], b[3]\nout s[4] = a + b', (r) => (r & 7) + (r >> 3));
    expectTable('in x[8]\nout n[4] = count(x)', (r) => r.toString(2).split('').filter((d) => d === '1').length);
  });

  it('handles mux, xor family, any/all/maj and bit picks', () => {
    expectTable('in s, a, b\nout y = s ? a : b', (r) => ((r & 1 ? (r >> 1) & 1 : (r >> 2) & 1)));
    expectTable('in a, b\nout x = a xor b\nout n = a xnor b\nout d = a nand b\nout o = a nor b', (r) => {
      const a = r & 1;
      const b = (r >> 1) & 1;
      return (a ^ b) | ((1 - (a ^ b)) << 1) | ((1 - (a & b)) << 2) | ((1 - (a | b)) << 3);
    });
    expectTable('in v[4]\nout any1 = any(v)\nout all1 = all(v)\nout top = v[3]\nout m = maj(v[0], v[1], v[2])', (r) => {
      const b = (i: number) => (r >> i) & 1;
      return (r ? 1 : 0) | (r === 15 ? 2 : 0) | (b(3) << 2) | ((b(0) + b(1) + b(2) >= 2 ? 1 : 0) << 3);
    });
  });

  it('lets later lines reuse earlier ones', () => {
    expectTable('in a, b, c\nlet both = a and b\nout x = both\nout y = x or c', (r) => {
      const both = r & 1 && (r >> 1) & 1 ? 1 : 0;
      return both | ((both | ((r >> 2) & 1)) << 1);
    });
  });

  it('puts outputs that are inputs, constants or repeats on gates of their own (TAP-02 §4)', () => {
    const c = expectTable('in a, b\nout x = a\nout one = 1\nout zero = 0\nout p = a and b\nout q = a and b', (r) => {
      const a = r & 1;
      const ab = a & ((r >> 1) & 1);
      return a | 2 | (ab << 3) | (ab << 4);
    });
    expect(c.nOut).toBe(5);
  });

  it('agrees with itself on random programs', () => {
    let seed = 7;
    const rnd = (n: number) => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed % n;
    };
    const ops = ['and', 'or', 'xor', 'nand', 'nor', 'xnor'];
    const gen = (d: number): string => {
      if (d === 0 || rnd(4) === 0) return ['a', 'b', 'c', 'd', '0', '1'][rnd(6)];
      const k = rnd(4);
      if (k === 0) return `not (${gen(d - 1)})`;
      if (k === 1) return `(${gen(d - 1)} ? ${gen(d - 1)} : ${gen(d - 1)})`;
      return `(${gen(d - 1)} ${ops[rnd(6)]} ${gen(d - 1)})`;
    };
    for (let i = 0; i < 2000; i++) {
      const src = `in a, b, c, d\nout y = ${gen(4)}\nout z = ${gen(3)}`;
      const c = compile(src);
      expect([src, c.check.mismatches]).toEqual([src, 0]);
    }
  });

  it('explains mistakes with a line and column', () => {
    const err = (src: string) => {
      try {
        compile(src);
      } catch (e) {
        expect(e).toBeInstanceOf(LangError);
        return e as LangError;
      }
      throw new Error('expected an error');
    };
    expect(err('in a\nout y = b').message).toMatch(/don't know "b"/);
    expect(err('in a\nout y = b').line).toBe(2);
    expect(err('in a[2], b[3]\nout y[3] = a and b').message).toMatch(/same width/);
    expect(err('in a\nout y = a and').message).toMatch(/Expected a value/);
    expect(err('in a, a\nout y = a').message).toMatch(/already used/);
    expect(err('in a\nout y[2] = 7').message).toMatch(/does not fit/);
    expect(err('out y = 1').message).toMatch(/at least one input/);
  });
});
