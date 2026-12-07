// Xnor's gas helper (a Vercel function).
//
// It holds a little OKB and sends one kind of transaction for people with no wallet: `check(claimId, row, to)`,
// which runs one row of a claimed circuit through its own TapeOut processor on X Layer. It sends only checks that
// catch a wrong row: each one is first simulated (free), and a row that matches the spec is refused, so nobody can
// spend the tank on checks that change nothing. A caught claim breaks and its deposit goes to `to` (an address the
// visitor gives) or, with none, back into this helper's tank, so the next visitor can catch for free too. Every send
// is an ordinary Xnor transaction that anyone can look up.
//
// Env: RELAYER_PRIVATE_KEY (required), XLAYER_RPC_URL (optional), XNOR_ADDRESS (optional override).
import { createPublicClient, createWalletClient, defineChain, formatEther, getAddress, http, isAddress, parseAbi, WaitForTransactionReceiptTimeoutError, type Address, type Hex } from 'viem';
import { nonceManager, privateKeyToAccount } from 'viem/accounts';

// <deployment> written by scripts/abi.ts
const DEPLOYMENT = { xnor: '', block: 0 };
// </deployment>

const XNOR_SET = process.env.XNOR_ADDRESS || DEPLOYMENT.xnor;
const XNOR: Address | null = XNOR_SET ? getAddress(XNOR_SET) : null;
const RPC = process.env.XLAYER_RPC_URL || 'https://rpc.xlayer.tech';
/** Below this the helper stops before a send would fail: a check offers 6.6M gas, paid for up front. */
const MIN_BALANCE = 400_000_000_000_000n; // 0.0004 OKB
/** `check` runs the circuit with exactly 6,000,000 gas; the transaction must offer it (it uses far less). */
const CHECK_GAS = 6_600_000n;

const chain = defineChain({ id: 196, name: 'X Layer', nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 }, rpcUrls: { default: { http: [RPC] } } });

const abi = parseAbi([
  'function check(uint256 claimId, uint256 row, address beneficiary) returns (bool)',
  'function getClaim(uint256 claimId) view returns ((uint256 specId, address cpu, uint64 circuitId, address claimant, uint96 deposit, uint32 gates, uint40 createdAt, uint8 status, uint32 checks, uint32 blockNumber, uint32 closedBlock, uint16 brokenRow))',
  'function getSpec(uint256 specId) view returns ((address table, uint8 nIn, uint8 nOut, uint40 createdAt, uint32 blockNumber, address author, address source, bytes32 tableHash, string name))',
]);

const pub = createPublicClient({ chain, transport: http(RPC, { timeout: 15_000, retryCount: 2 }) });

class Fail extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** Until Xnor is on mainnet there is no claim to check, so the helper says so instead of failing. */
function xnor(): Address {
  if (!XNOR) throw new Fail(503, 'Xnor is not deployed on X Layer yet, so the gas helper has nothing to check.');
  return XNOR;
}

function relayer() {
  const pk = process.env.RELAYER_PRIVATE_KEY as Hex | undefined;
  if (!pk || !/^0x[0-9a-fA-F]{64}$/.test(pk)) throw new Fail(503, 'The gas helper is not configured.');
  const account = privateKeyToAccount(pk, { nonceManager });
  return { account, wallet: createWalletClient({ account, chain, transport: http(RPC, { timeout: 15_000 }) }) };
}

const CORS: Record<string, string> = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers': 'content-type',
  'access-control-max-age': '86400',
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body, (_, v) => (typeof v === 'bigint' ? v.toString() : v)), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...CORS },
  });
}

// A small per-instance limiter. It forgets the oldest keys first, so flooding it with new keys cannot wipe
// everyone else's limits.
const hits = new Map<string, number[]>();
function limit(key: string, max: number, windowMs: number, message = 'Too many requests. Wait a minute and try again.') {
  const now = Date.now();
  const list = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (list.length >= max) throw new Fail(429, message);
  list.push(now);
  hits.delete(key);
  hits.set(key, list);
  for (const k of hits.keys()) {
    if (hits.size <= 5000) break;
    hits.delete(k);
  }
}

// The brake every instance shares. Serverless instances keep no common memory, so X Layer does the counting: the
// helper's nonce now, against its nonce some blocks ago, is how many transactions it sent since. About one block
// a second: 600 blocks are ten minutes, 86,400 a day.
const BRAKES = [
  { blocks: 600n, max: 40, message: 'The gas helper is busy. Try again in a few minutes, or use a wallet.' },
  { blocks: 86_400n, max: 400, message: 'The gas helper has spent today’s gas. Try again tomorrow, or use a wallet.' },
];
async function brake(address: Address) {
  const head = await pub.getBlockNumber();
  const [now, ...then] = await Promise.all([
    pub.getTransactionCount({ address, blockNumber: head }),
    // A node that cannot answer for an old block skips that brake; the limits above still apply.
    ...BRAKES.map((b) => pub.getTransactionCount({ address, blockNumber: head - b.blocks }).catch(() => null)),
  ]);
  BRAKES.forEach((b, i) => {
    const before = then[i];
    if (before !== null && now - before >= b.max) throw new Fail(429, b.message);
  });
}

