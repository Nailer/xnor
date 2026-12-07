import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  createWalletClient,
  custom,
  getAddress,
  http,
  type Account,
  type Address,
  type Chain,
  type EIP1193Provider,
  type Hex,
  type LocalAccount,
  type Transport,
  type WalletClient,
} from 'viem';
import { RPC_URLS, xlayer } from './config.ts';

export type AnyWallet = WalletClient<Transport, Chain, Account>;

export interface WalletOption {
  id: string;
  name: string;
  icon?: string;
  provider?: EIP1193Provider;
  /** Local test account (dev builds against a local fork only; never in a production bundle). */
  devAccount?: LocalAccount;
}

/** Thrown when the person closes the wallet picker: not an error, just a change of mind. */
export class WalletClosed extends Error {
  constructor() {
    super('closed');
  }
}

interface WalletCtx {
  options: WalletOption[];
  account?: Address;
  client?: AnyWallet;
  walletName?: string;
  picker: boolean;
  busy: boolean;
  error?: string;
  openPicker(): void;
  closePicker(): void;
  connect(o: WalletOption): Promise<void>;
  disconnect(): void;
  /** The connected wallet on X Layer, asking the person to connect (or switch network) only now. */
  ensure(): Promise<AnyWallet>;
}

const Ctx = createContext<WalletCtx | null>(null);

const X_LAYER_PARAMS = {
  chainId: '0xc4' as const,
  chainName: 'X Layer',
  nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 },
  rpcUrls: ['https://rpc.xlayer.tech'],
  blockExplorerUrls: ['https://web3.okx.com/explorer/xlayer'],
};

async function ensureXLayer(p: EIP1193Provider) {
  const id = await p.request({ method: 'eth_chainId' });
  if (parseInt(id, 16) === xlayer.id) return;
  try {
    await p.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: X_LAYER_PARAMS.chainId }] });
  } catch (e) {
    const err = e as { code?: number; message?: string };
    if (err.code === 4902 || /unrecognized|not added|unknown chain/i.test(err.message ?? '')) {
      await p.request({ method: 'wallet_addEthereumChain', params: [X_LAYER_PARAMS] });
    } else throw e;
  }
}

const LAST = 'xnor.wallet';
const DEV_KEY = (import.meta.env.DEV ? (import.meta.env.VITE_DEV_KEY as Hex | undefined) : undefined) || undefined;

function makeClient(o: WalletOption, address: Address): AnyWallet {
  if (o.devAccount) {
    return createWalletClient({ account: o.devAccount, chain: xlayer, transport: http(RPC_URLS[0]) }) as unknown as AnyWallet;
  }
  return createWalletClient({ account: address, chain: xlayer, transport: custom(o.provider!) }) as unknown as AnyWallet;
}

