import { decodeFunctionResult, encodeFunctionData, getAddress, type Address, type Hex, type PublicClient } from 'viem';
import { decode, fromHex, load, NAND, pack, refKey, REF, rowBits, toHex, type Circuit } from '../tap02.ts';
import { cpuAbi, factoryAbi } from './abi.ts';
import { publicClient } from './client.ts';
import { TAPEOUT } from './config.ts';

export interface ChipInfo {
  cpu: Address;
  id: bigint;
  nIn: number;
  nOut: number;
  nState: number;
  /** NAND and LATCH gates, counting those reached through REFs (the processor's own count). */
  gates: number;
  owner: Address | null;
  netlist: Uint8Array;
}

const infoCache = new Map<string, Promise<ChipInfo>>();

/** A circuit's record on its processor. Circuits never change, so each is read once per visit. */
export function getChip(cpu: Address, id: bigint): Promise<ChipInfo> {
  const key = refKey(cpu, id);
  let p = infoCache.get(key);
  if (!p) {
    p = (async () => {
      const [info, netlist, owner] = await Promise.all([
        publicClient.readContract({ address: cpu, abi: cpuAbi, functionName: 'circuitInfo', args: [id] }),
        publicClient.readContract({ address: cpu, abi: cpuAbi, functionName: 'netlist', args: [id] }),
        publicClient.readContract({ address: cpu, abi: cpuAbi, functionName: 'ownerOf', args: [id] }).catch(() => null),
      ]);
      const [nIn, nOut, nState, gates] = info;
      if (nOut === 0) throw new Error(`Processor ${short(cpu)} has no circuit #${id}.`);
      return { cpu: getAddress(cpu), id, nIn, nOut, nState, gates, owner, netlist: fromHex(netlist) };
    })();
    p.catch(() => infoCache.delete(key));
    infoCache.set(key, p);
  }
  return p;
}

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

const loadCache = new Map<string, Promise<Circuit>>();

/**
 * Decodes a circuit and every circuit it REFs, from the chain, and checks it is well formed (TAP-02 §3).
 * Shared sub-circuits are fetched once. At most `budget` distinct circuits are fetched.
 */
export function loadChip(cpu: Address, id: bigint, budget = { left: 64 }): Promise<Circuit> {
  const key = refKey(cpu, id);
  let p = loadCache.get(key);
  if (!p) {
    p = (async () => {
      if (budget.left-- <= 0) throw new Error('This circuit refers to too many other circuits to load here.');
      const chip = await getChip(cpu, id);
      const els = decode(chip.netlist, chip.nIn);
      const targets = new Map<string, { cpu: Address; id: bigint }>();
      for (const e of els) if (e.op === REF) targets.set(refKey(e.cpu!, e.cid!), { cpu: getAddress(e.cpu!), id: e.cid! });
      const subs = new Map<string, Circuit>();
      await Promise.all(
        [...targets.entries()].map(async ([k, t]) => {
          subs.set(k, await loadChip(t.cpu, t.id, budget));
        }),
      );
      return load(chip.netlist, chip.nIn, chip.nOut, (c, i) => subs.get(refKey(c, i)));
    })();
    p.catch(() => loadCache.delete(key));
    loadCache.set(key, p);
  }
  return p;
}

/** True when a circuit is exactly one NAND gate on inputs 0 and 1 (like processor 0's #105). */
export function isNandCell(c: Circuit): boolean {
  return c.nIn === 2 && c.nOut === 1 && c.elements.length === 1 && c.elements[0].op === NAND && c.elements[0].ins[0] === 2 && c.elements[0].ins[1] === 3;
}

