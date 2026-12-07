import { defineChain, getAddress, type Address } from 'viem';
import { DEPLOYMENTS } from './deployments.gen.ts';
import { XLAYER_AREA } from './names.ts';

/** X Layer mainnet. OKB pays gas; about one block a second. */
export const xlayer = defineChain({
  id: 196,
  name: 'X Layer',
  nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 },
  rpcUrls: { default: { http: ['https://rpc.xlayer.tech', 'https://xlayerrpc.okx.com'] } },
  blockExplorers: { default: { name: 'OKX Explorer', url: 'https://web3.okx.com/explorer/xlayer' } },
  contracts: { multicall3: { address: '0xcA11bde05977b3631167028862bE2a173976CA11' } },
});

/** TapeOut on X Layer, read from the chain on 6 Dec 2026. */
export const TAPEOUT = {
  factory: '0x1f09DAeFA827f02CBb40967cc91b259763760761' as Address,
  cpu0: '0x839bdD6fa7A66416A609A735e11DE5411B98574e' as Address,
  /** Processor 0's circuit #105 is one NAND gate. The compiler's gates are REFs to it: no transistor tokens. */
  nandCell: 105n,
  gateway: 'tapekit.org',
  /** X Layer's area code in TapeOut names (TAP-10 §2.1): circuit #124 on processor 0 is `#124@2.0`. */
  area: XLAYER_AREA,
} as const;

export interface Seed {
  circuits: readonly number[];
  specs: readonly number[];
  claims: readonly number[];
  bounties: readonly number[];
}

export interface Deployment {
  name: string;
  chainId: number;
  block: number;
  deployer: Address;
  treasury: Address;
  factory: Address;
  cpu0: Address;
  nandCell: number;
  xnor: Address;
  seed?: Seed;
}

function pick(): Deployment | null {
  const wanted = (import.meta.env.VITE_DEPLOYMENT as string | undefined) ?? 'xlayer';
  const all = DEPLOYMENTS as unknown as Record<string, Omit<Deployment, 'name'>>;
  // Only a dev server may fall back to whatever was deployed (the fork rehearsal). A production build without
  // mainnet addresses says "not deployed yet" rather than point at a fork's contracts.
  const name = wanted in all ? wanted : import.meta.env.DEV ? Object.keys(all)[0] : undefined;
  if (!name) return null;
  const d = all[name];
  return { name, ...d, xnor: getAddress(d.xnor), treasury: getAddress(d.treasury), deployer: getAddress(d.deployer) };
}

export const deployment = pick();

/** The copy stored on X Layer (TapeOut DeWEB) talks only to X Layer's own nodes and never to the gas helper. */
export const ONCHAIN_COPY = import.meta.env.VITE_HOSTING === 'deweb';

const url = (v: unknown) => (typeof v === 'string' ? v.trim().replace(/\/$/, '') : '');
export const APP_URL = url(import.meta.env.VITE_APP_URL);
export const REPO_URL = url(import.meta.env.VITE_REPO_URL);
export const VIDEO_URL = url(import.meta.env.VITE_VIDEO_URL);

/** X Layer nodes a DeWEB site may call. */
export const SITE_NODES = ['https://rpc.xlayer.tech', 'https://xlayerrpc.okx.com'];

/** RPC endpoints, most trusted first. VITE_RPC_URL (comma-separated) points the app at a fork or other nodes. */
const listed = url(import.meta.env.VITE_RPC_URL)
  .split(',')
  .map((u) => u.trim())
  .filter(Boolean);
export const RPC_URLS: string[] = listed.length ? listed : ONCHAIN_COPY ? SITE_NODES : [...SITE_NODES, 'https://xlayer.drpc.org'];
export const ON_FORK = listed.some((u) => /127\.0\.0\.1|localhost/.test(u));
/** Where the app is reading, for sentences like "not on X Layer mainnet yet". */
export const NETWORK_NAME = ON_FORK ? 'this fork' : 'X Layer mainnet';

/** The gas helper: "same-origin" (/api/relay next to the app), a URL, or nothing. Never on the on-chain copy. */
const relayEnv = import.meta.env.VITE_RELAYER_URL === undefined && import.meta.env.PROD ? 'same-origin' : url(import.meta.env.VITE_RELAYER_URL);
export const RELAYER_URL: string = relayEnv === 'same-origin' ? '' : relayEnv;
export const HAS_RELAYER = !ONCHAIN_COPY && relayEnv.length > 0;

export const EXPLORER = xlayer.blockExplorers.default.url;
export const explorerTx = (hash: string) => `${EXPLORER}/tx/${hash}`;
export const explorerAddress = (a: string) => `${EXPLORER}/address/${a}`;
export const explorerBlock = (n: bigint | number) => `${EXPLORER}/block/${n}`;
