import { encodeAbiParameters, getAddress, keccak256, type Address, type Hex } from 'viem';
import { fromHex, toHex } from '../tap02.ts';
import { xnorAbi } from './abi.ts';
import { publicClient } from './client.ts';
import { deployment } from './config.ts';

export class NotDeployed extends Error {
  constructor() {
    super('Xnor is not deployed on this network yet.');
  }
}

export function xnorAddress(): Address {
  if (!deployment) throw new NotDeployed();
  return deployment.xnor;
}

const read = <T,>(functionName: string, args: unknown[] = []): Promise<T> =>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  publicClient.readContract({ address: xnorAddress(), abi: xnorAbi, functionName, args } as any) as Promise<T>;

// ───────────── Types ─────────────

export interface SpecView {
  id: bigint;
  name: string;
  nIn: number;
  nOut: number;
  author: Address;
  createdAt: number;
  blockNumber: number;
  tableHash: Hex;
  table: Address;
  hasSource: boolean;
}

export type ClaimStatus = 'standing' | 'broken' | 'withdrawn' | 'none';
const STATUS: ClaimStatus[] = ['none', 'standing', 'broken', 'withdrawn'];

export interface ClaimView {
  id: bigint;
  specId: bigint;
  cpu: Address;
  circuitId: bigint;
  claimant: Address;
  deposit: bigint;
  gates: number;
  createdAt: number;
  status: ClaimStatus;
  checks: number;
  blockNumber: number;
  closedBlock: number;
  brokenRow: number;
}

export interface BountyView {
  id: bigint;
  specId: bigint;
  sponsor: Address;
  reward: bigint;
  deadline: number;
  settled: boolean;
  blockNumber: number;
  settledBlock: number;
  winner: bigint;
  /** The claim that would win if it settled now (the winner once settled). 0 = none. */
  leader: bigint;
}

interface RawSpec {
  table: Address;
  nIn: number;
  nOut: number;
  createdAt: number;
  blockNumber: number;
  author: Address;
  source: Address;
  tableHash: Hex;
  name: string;
}
interface RawClaim {
  specId: bigint;
  cpu: Address;
  circuitId: bigint;
  claimant: Address;
  deposit: bigint;
  gates: number;
  createdAt: number;
  status: number;
  checks: number;
  blockNumber: number;
  closedBlock: number;
  brokenRow: number;
}
interface RawBounty {
  specId: bigint;
  sponsor: Address;
  reward: bigint;
  deadline: number;
  settled: boolean;
  blockNumber: number;
  settledBlock: number;
  winner: bigint;
}

const ZERO = '0x0000000000000000000000000000000000000000';

function toSpec(id: bigint, s: RawSpec): SpecView {
  return {
    id,
    name: s.name,
    nIn: Number(s.nIn),
    nOut: Number(s.nOut),
    author: s.author,
    createdAt: Number(s.createdAt),
    blockNumber: Number(s.blockNumber),
    tableHash: s.tableHash,
    table: s.table,
    hasSource: s.source !== ZERO,
  };
}

function toClaim(id: bigint, c: RawClaim): ClaimView {
  return {
    id,
    specId: c.specId,
    cpu: getAddress(c.cpu),
    circuitId: BigInt(c.circuitId),
    claimant: c.claimant,
    deposit: c.deposit,
    gates: Number(c.gates),
    createdAt: Number(c.createdAt),
    status: STATUS[Number(c.status)] ?? 'none',
    checks: Number(c.checks),
    blockNumber: Number(c.blockNumber),
    closedBlock: Number(c.closedBlock),
    brokenRow: Number(c.brokenRow),
  };
}

// ───────────── Market ─────────────

export interface Overview {
  specCount: bigint;
  claimCount: bigint;
  bountyCount: bigint;
  rowsChecked: bigint;
  claimsBroken: bigint;
  paidToCheckers: bigint;
  paidToWinners: bigint;
  feeBps: number;
  minDeposit: bigint;
  treasury: Address;
  owner: Address;
}

export async function overview(): Promise<Overview> {
  const names = ['specCount', 'claimCount', 'bountyCount', 'rowsChecked', 'claimsBroken', 'paidToCheckers', 'paidToWinners', 'feeBps', 'minDeposit', 'treasury', 'owner'] as const;
  const v = await Promise.all(names.map((n) => read<bigint | Address>(n)));
  const o = Object.fromEntries(names.map((n, i) => [n, v[i]])) as unknown as Overview;
  o.feeBps = Number(o.feeBps);
  return o;
}

/** Specs never change once posted, so each record, sheet and source is read once per visit (failures are retried). */
function once<T>(cache: Map<bigint, Promise<T>>, id: bigint, load: () => Promise<T>): Promise<T> {
  let p = cache.get(id);
  if (!p) {
    p = load();
    p.catch(() => cache.delete(id));
    cache.set(id, p);
  }
  return p;
}
const specCache = new Map<bigint, Promise<SpecView>>();
const sourceCache = new Map<bigint, Promise<string>>();
const tableCache = new Map<bigint, Promise<Uint8Array>>();

export function getSpec(id: bigint): Promise<SpecView> {
  return once(specCache, id, async () => {
    const s = await read<RawSpec>('getSpec', [id]);
    if (s.table === ZERO) throw new Error(`There is no spec #${id}.`);
    return toSpec(id, s);
  });
}

