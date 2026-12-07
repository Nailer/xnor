/**
 * Holds Xnor's TAP-02 code to the standard twice: against the TAP's own test vectors (in the browser, the same
 * checks `npm test` runs) and against X Layer itself (real circuits, decoded here and run by their processors).
 */
import type { Address } from 'viem';
import { sameBytes } from './audit.ts';
import { cpuAbi } from './chain/abi.ts';
import { evalRow, getChip, loadChip, newestId, rowsToAsk } from './chain/circuits.ts';
import { publicClient } from './chain/client.ts';
import vectors from './tap02-vectors.json';
import { beat, decode, encode, fromHex, load, pack, refKey, rowBits, toHex, truthTable, unpack, type Circuit } from './tap02.ts';

interface Ref {
  cpu: string;
  id: number;
  nIn: number;
  nOut: number;
  netlist: string;
}
interface ValidVector {
  name: string;
  nIn: number;
  nOut: number;
  nState: number;
  netlist: string;
  refs: Ref[];
  truthTable?: { inputs: string; outputs: string }[];
  beats?: { state: string; inputs: string; outputs: string; newState: string }[];
}
interface BadVector {
  name: string;
  nIn: number;
  nOut: number;
  netlist: string;
  reason: string;
  refs: Ref[];
}
const V = vectors as unknown as {
  valid: ValidVector[];
  illFormed: BadVector[];
  packingEdgeCases: { circuit: string; cases: { case: string; inputs: string; outputs: string }[] };
};

