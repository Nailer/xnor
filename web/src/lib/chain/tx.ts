import { useCallback, useState } from 'react';
import type { Address, Hex, TransactionReceipt } from 'viem';
import { explain } from '../errors.ts';
import { cpuAbi, xnorAbi } from './abi.ts';
import { publicClient } from './client.ts';
import { xnorAddress } from './reads.ts';
import { WalletClosed, type AnyWallet } from './wallet.tsx';

/**
 * `claim`, `check` and `settle` run a circuit through its processor with exactly 6,000,000 gas (EVAL_GAS), so
 * nobody can starve a correct circuit into failing. The transaction must offer that much; it uses far less.
 */
export const CHECK_GAS = 6_600_000n;

/** Simulate first (so a revert is explained before the wallet opens), then send. */
export async function writeXnor(
  wallet: AnyWallet,
  functionName: string,
  args: readonly unknown[],
  opts: { value?: bigint; gas?: bigint } = {},
): Promise<{ hash: Hex; result: unknown }> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sim = (await publicClient.simulateContract({ account: wallet.account, address: xnorAddress(), abi: xnorAbi, functionName, args, value: opts.value, gas: opts.gas } as any)) as {
    request: Record<string, unknown>;
    result: unknown;
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const hash = await wallet.writeContract({ ...sim.request, gas: opts.gas } as any);
  return { hash, result: sim.result };
}

/** Tape a netlist out on a TapeOut processor; pays the processor's fee. */
export async function tapeout(wallet: AnyWallet, cpu: Address, netlist: Hex, nIn: number, nOut: number, fee: bigint): Promise<{ hash: Hex; id: bigint }> {
  const sim = await publicClient.simulateContract({ account: wallet.account, address: cpu, abi: cpuAbi, functionName: 'tapeout', args: [netlist, nIn, nOut], value: fee });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const hash = await wallet.writeContract(sim.request as any);
  return { hash, id: sim.result };
}

export type TxPhase = 'idle' | 'wallet' | 'pending' | 'done' | 'error';

export interface TxState {
  phase: TxPhase;
  hash?: Hex;
  receipt?: TransactionReceipt;
  error?: string;
}

/** Track one transaction from the wallet prompt to its block. */
export function useTx() {
  const [state, setState] = useState<TxState>({ phase: 'idle' });
  const run = useCallback(async (send: () => Promise<Hex>): Promise<TransactionReceipt | null> => {
    setState({ phase: 'wallet' });
    try {
      const hash = await send();
      setState({ phase: 'pending', hash });
      const receipt = await publicClient.waitForTransactionReceipt({ hash, pollingInterval: 1000 });
      if (receipt.status !== 'success') throw new Error('X Layer reverted the transaction. Nothing changed.');
      setState({ phase: 'done', hash, receipt });
      remember(hash);
      return receipt;
    } catch (e) {
      if (e instanceof WalletClosed) {
        setState({ phase: 'idle' });
        return null;
      }
      setState((s) => ({ phase: 'error', hash: s.hash, error: explain(e) }));
      return null;
    }
  }, []);
  const reset = useCallback(() => setState({ phase: 'idle' }), []);
  return [state, run, reset] as const;
}

// ───────────── This visit's transactions, for the proof drawer ─────────────

export interface SentTx {
  hash: Hex;
  at: number;
  via: 'wallet' | 'gas helper';
  what: string;
}

const sent: SentTx[] = [];
const listeners = new Set<() => void>();
let pendingWhat = '';

/** Label the next transaction sent through `useTx`. */
export function nextTx(what: string) {
  pendingWhat = what;
}

export function remember(hash: Hex, via: SentTx['via'] = 'wallet', what = pendingWhat) {
  if (sent.some((t) => t.hash === hash)) return;
  sent.unshift({ hash, at: Date.now(), via, what: what || 'Transaction' });
  pendingWhat = '';
  listeners.forEach((l) => l());
}

export const sentTxs = {
  list: () => sent,
  subscribe: (l: () => void) => {
    listeners.add(l);
    return () => listeners.delete(l);
  },
};