export function WalletProvider({ children }: { children: ReactNode }) {
  const [options, setOptions] = useState<WalletOption[]>([]);
  const [account, setAccount] = useState<Address>();
  const [client, setClient] = useState<AnyWallet>();
  const [current, setCurrent] = useState<WalletOption>();
  const [picker, setPicker] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const pending = useRef<{ resolve: (w: AnyWallet) => void; reject: (e: Error) => void } | null>(null);
  const clientRef = useRef<AnyWallet>();
  const currentRef = useRef<WalletOption>();
  clientRef.current = client;
  currentRef.current = current;

  // Discover wallets (EIP-6963), with OKX Wallet's own injection as a fallback.
  useEffect(() => {
    const found = new Map<string, WalletOption>();
    let dev: WalletOption | null = null;
    let alive = true;
    const publish = () => {
      const list = [...found.values()];
      list.sort((a, b) => Number(/okx|okex/i.test(b.id + b.name)) - Number(/okx|okex/i.test(a.id + a.name)));
      if (dev) list.push(dev);
      setOptions(list);
    };
    // The local signer is loaded only by the dev server: a production build drops this branch and the signer code.
    if (import.meta.env.DEV && DEV_KEY) {
      import('viem/accounts').then(({ privateKeyToAccount }) => {
        if (!alive) return;
        dev = { id: 'dev', name: 'Local test account', devAccount: privateKeyToAccount(DEV_KEY) };
        publish();
      });
    }
    const onAnnounce = (ev: Event) => {
      const d = (ev as CustomEvent<{ info: { uuid: string; name: string; icon: string; rdns: string }; provider: EIP1193Provider }>)
        .detail;
      const id = d.info.rdns || d.info.uuid;
      found.set(id, { id, name: d.info.name, icon: d.info.icon, provider: d.provider });
      publish();
    };
    window.addEventListener('eip6963:announceProvider', onAnnounce);
    window.dispatchEvent(new Event('eip6963:requestProvider'));
    const t = setTimeout(() => {
      const w = window as unknown as { okxwallet?: EIP1193Provider; ethereum?: EIP1193Provider & { isMetaMask?: boolean } };
      if (w.okxwallet && ![...found.keys()].some((k) => /okex|okx/i.test(k)))
        found.set('com.okex.wallet', { id: 'com.okex.wallet', name: 'OKX Wallet', provider: w.okxwallet });
      if (!found.size && w.ethereum) found.set('injected', { id: 'injected', name: 'Browser wallet', provider: w.ethereum });
      publish();
    }, 350);
    return () => {
      alive = false;
      window.removeEventListener('eip6963:announceProvider', onAnnounce);
      clearTimeout(t);
    };
  }, []);

  const finish = useCallback((o: WalletOption, address: Address) => {
    const c = makeClient(o, address);
    setCurrent(o);
    setAccount(address);
    setClient(c);
    clientRef.current = c;
    try {
      localStorage.setItem(LAST, o.id);
    } catch {
      /* ignore */
    }
    return c;
  }, []);

  // Quietly restore the last wallet, without a popup.
  useEffect(() => {
    let last: string | null = null;
    try {
      last = localStorage.getItem(LAST);
    } catch {
      /* ignore */
    }
    if (!last || account) return;
    const o = options.find((x) => x.id === last);
    if (!o) return;
    if (o.devAccount) {
      finish(o, o.devAccount.address);
      return;
    }
    o.provider
      ?.request({ method: 'eth_accounts' })
      .then((accs) => {
        if (accs[0]) finish(o, getAddress(accs[0]));
      })
      .catch(() => {});
  }, [options, account, finish]);

  // Follow account switches made inside the wallet.
  useEffect(() => {
    const p = current?.provider as (EIP1193Provider & { removeListener?: (e: string, f: (...a: unknown[]) => void) => void }) | undefined;
    if (!p?.on) return;
    const onAccounts = (accs: unknown) => {
      const list = accs as string[];
      if (!list?.[0]) {
        setAccount(undefined);
        setClient(undefined);
        return;
      }
      finish(current!, getAddress(list[0]));
    };
    p.on('accountsChanged', onAccounts as never);
    return () => p.removeListener?.('accountsChanged', onAccounts as never);
  }, [current, finish]);

  const connect = useCallback(
    async (o: WalletOption) => {
      setBusy(true);
      setError(undefined);
      try {
        let address: Address;
        if (o.devAccount) address = o.devAccount.address;
        else {
          const accs = await o.provider!.request({ method: 'eth_requestAccounts' });
          if (!accs[0]) throw new Error('The wallet shared no account.');
          address = getAddress(accs[0]);
          await ensureXLayer(o.provider!);
        }
        const c = finish(o, address);
        setPicker(false);
        pending.current?.resolve(c);
        pending.current = null;
      } catch (e) {
        const err = e as { code?: number; message?: string };
        setError(err.code === 4001 ? 'You closed the request in your wallet.' : (err.message ?? 'The wallet did not connect.'));
      } finally {
        setBusy(false);
      }
    },
    [finish],
  );

  const closePicker = useCallback(() => {
    setPicker(false);
    setError(undefined);
    pending.current?.reject(new WalletClosed());
    pending.current = null;
  }, []);

  const disconnect = useCallback(() => {
    setAccount(undefined);
    setClient(undefined);
    setCurrent(undefined);
    try {
      localStorage.removeItem(LAST);
    } catch {
      /* ignore */
    }
  }, []);

  const ensure = useCallback(async () => {
    const c = clientRef.current;
    const o = currentRef.current;
    if (c && o) {
      if (o.provider) await ensureXLayer(o.provider);
      return c;
    }
    setPicker(true);
    return new Promise<AnyWallet>((resolve, reject) => {
      pending.current?.reject(new WalletClosed());
      pending.current = { resolve, reject };
    });
  }, []);

  const value = useMemo<WalletCtx>(
    () => ({
      options,
      account,
      client,
      walletName: current?.name,
      picker,
      busy,
      error,
      openPicker: () => setPicker(true),
      closePicker,
      connect,
      disconnect,
      ensure,
    }),
    [options, account, client, current, picker, busy, error, closePicker, connect, disconnect, ensure],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useWallet(): WalletCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error('useWallet outside WalletProvider');
  return c;
}