export const specSource = (id: bigint) => once(sourceCache, id, () => read<string>('sourceOf', [id]));

export function specTable(id: bigint): Promise<Uint8Array> {
  return once(tableCache, id, async () => fromHex(await read<Hex>('tableOf', [id])));
}

export async function getClaim(id: bigint): Promise<ClaimView> {
  const c = await read<RawClaim>('getClaim', [id]);
  if (Number(c.status) === 0) throw new Error(`There is no claim #${id}.`);
  return toClaim(id, c);
}

export async function claimsOfSpec(specId: bigint): Promise<ClaimView[]> {
  const ids = await read<readonly bigint[]>('claimsOf', [specId]);
  const raw = await Promise.all(ids.map((id) => read<RawClaim>('getClaim', [id])));
  return raw.map((c, i) => toClaim(ids[i], c));
}

export async function bountiesOfSpec(specId: bigint): Promise<BountyView[]> {
  const ids = await read<readonly bigint[]>('bountiesOf', [specId]);
  const [raw, leaders] = await Promise.all([
    Promise.all(ids.map((id) => read<RawBounty>('getBounty', [id]))),
    Promise.all(ids.map((id) => read<bigint>('leaderOf', [id]))),
  ]);
  return raw.map((b, i) => ({
    id: ids[i],
    specId: b.specId,
    sponsor: b.sponsor,
    reward: b.reward,
    deadline: Number(b.deadline),
    settled: b.settled,
    blockNumber: Number(b.blockNumber),
    settledBlock: Number(b.settledBlock),
    winner: BigInt(b.winner),
    leader: leaders[i],
  }));
}

export interface SpecSummary extends SpecView {
  standing: number;
  broken: number;
  best: ClaimView | null;
  openReward: bigint;
  bounties: number;
  claimList: ClaimView[];
  bountyList: BountyView[];
}

/** Every spec with its standing claims and open rewards, newest first. */
export async function listSpecs(limit = 120): Promise<SpecSummary[]> {
  const n = await read<bigint>('specCount');
  const ids: bigint[] = [];
  for (let i = n; i >= 1n && ids.length < limit; i--) ids.push(i);
  const specs = await Promise.all(ids.map(getSpec));
  const [claims, bounties] = await Promise.all([Promise.all(ids.map(claimsOfSpec)), Promise.all(ids.map(bountiesOfSpec))]);
  return specs.map((s, i) => {
    const standing = claims[i].filter((c) => c.status === 'standing');
    const best = standing.reduce<ClaimView | null>((b, c) => (!b || c.gates < b.gates || (c.gates === b.gates && c.id < b.id) ? c : b), null);
    const open = bounties[i].filter((b) => !b.settled);
    return {
      ...s,
      standing: standing.length,
      broken: claims[i].filter((c) => c.status === 'broken').length,
      best,
      openReward: open.reduce((t, b) => t + b.reward, 0n),
      bounties: bounties[i].length,
      claimList: claims[i],
      bountyList: bounties[i],
    };
  });
}

/** The spec whose answer sheet is exactly `table` (with these pin counts), or 0n. */
export async function specIdOfTable(nIn: number, nOut: number, table: Uint8Array): Promise<bigint> {
  const key = keccak256(encodeAbiParameters([{ type: 'uint8' }, { type: 'uint8' }, { type: 'bytes32' }], [nIn, nOut, keccak256(`0x${toHex(table)}`)]));
  return read<bigint>('specIdOf', [key]);
}

/** The claim on `specId` for circuit (`cpu`, `id`), or 0n. */
export async function claimIdOf(specId: bigint, cpu: Address, id: bigint): Promise<bigint> {
  const key = keccak256(encodeAbiParameters([{ type: 'uint256' }, { type: 'address' }, { type: 'uint256' }], [specId, cpu, id]));
  return read<bigint>('claimIdOf', [key]);
}

/** Finds the transaction that wrote a record: X Layer's public nodes answer log queries of one block easily. */
export async function txOfEvent(blockNumber: number, eventName: string, topic1: bigint): Promise<Hex | null> {
  if (!blockNumber) return null;
  try {
    const logs = await publicClient.getContractEvents({
      address: xnorAddress(),
      abi: xnorAbi,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      eventName: eventName as any,
      fromBlock: BigInt(blockNumber),
      toBlock: BigInt(blockNumber),
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const hit = logs.find((l) => Object.values((l as any).args ?? {})[0] === topic1);
    return hit?.transactionHash ?? null;
  } catch {
    return null;
  }
}

/** Who broke a claim, from the ClaimBroken log in the block where it broke. */
export async function breakerOf(c: ClaimView): Promise<{ checker: Address; beneficiary: Address; hash: Hex } | null> {
  if (c.status !== 'broken' || !c.closedBlock) return null;
  try {
    const logs = await publicClient.getContractEvents({
      address: xnorAddress(),
      abi: xnorAbi,
      eventName: 'ClaimBroken',
      args: { claimId: c.id },
      fromBlock: BigInt(c.closedBlock),
      toBlock: BigInt(c.closedBlock),
    });
    const l = logs[0] as unknown as { args: { checker: Address; beneficiary: Address }; transactionHash: Hex } | undefined;
    return l ? { checker: l.args.checker, beneficiary: l.args.beneficiary, hash: l.transactionHash } : null;
  } catch {
    return null;
  }
}

export const owedTo = (who: Address) => read<bigint>('owed', [who]);
