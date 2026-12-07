import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { publicClient } from './chain/client.ts';
import { getTheme, type Theme } from './theme.ts';

export interface Async<T> {
  data?: T;
  error?: unknown;
  loading: boolean;
  reload: () => void;
}

/** Run `fn` when `deps` change (and every `refreshMs` while the tab is visible), keeping the last good value while it reloads. */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[], opts: { refreshMs?: number; enabled?: boolean } = {}): Async<T> {
  const [state, setState] = useState<{ data?: T; error?: unknown; loading: boolean }>({ loading: opts.enabled !== false });
  const [tick, setTick] = useState(0);
  const fnRef = useRef(fn);
  fnRef.current = fn;

  useEffect(() => {
    if (opts.enabled === false) {
      setState((s) => ({ ...s, loading: false }));
      return;
    }
    let alive = true;
    setState((s) => ({ ...s, loading: true }));
    fnRef.current().then(
      (data) => alive && setState({ data, loading: false }),
      (error) => alive && setState((s) => ({ data: s.data, error, loading: false })),
    );
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick, opts.enabled]);

  useEffect(() => {
    if (!opts.refreshMs) return;
    const t = setInterval(() => {
      if (document.visibilityState === 'visible') setTick((x) => x + 1);
    }, opts.refreshMs);
    return () => clearInterval(t);
  }, [opts.refreshMs]);

  const reload = useCallback(() => setTick((x) => x + 1), []);
  return { ...state, reload };
}

/** Seconds since 1970, ticking. */
export function useNow(everyMs = 1000): number {
  const [now, setNow] = useState(() => Date.now() / 1000);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now() / 1000), everyMs);
    return () => clearInterval(t);
  }, [everyMs]);
  return now;
}

// ── The latest X Layer block, shared by every component that shows it ──
interface BlockInfo {
  number: bigint;
  at: number;
  timestamp: number;
}
let block: BlockInfo | null = null;
let blockError = false;
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | undefined;

async function pollBlock() {
  if (document.visibilityState !== 'visible' && block) return;
  try {
    const b = await publicClient.getBlock({ blockTag: 'latest' });
    if (!block || b.number !== block.number) {
      block = { number: b.number, at: Date.now(), timestamp: Number(b.timestamp) };
      blockError = false;
      listeners.forEach((l) => l());
    }
  } catch {
    if (!blockError) {
      blockError = true;
      listeners.forEach((l) => l());
    }
  }
}

function subscribe(l: () => void) {
  listeners.add(l);
  if (!timer) {
    pollBlock();
    timer = setInterval(pollBlock, 4000);
  }
  return () => {
    listeners.delete(l);
    if (!listeners.size && timer) {
      clearInterval(timer);
      timer = undefined;
    }
  };
}

let snapshot: { block: BlockInfo | null; blockError: boolean } = { block, blockError };
export function useBlock() {
  return useSyncExternalStore(subscribe, () => {
    if (snapshot.block !== block || snapshot.blockError !== blockError) snapshot = { block, blockError };
    return snapshot;
  });
}

/**
 * Chain time: this computer's clock, moved by how far X Layer's clock is from it (measured on the latest block, in
 * 10-second steps). Works on a fork too. Re-renders every `stepSec` seconds, not on every new block.
 */
export function useChainNow(stepSec = 1): number {
  const offset = useSyncExternalStore(subscribe, () => (block ? Math.round((block.timestamp - block.at / 1000) / 10) * 10 : 0));
  return useNow(stepSec * 1000) + offset;
}

export function useTheme(): Theme {
  return useSyncExternalStore(
    (l) => {
      window.addEventListener('xnor:theme', l);
      return () => window.removeEventListener('xnor:theme', l);
    },
    getTheme,
    () => 'light' as Theme,
  );
}

export function useReducedMotion(): boolean {
  return useSyncExternalStore(
    (l) => {
      const m = window.matchMedia('(prefers-reduced-motion: reduce)');
      m.addEventListener('change', l);
      return () => m.removeEventListener('change', l);
    },
    () => window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    () => false,
  );
}

/** Persisted state in localStorage (JSON). */
export function useStored<T>(key: string, initial: T): [T, (v: T) => void] {
  const [v, setV] = useState<T>(() => {
    try {
      const s = localStorage.getItem(key);
      return s ? (JSON.parse(s) as T) : initial;
    } catch {
      return initial;
    }
  });
  const set = useCallback(
    (nv: T) => {
      setV(nv);
      try {
        localStorage.setItem(key, JSON.stringify(nv));
      } catch {
        /* ignore */
      }
    },
    [key],
  );
  return [v, set];
}
