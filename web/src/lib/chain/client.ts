import { createPublicClient, fallback, http, type PublicClient } from 'viem';
import { RPC_URLS, xlayer } from './config.ts';

const transport = (url: string) => http(url, { batch: { batchSize: 10, wait: 8 }, timeout: 20_000, retryCount: 1 });

/**
 * One client for every read. Calls made in the same tick are folded into one Multicall3 eth_call, so a page
 * that needs fifty values costs one round trip. If the first node fails, the next one answers.
 */
export const publicClient = createPublicClient({
  chain: xlayer,
  transport: fallback(RPC_URLS.map(transport), { rank: false, retryCount: 1 }),
  batch: { multicall: { batchSize: 4096, wait: 12 } },
  pollingInterval: 2_000,
}) as PublicClient;

export const nodeHost = (i: number) => {
  try {
    return new URL(RPC_URLS[i]).host;
  } catch {
    return RPC_URLS[i] ?? '';
  }
};

/** Every configured node by name, for the proof drawer. */
export const nodeHosts = () => RPC_URLS.map((_, i) => nodeHost(i));

/** One client per node, with no fallback, so an answer can be credited to the node that gave it. */
const nodeClients = RPC_URLS.map((url) => createPublicClient({ chain: xlayer, transport: http(url, { timeout: 12_000, retryCount: 0 }) }) as PublicClient);

/** True when there is more than one node, so a free check can be cross-checked. */
export const CROSS_CHECK = nodeClients.length > 1;

export interface NodeAnswer<T> {
  host: string;
  value: T;
}

/**
 * Asks two different nodes the same question, in list order, moving on to the next node whenever one fails
 * (some networks cannot reach a node at all). When two nodes run by different operators give the same answer
 * for a circuit's `eval`, a lying node is ruled out. Returns the answers in list order: none, one or two.
 */
export async function askTwoNodes<T>(fn: (client: PublicClient) => Promise<T>): Promise<NodeAnswer<T>[]> {
  const got: (NodeAnswer<T> & { i: number })[] = [];
  let next = 0;
  const lane = async () => {
    while (next < nodeClients.length && got.length < 2) {
      const i = next++;
      try {
        got.push({ i, host: nodeHost(i), value: await fn(nodeClients[i]) });
        return;
      } catch {
        // This node did not answer: the lane tries the next one.
      }
    }
  };
  await Promise.all([lane(), lane()]);
  return got.sort((a, b) => a.i - b.i).map(({ host, value }) => ({ host, value }));
}
