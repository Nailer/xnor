/**
 * Lays a netlist out as a schematic: inputs on the left, gates in columns by depth, outputs on the right.
 * Gates in a column are ordered by where their inputs come from (two barycenter sweeps), which keeps most
 * wires short and uncrossed. Pure and deterministic, so the same circuit always draws the same way.
 */
import { LATCH, NAND, REF, refKey, type Circuit } from './tap02.ts';
import type { Mapped } from './xnorlang/index.ts';
import { signalOf } from './xnorlang/index.ts';

export interface DrawNode {
  kind: 'nand' | 'box' | 'latch';
  ins: number[];
  nOut: number;
  label?: string;
}

export interface Drawable {
  nIn: number;
  nOut: number;
  nodes: DrawNode[];
  inNames: string[];
  outNames: string[];
}

/** One name per input or output bit: "a", or "age0".."age6" for a bus. */
export function bitNames(ports: { name: string; width: number }[]): string[] {
  return ports.flatMap((p) => (p.width === 1 ? [p.name] : Array.from({ length: p.width }, (_, i) => `${p.name}${i}`)));
}

export function fromMapped(m: Mapped, inNames: string[], outNames: string[]): Drawable {
  return {
    nIn: m.nIn,
    nOut: m.nOut,
    nodes: m.gates.map((g) => ({ kind: 'nand', ins: [signalOf(g.a, m.nIn), signalOf(g.b, m.nIn)], nOut: 1 })),
    inNames,
    outNames,
  };
}

/** A decoded TapeOut circuit. REFs to a one-NAND cell are drawn as NAND gates; other REFs as labelled boxes. */
export function fromCircuit(c: Circuit, isNandCell: (sub: Circuit) => boolean, inNames?: string[], outNames?: string[]): Drawable {
  return {
    nIn: c.nIn,
    nOut: c.nOut,
    nodes: c.elements.map((e) => {
      if (e.op === NAND) return { kind: 'nand', ins: e.ins, nOut: 1 };
      if (e.op === LATCH) return { kind: 'latch', ins: e.ins, nOut: 1 };
      const sub = c.subs.get(refKey(e.cpu!, e.cid!))!;
      if (e.op === REF && isNandCell(sub)) return { kind: 'nand', ins: e.ins, nOut: 1 };
      return { kind: 'box', ins: e.ins, nOut: e.nOut, label: `#${e.cid}` };
    }),
    inNames: inNames ?? Array.from({ length: c.nIn }, (_, i) => `in${i}`),
    outNames: outNames ?? Array.from({ length: c.nOut }, (_, i) => `out${i}`),
  };
}

export interface PlacedNode extends DrawNode {
  x: number;
  y: number;
  w: number;
  h: number;
  level: number;
  /** First signal this node drives. */
  first: number;
}

export interface Wire {
  d: string;
  /** Signal the wire carries. */
  sig: number;
  /** How far from the inputs its driver sits: drives the wavefront delay. */
  level: number;
}

export interface Tie {
  x: number;
  y: number;
  v: 0 | 1;
}

export interface Terminal {
  x: number;
  y: number;
  name: string;
  sig: number;
}

export interface Layout {
  width: number;
  height: number;
  nodes: PlacedNode[];
  wires: Wire[];
  ties: Tie[];
  inputs: Terminal[];
  outputs: Terminal[];
  /** Level of the driver of each signal. */
  levelOf: number[];
  maxLevel: number;
}

const NAND_W = 30;
const NAND_H = 26;
const COL = 74;
const ROW = 40;
const PAD_X = 64;
const PAD_Y = 22;

export const MAX_DRAWN = 220;

