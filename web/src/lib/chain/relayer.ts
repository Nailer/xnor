// The gas helper: a small server wallet that sends `check` transactions for people who have no wallet or no OKB.
// What it sends is an ordinary Xnor transaction that anyone can look up on X Layer.
import type { Address, Hex } from 'viem';
import { HAS_RELAYER, RELAYER_URL } from './config.ts';
import { remember } from './tx.ts';

export const hasRelayer = () => HAS_RELAYER;

export interface RelayInfo {
  relayer: Address;
  xnor: Address;
  balance: string;
  ok: boolean;
}

export interface RelayCheck {
  hash: Hex;
  /** Missing while `pending`. */
  block?: string;
  gasUsed?: string;
  /** Always false: the gas helper only sends checks that catch a wrong row. */
  holds: boolean;
  /** Sent, but X Layer had not confirmed it when the gas helper stopped waiting. */
  pending?: boolean;
  /** Where the caught claim's deposit goes. */
  paidTo?: Address;
}

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const res = await fetch(`${RELAYER_URL}/api/relay`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body, (_, v) => (typeof v === 'bigint' ? v.toString() : v)),
  });
  const json = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(json.error || `The gas helper answered ${res.status}.`);
  return json;
}

export const relay = {
  info: () => call<RelayInfo>({ action: 'info' }),
  /**
   * Catch claim `claimId` at `row` on X Layer. The gas helper refuses a row that matches the spec (its free dry run
   * says so first). The deposit goes to `to`, or with none back into the gas helper's tank.
   */
  check: async (claimId: bigint, row: number, to?: Address) => {
    const r = await call<RelayCheck>({ action: 'check', claimId, row, to });
    remember(r.hash, 'gas helper', `Caught claim #${claimId} at row ${row}`);
    return r;
  },
};
