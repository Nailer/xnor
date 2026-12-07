/**
 * The census of TapeOut processors on X Layer: every address the factory lists, and how many circuits each holds.
 *
 * X Layer's public node answers a multicall one call after another (about 25 ms each) and turns away many
 * parallel requests, so ~500 processors take 10 to 20 seconds to count. So: addresses, which never change, are
 * kept in this browser; counts are shown from the last visit at once and counted again in slices of 125, the
 * page filling in as each slice lands.
 */
import { useEffect, useSyncExternalStore } from 'react';
import { getAddress, type Address } from 'viem';
import { cpuAbi, factoryAbi } from './abi.ts';
import { publicClient } from './client.ts';
import { ON_FORK, TAPEOUT } from './config.ts';

export interface ProcessorRow {
  index: number;
  cpu: Address;
  /** Circuits taped out on it (its newest id), or null while uncounted or when no node answered. */
  circuits: number | null;
}

export interface Census {
  rows: ProcessorRow[];
  /** How many processors have been counted in this run (all of them when done). */
  counted: number;
  /** Unix ms when the counts were last finished (from this visit or a cached one). */
  at: number | null;
  running: boolean;
  error?: string;
}

const KEY = `xnor.census.${ON_FORK ? 'fork' : 'xlayer'}`;
const SLICE = 125;

function cached(): Census | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { at: number; rows: [string, number | null][] } | null;
    if (!v || !Array.isArray(v.rows)) return null;
    return { rows: v.rows.map(([cpu, circuits], index) => ({ index, cpu: getAddress(cpu), circuits })), counted: v.rows.length, at: v.at, running: false };
  } catch {
    return null;
  }
}

function save(c: Census) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ at: c.at, rows: c.rows.map((r) => [r.cpu, r.circuits]) }));
  } catch {
    /* storage full or private mode */
  }
}

let state: Census | null = typeof localStorage === 'undefined' ? null : cached();
const listeners = new Set<() => void>();
const set = (s: Census) => {
  state = s;
  listeners.forEach((l) => l());
};

const multicall = <T,>(contracts: { address: Address; abi: typeof factoryAbi | typeof cpuAbi; functionName: string; args?: unknown[] }[]) =>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  publicClient.multicall({ contracts: contracts as any, allowFailure: true, batchSize: 0 }) as Promise<{ status: 'success' | 'failure'; result?: T }[]>;

let run: Promise<void> | null = null;

/** Counts again from X Layer. Safe to call often: one run at a time. */
export function refreshCensus(): Promise<void> {
  if (run) return run;
  run = (async () => {
    const before = state;
    set({ rows: before?.rows ?? [], counted: 0, at: before?.at ?? null, running: true });
    try {
      const n = Number(await publicClient.readContract({ address: TAPEOUT.factory, abi: factoryAbi, functionName: 'cpuCount' }));
      // Addresses: only the ones this browser has not seen (the factory's list only grows).
      const rows: ProcessorRow[] = (before?.rows ?? []).slice(0, n).map((r) => ({ ...r }));
      for (let i = rows.length; i < n; i += SLICE) {
        const idx = Array.from({ length: Math.min(SLICE, n - i) }, (_, k) => BigInt(i + k));
        const got = await multicall<Address>(idx.map((x) => ({ address: TAPEOUT.factory, abi: factoryAbi, functionName: 'cpuAt', args: [x] })));
        if (got.some((g) => g.status !== 'success')) throw new Error('X Layer did not list every processor. Try again in a moment.');
        got.forEach((g, k) => rows.push({ index: i + k, cpu: getAddress(g.result!), circuits: null }));
        set({ rows: rows.slice(), counted: 0, at: before?.at ?? null, running: true });
      }
      // Counts: every processor, a slice at a time; the old count stays on screen until the new one lands.
      let counted = 0;
      for (let i = 0; i < n; i += SLICE) {
        const part = rows.slice(i, i + SLICE);
        let got = await multicall<bigint>(part.map((r) => ({ address: r.cpu, abi: cpuAbi, functionName: 'nextId' })));
        if (got.every((g) => g.status !== 'success')) got = await multicall<bigint>(part.map((r) => ({ address: r.cpu, abi: cpuAbi, functionName: 'nextId' })));
        got.forEach((g, k) => (rows[i + k].circuits = g.status === 'success' ? Number(g.result) : null));
        counted += part.length;
        set({ rows: rows.slice(), counted, at: before?.at ?? null, running: true });
      }
      if (n > 0 && rows.every((r) => r.circuits === null)) throw new Error('No X Layer node answered for the processors. Try again in a moment.');
      const done: Census = { rows, counted: n, at: Date.now(), running: false };
      set(done);
      save(done);
    } catch (e) {
      set({ ...(state ?? { rows: [], counted: 0, at: null }), running: false, error: (e as Error).message });
    } finally {
      run = null;
    }
  })();
  return run;
}

/** The census as this browser knows it. With `fetch`, it is counted again when older than `maxAgeMs` (or missing). */
export function useCensus(maxAgeMs = 60_000, fetch = true): Census | null {
  const snap = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
  useEffect(() => {
    if (!fetch) return;
    if (!state || state.error || !state.at || Date.now() - state.at > maxAgeMs) void refreshCensus();
  }, [fetch, maxAgeMs]);
  return snap;
}

/** A processor's number in the factory (`factory.cpuAt(number)`), as TapeOut names use it; null until the list is known. */
export function cpuNumber(cpu: Address, rows?: ProcessorRow[] | null): number | null {
  if (cpu.toLowerCase() === TAPEOUT.cpu0.toLowerCase()) return 0;
  const r = rows?.find((x) => x.cpu.toLowerCase() === cpu.toLowerCase());
  return r ? r.index : null;
}

/** "processor 0", from the factory's own list when it is known. */
export function cpuName(cpu: Address, rows?: ProcessorRow[] | null): string {
  if (cpu.toLowerCase() === TAPEOUT.cpu0.toLowerCase()) return 'processor 0';
  const r = rows?.find((x) => x.cpu.toLowerCase() === cpu.toLowerCase());
  return r ? `processor ${r.index}` : `processor ${cpu.slice(0, 6)}…${cpu.slice(-4)}`;
}
