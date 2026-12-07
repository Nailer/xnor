/**
 * The Xnor logic language: a tiny, friendly way to write what a circuit should do.
 *
 *   // Majority of three friends
 *   in a, b, c
 *   out yes = (a and b) or (a and c) or (b and c)
 *
 *   in age[7]
 *   out adult = age >= 18
 *
 * Values are bit vectors, least significant bit first. `in x[4]` takes four inputs, x[0] first. Numbers adapt to
 * the width of what they are combined with. One semantics (`evaluate`) drives both the reference interpreter and
 * the synthesizer, through a bit algebra.
 */

export class LangError extends Error {
  line: number;
  col: number;
  constructor(message: string, line: number, col: number) {
    super(message);
    this.name = 'LangError';
    this.line = line;
    this.col = col;
  }
}

// ───────────── Lexer ─────────────

type TokKind = 'id' | 'num' | 'sym' | 'nl' | 'eof';
export interface Token {
  kind: TokKind;
  text: string;
  value?: number;
  line: number;
  col: number;
}

const SYMS = ['==', '!=', '<=', '>=', '(', ')', '[', ']', ',', '=', '?', ':', '&', '|', '^', '!', '~', '+', '<', '>'];

export function lex(src: string): Token[] {
  const toks: Token[] = [];
  let i = 0;
  let line = 1;
  let col = 1;
  const push = (kind: TokKind, text: string, value?: number) => toks.push({ kind, text, value, line, col });
  while (i < src.length) {
    const ch = src[i];
    if (ch === '\n') {
      push('nl', '\n');
      i++;
      line++;
      col = 1;
      continue;
    }
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === ';') {
      if (ch === ';') push('nl', ';');
      i++;
      col++;
      continue;
    }
    if ((ch === '/' && src[i + 1] === '/') || ch === '#') {
      while (i < src.length && src[i] !== '\n') {
        i++;
        col++;
      }
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      let j = i;
      while (j < src.length && /[A-Za-z0-9_]/.test(src[j])) j++;
      push('id', src.slice(i, j));
      col += j - i;
      i = j;
      continue;
    }
    if (/[0-9]/.test(ch)) {
      let j = i;
      while (j < src.length && /[0-9a-fA-FxXbB_]/.test(src[j])) j++;
      const text = src.slice(i, j);
      const clean = text.replace(/_/g, '');
      let value: number;
      if (/^0[xX][0-9a-fA-F]+$/.test(clean)) value = parseInt(clean.slice(2), 16);
      else if (/^0[bB][01]+$/.test(clean)) value = parseInt(clean.slice(2), 2);
      else if (/^[0-9]+$/.test(clean)) value = parseInt(clean, 10);
      else throw new LangError(`"${text}" is not a number`, line, col);
      if (!Number.isSafeInteger(value) || value > 2 ** 32) throw new LangError(`${text} is too big`, line, col);
      push('num', text, value);
      col += j - i;
      i = j;
      continue;
    }
    const sym = SYMS.find((s) => src.startsWith(s, i));
    if (!sym) throw new LangError(`I don't know the symbol "${ch}"`, line, col);
    push('sym', sym);
    i += sym.length;
    col += sym.length;
  }
  push('eof', '');
  return toks;
}

// ───────────── AST ─────────────

export type Expr =
  | { k: 'num'; value: number; line: number; col: number }
  | { k: 'ref'; name: string; line: number; col: number }
  | { k: 'not'; a: Expr; line: number; col: number }
  | { k: 'bin'; op: BinOp; a: Expr; b: Expr; line: number; col: number }
  | { k: 'cmp'; op: CmpOp; a: Expr; b: Expr; line: number; col: number }
  | { k: 'add'; a: Expr; b: Expr; line: number; col: number }
  | { k: 'mux'; s: Expr; a: Expr; b: Expr; line: number; col: number }
  | { k: 'bit'; a: Expr; index: number; line: number; col: number }
  | { k: 'call'; fn: Fn; args: Expr[]; line: number; col: number };