/** Loads REF targets from a vector's own list of circuits, as a processor would from its registry. */
export function vectorResolver(refs: Ref[]) {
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

export interface VectorResult {
  group: 'valid' | 'illFormed' | 'packing';
  name: string;
  pass: boolean;
  detail: string;
}

/** Every TAP-02 test vector, run with Xnor's implementation. */
export function runVectors(): VectorResult[] {
  const out: VectorResult[] = [];
  for (const v of V.valid) {
    try {
      const bytes = fromHex(v.netlist);
      const c = load(bytes, v.nIn, v.nOut, vectorResolver(v.refs));
      const bad: string[] = [];
      if (c.nState !== v.nState) bad.push(`${c.nState} memory bits, not ${v.nState}`);
      if (`0x${toHex(encode(decode(bytes, v.nIn)))}` !== v.netlist.toLowerCase()) bad.push('re-encoding changed the bytes');
      let n = 0;
      if (v.truthTable) {
        const rb = (v.nOut + 7) >> 3;
        const fast = c.nState === 0 ? truthTable(c) : null;
        v.truthTable.forEach((row, r) => {
          n++;
          const got = toHex(pack(beat(c, [], unpack(fromHex(row.inputs), v.nIn)).outputs));
          if (got !== row.outputs) bad.push(`row ${r}`);
          else if (fast && toHex(fast.subarray(r * rb, r * rb + rb)) !== row.outputs) bad.push(`row ${r} (fast path)`);
        });
      }
      if (v.beats) {
        let state = new Array(c.nState).fill(0);
        v.beats.forEach((b, i) => {
          n++;
          const r = beat(c, state, unpack(fromHex(b.inputs), v.nIn));
          if (toHex(pack(state)) !== b.state || toHex(pack(r.outputs)) !== b.outputs || toHex(pack(r.newState)) !== b.newState) bad.push(`beat ${i}`);
          state = r.newState;
        });
      }
      out.push({
        group: 'valid',
        name: v.name,
        pass: bad.length === 0,
        detail: bad.length ? `differs at ${bad.slice(0, 3).join(', ')}` : `${n} ${v.beats ? 'beats' : 'rows'} equal; re-encodes byte for byte`,
      });
    } catch (e) {
      out.push({ group: 'valid', name: v.name, pass: false, detail: `rejected: ${(e as Error).message}` });
    }
  }
  for (const v of V.illFormed) {
    try {
      load(fromHex(v.netlist), v.nIn, v.nOut, vectorResolver(v.refs));
      out.push({ group: 'illFormed', name: v.name, pass: false, detail: `accepted, but the TAP rejects it (${v.reason})` });
    } catch (e) {
      out.push({ group: 'illFormed', name: v.name, pass: true, detail: `rejected: ${(e as Error).message}` });
    }
  }
  const nand = V.valid.find((x) => x.name === V.packingEdgeCases.circuit)!;
  const c = load(fromHex(nand.netlist), nand.nIn, nand.nOut);
  for (const k of V.packingEdgeCases.cases) {
    const got = toHex(pack(beat(c, [], unpack(fromHex(k.inputs), nand.nIn)).outputs));
    out.push({
      group: 'packing',
      name: k.case,
      pass: got === k.outputs,
      detail: `NAND on 0x${k.inputs || '(nothing)'} gives 0x${got}${got === k.outputs ? '' : `, not 0x${k.outputs}`}`,
    });
  }
  return out;
}

// ───────────── Against X Layer ─────────────

export interface SweepRow {
  cpu: Address;
  id: bigint;
  nIn: number;
  nOut: number;
  gatesChain: number;
  gatesLocal: number | null;
  rows: number;
  equal: number;
  differ: number;
  failed: number;
  status: 'equal' | 'differs' | 'skipped' | 'failed';
  note: string;
}

/**
 * One circuit: Xnor decodes it (with every circuit it REFs), counts its gates, and computes `rowsPer` rows; the
 * processor's `eval` answers the same rows. Rows that a node cannot run (too big for its gas cap) are "failed",
 * never "differs".
 */
export async function sweepCircuit(cpu: Address, id: bigint, rowsPer = 8): Promise<SweepRow> {
  const chip = await getChip(cpu, id);
  const base = { cpu, id, nIn: chip.nIn, nOut: chip.nOut, gatesChain: chip.gates, gatesLocal: null, rows: 0, equal: 0, differ: 0, failed: 0 };
  let c: Circuit;
  try {
    c = await loadChip(cpu, id);
  } catch (e) {
    const msg = (e as Error).message;
    if (/too many other circuits/.test(msg)) return { ...base, status: 'skipped', note: 'It refers to too many other circuits to load here.' };
    return { ...base, status: 'differs', note: `X Layer holds it, but Xnor's decoder refuses it: ${msg}.` };
  }
  const gatesLocal = c.nGates;
  const gatesOk = gatesLocal === chip.gates;
  const gateNote = gatesOk ? '' : `Gate count: Xnor ${gatesLocal.toLocaleString()}, the processor ${chip.gates.toLocaleString()}. `;
  if (c.nState > 0) {
    return { ...base, gatesLocal, status: gatesOk ? 'skipped' : 'differs', note: `${gateNote}It has ${c.nState} memory bit${c.nState === 1 ? '' : 's'}, so rows are not compared.` };
  }
  if (chip.nIn > 48) return { ...base, gatesLocal, status: gatesOk ? 'skipped' : 'differs', note: `${gateNote}It has ${chip.nIn} inputs; rows are not compared.` };
  const rows = rowsToAsk(chip.nIn, rowsPer);
  let equal = 0;
  let differ = 0;
  let failed = 0;
  // Four at a time: X Layer's public node turns away bigger bursts.
  let next = 0;
  const worker = async () => {
    while (next < rows.length) {
      const row = rows[next++];
      const local = pack(beat(c, [], rowBits(row, chip.nIn)).outputs);
      const chain = await evalRow(cpu, id, chip.nIn, row).catch(() => null);
      if (!chain) failed++;
      else if (sameBytes(chain, local)) equal++;
      else differ++;
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, rows.length) }, worker));
  const status = differ > 0 || !gatesOk ? 'differs' : failed === rows.length ? 'failed' : 'equal';
  const note =
    gateNote + (differ ? `${differ} of ${rows.length} rows differ. ` : '') + (failed ? `${failed} row${failed === 1 ? '' : 's'} did not answer (a node's gas cap can stop very big circuits).` : '');
  return { ...base, gatesLocal, rows: rows.length, equal, differ, failed, status, note: note.trim() };
}

const ownerOf = (cpu: Address, id: bigint) => publicClient.readContract({ address: cpu, abi: cpuAbi, functionName: 'ownerOf', args: [id] }).catch(() => null);

/**
 * What `nextId()` means on X Layer, measured: if circuit `nextId()` already has an owner and the one after it does
 * not, it returns the newest id rather than the next one to be minted.
 */
export async function nextIdMeaning(cpu: Address): Promise<{ value: bigint; owner: Address | null; nextOwner: Address | null }> {
  const value = await newestId(cpu);
  const [owner, nextOwner] = await Promise.all([ownerOf(cpu, value), ownerOf(cpu, value + 1n)]);
  return { value, owner, nextOwner };
}