/** Asks the processor itself: one combinational beat of circuit `id` on input row `row`. Free (an eth_call). */
export async function evalRow(cpu: Address, id: bigint, nIn: number, row: number, client: PublicClient = publicClient): Promise<Uint8Array> {
  const data = encodeFunctionData({ abi: cpuAbi, functionName: 'eval', args: [id, `0x${toHex(pack(rowBits(row, nIn)))}` as Hex] });
  // A plain eth_call, not folded into a multicall: every row gets the node's whole gas allowance.
  const res = await client.call({ to: cpu, data });
  if (!res.data) throw new Error('The processor returned nothing.');
  return fromHex(decodeFunctionResult({ abi: cpuAbi, functionName: 'eval', data: res.data }) as Hex);
}

/**
 * Runs `rows` through the processor, a few at a time, calling `onRow` as each answer arrives. Stops early when
 * `signal` aborts. Rows that fail are reported with `null`.
 */
export async function evalRows(
  cpu: Address,
  id: bigint,
  nIn: number,
  rows: number[],
  onRow: (row: number, out: Uint8Array | null) => void,
  opts: { signal?: AbortSignal; parallel?: number; client?: PublicClient } = {},
): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < rows.length && !opts.signal?.aborted) {
      const row = rows[next++];
      let out: Uint8Array | null = null;
      try {
        out = await evalRow(cpu, id, nIn, row, opts.client);
      } catch {
        try {
          out = await evalRow(cpu, id, nIn, row, opts.client);
        } catch {
          out = null;
        }
      }
      if (!opts.signal?.aborted) onRow(row, out);
    }
  };
  await Promise.all(Array.from({ length: Math.min(opts.parallel ?? 6, rows.length) }, worker));
}

/** Which rows to ask the chain about: all of them up to `max`, else an even spread that always includes the ends. */
export function rowsToAsk(nIn: number, max = 256): number[] {
  const total = 2 ** nIn;
  if (total <= max) return Array.from({ length: total }, (_, i) => i);
  const set = new Set<number>([0, total - 1]);
  const step = total / max;
  for (let i = 0; set.size < max; i++) set.add(Math.floor(i * step + (i * 7919) % Math.max(1, Math.floor(step))) % total);
  return [...set].sort((a, b) => a - b);
}

// ───────────── Processors ─────────────

export async function tapeoutFee(cpu: Address = TAPEOUT.cpu0): Promise<bigint> {
  return publicClient.readContract({ address: cpu, abi: cpuAbi, functionName: 'TAPEOUT_FEE' });
}

export async function isProcessor(cpu: Address): Promise<boolean> {
  return publicClient.readContract({ address: TAPEOUT.factory, abi: factoryAbi, functionName: 'isCPU', args: [cpu] });
}

/** Newest circuit id on a processor (X Layer's `nextId()` returns the newest id, not the next one). */
export async function newestId(cpu: Address): Promise<bigint> {
  return publicClient.readContract({ address: cpu, abi: cpuAbi, functionName: 'nextId' });
}

export interface ChipSummary {
  cpu: Address;
  id: bigint;
  nIn: number;
  nOut: number;
  nState: number;
  gates: number;
  owner: Address | null;
}

/** Pins, gates and owner of some circuits, without their netlists (one batched read). Missing ids are left out. */
export async function chipSummaries(cpu: Address, ids: bigint[]): Promise<ChipSummary[]> {
  const got = await Promise.all(
    ids.map(async (id) => {
      const [info, owner] = await Promise.all([
        publicClient.readContract({ address: cpu, abi: cpuAbi, functionName: 'circuitInfo', args: [id] }).catch(() => null),
        publicClient.readContract({ address: cpu, abi: cpuAbi, functionName: 'ownerOf', args: [id] }).catch(() => null),
      ]);
      if (!info || info[1] === 0) return null;
      return { cpu: getAddress(cpu), id, nIn: info[0], nOut: info[1], nState: info[2], gates: info[3], owner };
    }),
  );
  return got.filter((x): x is ChipSummary => x !== null);
}

/** Circuit ids `top`, `top - 1`, … down to 1, at most `n` of them. */
export function idsDown(top: bigint, n: number): bigint[] {
  const ids: bigint[] = [];
  for (let i = top; i >= 1n && ids.length < n; i--) ids.push(i);
  return ids;
}