export type BinOp = 'and' | 'or' | 'xor' | 'nand' | 'nor' | 'xnor';
export type CmpOp = '==' | '!=' | '<' | '<=' | '>' | '>=';
export type Fn = 'count' | 'any' | 'all' | 'maj';

export interface Port {
  name: string;
  width: number;
  /** Index of bit 0 among the circuit's inputs (or outputs). */
  start: number;
  bus: boolean;
  line: number;
}

export interface Program {
  inputs: Port[];
  outputs: (Port & { expr: Expr; seq: number })[];
  lets: { name: string; expr: Expr; line: number; seq: number }[];
  nIn: number;
  nOut: number;
}

const KEYWORDS = new Set(['in', 'out', 'let', 'and', 'or', 'xor', 'not', 'nand', 'nor', 'xnor']);
const FNS = new Set<Fn>(['count', 'any', 'all', 'maj']);
export const MAX_WIDTH = 64;

// ───────────── Parser ─────────────

export function parse(src: string): Program {
  const toks = lex(src);
  let p = 0;
  const peek = () => toks[p];
  const next = () => toks[p++];
  const at = (text: string) => (peek().kind === 'sym' || peek().kind === 'id') && peek().text === text;
  const expect = (text: string, what = `"${text}"`) => {
    const t = next();
    if (t.text !== text) throw new LangError(`Expected ${what} here, found ${describe(t)}`, t.line, t.col);
    return t;
  };
  const ident = (what: string) => {
    const t = next();
    if (t.kind !== 'id' || KEYWORDS.has(t.text) || FNS.has(t.text as Fn)) {
      throw new LangError(`Expected ${what} here, found ${describe(t)}`, t.line, t.col);
    }
    return t;
  };

  const inputs: Port[] = [];
  const outputs: (Port & { expr: Expr; seq: number })[] = [];
  const lets: { name: string; expr: Expr; line: number; seq: number }[] = [];
  let seq = 0;
  const names = new Map<string, string>();
  let nIn = 0;
  let nOut = 0;
  const declare = (t: Token, kind: string) => {
    if (names.has(t.text)) throw new LangError(`"${t.text}" is already used for an ${names.get(t.text)}`, t.line, t.col);
    names.set(t.text, kind);
  };
  const width = () => {
    if (!at('[')) return { width: 1, bus: false };
    next();
    const t = next();
    if (t.kind !== 'num' || !t.value || t.value < 1 || t.value > MAX_WIDTH) {
      throw new LangError(`A width must be a number from 1 to ${MAX_WIDTH}`, t.line, t.col);
    }
    expect(']');
    return { width: t.value, bus: true };
  };

  // expressions
  const expr = (): Expr => {
    const c = orExpr();
    if (at('?')) {
      const q = next();
      const a = expr();
      expect(':', '":" (the else part of "?")');
      const b = expr();
      return { k: 'mux', s: c, a, b, line: q.line, col: q.col };
    }
    return c;
  };
  const binLevel = (sub: () => Expr, ops: Record<string, BinOp>) => (): Expr => {
    let a = sub();
    while (ops[peek().text] && (peek().kind === 'id' || peek().kind === 'sym')) {
      const t = next();
      const b = sub();
      a = { k: 'bin', op: ops[t.text], a, b, line: t.line, col: t.col };
    }
    return a;
  };
  const unary = (): Expr => {
    if (at('not') || at('!') || at('~')) {
      const t = next();
      return { k: 'not', a: unary(), line: t.line, col: t.col };
    }
    return postfix();
  };
  const addExpr = (): Expr => {
    let a = unary();
    while (at('+')) {
      const t = next();
      a = { k: 'add', a, b: unary(), line: t.line, col: t.col };
    }
    return a;
  };
  const cmpExpr = (): Expr => {
    const a = addExpr();
    const t = peek();
    if (t.kind === 'sym' && ['==', '!=', '<', '<=', '>', '>='].includes(t.text)) {
      next();
      return { k: 'cmp', op: t.text as CmpOp, a, b: addExpr(), line: t.line, col: t.col };
    }
    return a;
  };
  const andExpr = binLevel(cmpExpr, { and: 'and', '&': 'and', nand: 'nand' });
  const xorExpr = binLevel(andExpr, { xor: 'xor', '^': 'xor', xnor: 'xnor' });
  const orExpr = binLevel(xorExpr, { or: 'or', '|': 'or', nor: 'nor' });
  function postfix(): Expr {
    let a = primary();
    while (at('[')) {
      const t = next();
      const n = next();
      if (n.kind !== 'num' || n.value === undefined) throw new LangError('A bit number goes inside [ ]', n.line, n.col);
      expect(']');
      a = { k: 'bit', a, index: n.value, line: t.line, col: t.col };
    }
    return a;
  }
  function primary(): Expr {
    const t = next();
    if (t.kind === 'num') return { k: 'num', value: t.value!, line: t.line, col: t.col };
    if (t.kind === 'sym' && t.text === '(') {
      const e = expr();
      expect(')', '")" to close the "("');
      return e;
    }
    if (t.kind === 'id' && FNS.has(t.text as Fn)) {
      expect('(', `"(" after ${t.text}`);
      const args: Expr[] = [expr()];
      while (at(',')) {
        next();
        args.push(expr());
      }
      expect(')', '")" to close the call');
      return { k: 'call', fn: t.text as Fn, args, line: t.line, col: t.col };
    }
    if (t.kind === 'id' && !KEYWORDS.has(t.text)) return { k: 'ref', name: t.text, line: t.line, col: t.col };
    throw new LangError(`Expected a value here, found ${describe(t)}`, t.line, t.col);
  }

  while (peek().kind !== 'eof') {
    const t = peek();
    if (t.kind === 'nl') {
      next();
      continue;
    }
    if (at('in')) {
      next();
      do {
        const name = ident('an input name');
        declare(name, 'input');
        const w = width();
        inputs.push({ name: name.text, ...w, start: nIn, line: name.line });
        nIn += w.width;
      } while (at(',') && next());
    } else if (at('out')) {
      next();
      const name = ident('an output name');
      declare(name, 'output');
      const w = width();
      expect('=', '"=" and what the output should be');
      outputs.push({ name: name.text, ...w, start: nOut, line: name.line, expr: expr(), seq: seq++ });
      nOut += w.width;
    } else if (at('let')) {
      next();
      const name = ident('a name');
      declare(name, 'name');
      expect('=');
      lets.push({ name: name.text, expr: expr(), line: name.line, seq: seq++ });
    } else {
      throw new LangError(`A line starts with "in", "out" or "let", not ${describe(t)}`, t.line, t.col);
    }
    const end = peek();
    if (end.kind !== 'nl' && end.kind !== 'eof') {
      throw new LangError(`Unexpected ${describe(end)}: one statement per line`, end.line, end.col);
    }
  }
  if (inputs.length === 0) throw new LangError('Add at least one input, for example: in a, b', 1, 1);
  if (outputs.length === 0) throw new LangError('Add at least one output, for example: out yes = a and b', 1, 1);
  return { inputs, outputs, lets, nIn, nOut };
}