export function layout(n: Drawable): Layout {
  const nSig = 2 + n.nIn + n.nodes.reduce((t, x) => t + x.nOut, 0);
  const levelOf = new Array<number>(nSig).fill(0);
  const driver = new Array<number>(nSig).fill(-1);
  let s = 2 + n.nIn;
  const firsts: number[] = [];
  const levels: number[] = [];
  n.nodes.forEach((node, i) => {
    const lv = node.kind === 'latch' ? 1 : Math.max(0, ...node.ins.filter((x) => x >= 2).map((x) => levelOf[x])) + 1;
    levels.push(lv);
    firsts.push(s);
    for (let k = 0; k < node.nOut; k++) {
      levelOf[s] = lv;
      driver[s] = i;
      s++;
    }
  });
  const maxLevel = Math.max(1, ...levels);

  // Columns, then two barycenter sweeps to order each column by where its inputs come from.
  const cols: number[][] = Array.from({ length: maxLevel + 1 }, () => []);
  levels.forEach((lv, i) => cols[lv].push(i));
  const yOfSig = new Array<number>(nSig).fill(0);
  for (let i = 0; i < n.nIn; i++) yOfSig[2 + i] = i;
  const rankOf = new Array<number>(n.nodes.length).fill(0);
  for (let pass = 0; pass < 2; pass++) {
    for (let lv = 1; lv <= maxLevel; lv++) {
      const col = cols[lv];
      const bary = (i: number) => {
        const srcs = n.nodes[i].ins.filter((x) => x >= 2);
        return srcs.length ? srcs.reduce((t, x) => t + yOfSig[x], 0) / srcs.length : 0;
      };
      col.sort((a, b) => bary(a) - bary(b) || a - b);
      const scale = Math.max(1, n.nIn - 1) / Math.max(1, col.length - 1);
      col.forEach((i, r) => {
        rankOf[i] = r;
        for (let k = 0; k < n.nodes[i].nOut; k++) yOfSig[firsts[i] + k] = col.length === 1 ? (n.nIn - 1) / 2 : r * scale;
      });
    }
  }

  const tallest = Math.max(n.nIn, n.nOut, ...cols.map((c) => c.length));
  const height = PAD_Y * 2 + Math.max(1, tallest) * ROW;
  const colX = (lv: number) => PAD_X + 18 + lv * COL;
  const width = colX(maxLevel + 1) + PAD_X - 12;
  const spread = (count: number, i: number) => PAD_Y + ROW / 2 + (count <= 1 ? (tallest - 1) * ROW * 0.5 : (i * (tallest - 1) * ROW) / (count - 1));

  const nodes: PlacedNode[] = n.nodes.map((node, i) => {
    const pins = Math.max(node.ins.length, node.nOut);
    const h = node.kind === 'nand' ? NAND_H : Math.max(NAND_H, pins * 12 + 6);
    const w = node.kind === 'nand' ? NAND_W : 40;
    const cy = spread(cols[levels[i]].length, rankOf[i]);
    return { ...node, x: colX(levels[i]) - w / 2, y: cy - h / 2, w, h, level: levels[i], first: firsts[i] };
  });

  const inputs: Terminal[] = Array.from({ length: n.nIn }, (_, i) => ({ x: PAD_X - 10, y: spread(n.nIn, i), name: n.inNames[i] ?? `in${i}`, sig: 2 + i }));
  const outputs: Terminal[] = Array.from({ length: n.nOut }, (_, k) => ({ x: width - PAD_X + 10, y: spread(n.nOut, k), name: n.outNames[k] ?? `out${k}`, sig: nSig - n.nOut + k }));

  // Where each signal leaves its driver.
  const srcPt = (sig: number): [number, number] => {
    if (sig >= 2 && sig < 2 + n.nIn) return [inputs[sig - 2].x, inputs[sig - 2].y];
    const node = nodes[driver[sig]];
    const k = sig - node.first;
    const y = node.nOut === 1 ? node.y + node.h / 2 : node.y + ((k + 1) * node.h) / (node.nOut + 1);
    return [node.x + node.w + (node.kind === 'nand' ? 7 : 0), y];
  };
  const curve = (x1: number, y1: number, x2: number, y2: number) => {
    const mx = Math.max(14, (x2 - x1) * 0.55);
    return `M${x1.toFixed(1)} ${y1.toFixed(1)}C${(x1 + mx).toFixed(1)} ${y1.toFixed(1)} ${(x2 - mx).toFixed(1)} ${y2.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`;
  };

  const wires: Wire[] = [];
  const ties: Tie[] = [];
  nodes.forEach((node) => {
    node.ins.forEach((sig, p) => {
      const py = node.kind === 'nand' ? node.y + node.h / 2 + (p === 0 ? -7 : 7) : node.y + ((p + 1) * node.h) / (node.ins.length + 1);
      if (sig < 2) {
        ties.push({ x: node.x - 4, y: py, v: sig as 0 | 1 });
        return;
      }
      const [x1, y1] = srcPt(sig);
      wires.push({ d: curve(x1, y1, node.x, py), sig, level: levelOf[sig] });
    });
  });
  outputs.forEach((t) => {
    if (t.sig < 2) return;
    const [x1, y1] = srcPt(t.sig);
    wires.push({ d: curve(x1, y1, t.x, t.y), sig: t.sig, level: levelOf[t.sig] });
  });

  return { width, height, nodes, wires, ties, inputs, outputs, levelOf, maxLevel };
}