async function check(body: Record<string, unknown>) {
  const rawId = String(body.claimId ?? '');
  const rawRow = String(body.row ?? '');
  if (!/^\d{1,12}$/.test(rawId) || rawId === '0') throw new Fail(400, 'claimId must be a claim number.');
  if (!/^\d{1,5}$/.test(rawRow)) throw new Fail(400, 'row must be a row number.');
  const claimId = BigInt(rawId);
  const row = BigInt(rawRow);
  const rawTo = body.to === undefined || body.to === null || body.to === '' ? null : String(body.to);
  if (rawTo !== null && !isAddress(rawTo, { strict: false })) throw new Fail(400, 'to must be an address, or left out.');
  const to = rawTo ? getAddress(rawTo) : ('0x0000000000000000000000000000000000000000' as Address);
  limit(`claim:${claimId}`, 12, 600_000, 'This claim was checked many times just now. Wait a few minutes.');

  const address = xnor();
  const claim = await pub.readContract({ address, abi, functionName: 'getClaim', args: [claimId] });
  if (claim.status === 0) throw new Fail(404, `There is no claim #${claimId}.`);
  if (claim.status !== 1) throw new Fail(409, `Claim #${claimId} is no longer standing: it was caught or withdrawn.`);
  const spec = await pub.readContract({ address, abi, functionName: 'getSpec', args: [claim.specId] });
  if (row >= 1n << BigInt(spec.nIn)) throw new Fail(400, `Spec #${claim.specId} has rows 0 to ${2 ** spec.nIn - 1}.`);

  const { account, wallet } = relayer();
  const balance = await pub.getBalance({ address: account.address });
  if (balance < MIN_BALANCE) throw new Fail(503, 'The gas helper’s tank is empty. Use a wallet instead.');
  await brake(account.address);

  // Free dry run first: the answer, without spending anything. Only a row that catches the claim is sent.
  const call = { account, address, abi, functionName: 'check', args: [claimId, row, to], gas: CHECK_GAS } as const;
  const { result: holds } = await pub.simulateContract(call);
  if (holds) throw new Fail(409, `Row ${row} of claim #${claimId} matches the spec, so there is nothing to catch. The gas helper only sends checks that catch a wrong row; to record a matching row, use a wallet.`);
  const paidTo = to === '0x0000000000000000000000000000000000000000' ? account.address : to;
  const fees = await fees1559();
  // A node refuses a transaction unless the balance covers its gas limit at its highest price, so say it plainly.
  if (balance < CHECK_GAS * fees.maxFeePerGas) throw new Fail(503, 'Gas on X Layer costs more than the gas helper’s tank holds right now. Use a wallet instead.');
  const hash = await wallet.writeContract({ ...call, ...fees });
  try {
    const receipt = await pub.waitForTransactionReceipt({ hash, timeout: 25_000 });
    if (receipt.status !== 'success') throw new Fail(502, 'X Layer reverted the check. Nothing changed.');
    return { hash, block: receipt.blockNumber, gasUsed: receipt.gasUsed, holds: false, paidTo };
  } catch (e) {
    // Sent, but X Layer has not confirmed it yet: say so, with the hash, rather than call it a failure.
    if (e instanceof WaitForTransactionReceiptTimeoutError) return { hash, pending: true, holds: false, paidTo };
    throw e;
  }
}

/**
 * Fees for one check. The tip never goes above the base fee, because the tank is shared and X Layer does not need
 * one (its nodes suggest 1 wei). The cap is twice the base fee plus the tip, so a rising base fee still gets in.
 */
async function fees1559() {
  const [block, suggested] = await Promise.all([pub.getBlock(), pub.estimateMaxPriorityFeePerGas().catch(() => 0n)]);
  const base = block.baseFeePerGas ?? (await pub.getGasPrice());
  const maxPriorityFeePerGas = suggested < base ? suggested : base;
  return { maxFeePerGas: base * 2n + maxPriorityFeePerGas, maxPriorityFeePerGas };
}

async function info() {
  xnor();
  const { account } = relayer();
  const balance = await pub.getBalance({ address: account.address });
  return { relayer: account.address, xnor: XNOR, balance: formatEther(balance), ok: balance >= MIN_BALANCE };
}

export function OPTIONS(): Response {
  return new Response(null, { status: 204, headers: CORS });
}

export async function GET(): Promise<Response> {
  try {
    return json(await info());
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : 'error' }, e instanceof Fail ? e.status : 500);
  }
}

export async function POST(req: Request): Promise<Response> {
  try {
    // Vercel sets x-real-ip to the caller's address; x-forwarded-for is the fallback elsewhere.
    const ip = (req.headers.get('x-real-ip') ?? req.headers.get('x-forwarded-for') ?? 'local').split(',')[0].trim();
    limit(`ip:${ip}`, 20, 60_000);
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    switch (body.action) {
      case 'info':
        return json(await info());
      case 'check': {
        limit(`ip-check:${ip}`, 12, 600_000, 'You have run many checks just now. Wait a few minutes, or use a wallet.');
        const r = await check(body);
        return json(r, 'pending' in r ? 202 : 200);
      }
      default:
        throw new Fail(400, 'Unknown action.');
    }
  } catch (e) {
    if (e instanceof Fail) return json({ error: e.message }, e.status);
    const err = e as { shortMessage?: string; message?: string; walk?: (f: (x: unknown) => boolean) => unknown };
    const msg = err.shortMessage ?? err.message ?? 'error';
    return json({ error: msg.split('\n')[0].slice(0, 240) }, 500);
  }
}