function describe(t: Token) {
  if (t.kind === 'eof') return 'the end';
  if (t.kind === 'nl') return 'the end of the line';
  return `"${t.text}"`;
}

// ───────────── Semantics ─────────────

/** Operations on single bits. Numbers 0/1 for the interpreter; AIG literals for the synthesizer. */
export interface BitAlgebra<T> {
  zero: T;
  one: T;
  not(a: T): T;
  and(a: T, b: T): T;
  or(a: T, b: T): T;
  xor(a: T, b: T): T;
}

/** A value: its bits (LSB first) and whether it is a bare number whose width may adapt. */
interface Val<T> {
  bits: T[];
  num?: number;
}

/** Evaluates every output of `prog` given its input bits. Throws LangError on width mistakes. */
export function evaluate<T>(prog: Program, alg: BitAlgebra<T>, inputBits: T[]): T[] {
  const env = new Map<string, Val<T>>();
  for (const p of prog.inputs) env.set(p.name, { bits: inputBits.slice(p.start, p.start + p.width) });
  const constOf = (n: number, w: number): T[] => {
    const bits: T[] = [];
    for (let i = 0; i < w; i++) bits.push(Math.floor(n / 2 ** i) % 2 ? alg.one : alg.zero);
    return bits;
  };
  const minWidth = (n: number) => Math.max(1, Math.ceil(Math.log2(n + 1)));
  const fit = (v: Val<T>, w: number, e: Expr): T[] => {
    if (v.num !== undefined) {
      if (minWidth(v.num) > w) throw new LangError(`${v.num} does not fit in ${w} bit${w === 1 ? '' : 's'}`, e.line, e.col);
      return constOf(v.num, w);
    }
    if (v.bits.length === w) return v.bits;
    if (v.bits.length < w) return [...v.bits, ...new Array(w - v.bits.length).fill(alg.zero)];
    throw new LangError(`This is ${v.bits.length} bits wide but needs to be ${w}`, e.line, e.col);
  };
  const pair = (a: Val<T>, b: Val<T>, ea: Expr, eb: Expr, strict: boolean): [T[], T[]] => {
    if (a.num !== undefined && b.num !== undefined) {
      const w = Math.max(minWidth(a.num), minWidth(b.num));
      return [constOf(a.num, w), constOf(b.num, w)];
    }
    if (a.num !== undefined) return [fit(a, b.bits.length, ea), b.bits];
    if (b.num !== undefined) return [a.bits, fit(b, a.bits.length, eb)];
    if (strict && a.bits.length !== b.bits.length) {
      throw new LangError(`Both sides need the same width (${a.bits.length} and ${b.bits.length})`, eb.line, eb.col);
    }
    const w = Math.max(a.bits.length, b.bits.length);
    return [fit(a, w, ea), fit(b, w, eb)];
  };
  const bit1 = (v: Val<T>, e: Expr): T => {
    if (v.num !== undefined) {
      if (v.num > 1) throw new LangError(`Expected one bit here, not ${v.num}`, e.line, e.col);
      return v.num ? alg.one : alg.zero;
    }
    if (v.bits.length !== 1) throw new LangError(`Expected one bit here, not ${v.bits.length}`, e.line, e.col);
    return v.bits[0];
  };
  const lt = (a: T[], b: T[]): T => {
    let r = alg.zero;
    for (let i = 0; i < a.length; i++) {
      const less = alg.and(alg.not(a[i]), b[i]);
      const same = alg.not(alg.xor(a[i], b[i]));
      r = alg.or(less, alg.and(same, r));
    }
    return r;
  };
  const eq = (a: T[], b: T[]): T => a.reduce<T>((r, x, i) => alg.and(r, alg.not(alg.xor(x, b[i]))), alg.one);
  const add = (a: T[], b: T[]): T[] => {
    const out: T[] = [];
    let c = alg.zero;
    for (let i = 0; i < a.length; i++) {
      const axb = alg.xor(a[i], b[i]);
      out.push(alg.xor(axb, c));
      c = alg.or(alg.and(a[i], b[i]), alg.and(c, axb));
    }
    out.push(c);
    return out;
  };
  const maj = (x: T, y: T, z: T) => alg.or(alg.and(x, y), alg.and(z, alg.or(x, y)));

  const ev = (e: Expr): Val<T> => {
    switch (e.k) {
      case 'num':
        return { bits: constOf(e.value, minWidth(e.value)), num: e.value };
      case 'ref': {
        const v = env.get(e.name);
        if (!v) throw new LangError(`I don't know "${e.name}" yet. Declare it with "in" or "let" above.`, e.line, e.col);
        return v;
      }
      case 'not': {
        const v = ev(e.a);
        if (v.num !== undefined && v.num > 1) throw new LangError('"not" works on bits, not numbers', e.line, e.col);
        return { bits: v.bits.map((x) => alg.not(x)) };
      }
      case 'bin': {
        const [a, b] = pair(ev(e.a), ev(e.b), e.a, e.b, true);
        const f = {
          and: (x: T, y: T) => alg.and(x, y),
          or: (x: T, y: T) => alg.or(x, y),
          xor: (x: T, y: T) => alg.xor(x, y),
          nand: (x: T, y: T) => alg.not(alg.and(x, y)),
          nor: (x: T, y: T) => alg.not(alg.or(x, y)),
          xnor: (x: T, y: T) => alg.not(alg.xor(x, y)),
        }[e.op];
        return { bits: a.map((x, i) => f(x, b[i])) };
      }
      case 'cmp': {
        const [a, b] = pair(ev(e.a), ev(e.b), e.a, e.b, false);
        const r = {
          '==': () => eq(a, b),
          '!=': () => alg.not(eq(a, b)),
          '<': () => lt(a, b),
          '>': () => lt(b, a),
          '<=': () => alg.not(lt(b, a)),
          '>=': () => alg.not(lt(a, b)),
        }[e.op]();
        return { bits: [r] };
      }
      case 'add': {
        const [a, b] = pair(ev(e.a), ev(e.b), e.a, e.b, false);
        return { bits: add(a, b) };
      }
      case 'mux': {
        const s = bit1(ev(e.s), e.s);
        const [a, b] = pair(ev(e.a), ev(e.b), e.a, e.b, true);
        return { bits: a.map((x, i) => alg.or(alg.and(s, x), alg.and(alg.not(s), b[i]))) };
      }
      case 'bit': {
        const v = ev(e.a);
        if (e.index >= v.bits.length) {
          throw new LangError(`Bit ${e.index} does not exist: this is ${v.bits.length} bits wide`, e.line, e.col);
        }
        return { bits: [v.bits[e.index]] };
      }
      case 'call': {
        const args = e.args.map(ev);
        if (e.fn === 'maj') {
          if (args.length !== 3) throw new LangError('maj takes exactly three values', e.line, e.col);
          const [a, b] = pair(args[0], args[1], e.args[0], e.args[1], true);
          const [, c] = pair({ bits: a }, args[2], e.args[0], e.args[2], true);
          return { bits: a.map((x, i) => maj(x, b[i], c[i])) };
        }
        if (args.length !== 1) throw new LangError(`${e.fn} takes one value`, e.line, e.col);
        const bits = args[0].num !== undefined ? constOf(args[0].num, minWidth(args[0].num)) : args[0].bits;
        if (e.fn === 'any') return { bits: [bits.reduce<T>((r, x) => alg.or(r, x), alg.zero)] };
        if (e.fn === 'all') return { bits: [bits.reduce<T>((r, x) => alg.and(r, x), alg.one)] };
        // count: add the bits one by one
        let sum: T[] = [alg.zero];
        for (const x of bits) {
          const w = sum.length;
          const grown = add(sum, [x, ...new Array(w - 1).fill(alg.zero)]);
          sum = grown.length > minWidth(bits.length) ? grown.slice(0, minWidth(bits.length)) : grown;
        }
        return { bits: fit({ bits: sum }, minWidth(bits.length), e) };
      }
    }
  };

  // Top to bottom: a line can use any input, and any "let" or "out" written above it.
  const results = new Map<string, T[]>();
  const steps = [...prog.lets.map((l) => ({ ...l, width: 0 })), ...prog.outputs].sort((x, y) => x.seq - y.seq);
  for (const st of steps) {
    const v = ev(st.expr);
    const bits = st.width ? fit(v, st.width, st.expr) : v.bits;
    env.set(st.name, { bits });
    results.set(st.name, bits);
  }
  return prog.outputs.flatMap((o) => results.get(o.name)!);
}

export const bitAlgebra: BitAlgebra<number> = {
  zero: 0,
  one: 1,
  not: (a) => 1 - a,
  and: (a, b) => a & b,
  or: (a, b) => a | b,
  xor: (a, b) => a ^ b,
};
