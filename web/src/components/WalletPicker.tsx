import { useEffect, useRef } from 'react';
import { useWallet } from '../lib/chain/wallet.tsx';

/** Opens only when an action truly needs a wallet: taping out, claiming, posting with your own name, or funding. */
export function WalletPicker() {
  const w = useWallet();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!w.picker) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && w.closePicker();
    window.addEventListener('keydown', onKey);
    box.current?.querySelector<HTMLElement>('button')?.focus();
    return () => window.removeEventListener('keydown', onKey);
  }, [w.picker, w]);
  if (!w.picker) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[color-mix(in_srgb,var(--ink)_45%,transparent)] p-0 sm:p-6"
      onClick={w.closePicker}
      role="dialog"
      aria-modal="true"
      aria-labelledby="wallet-title"
    >
      <div ref={box} className="sheet w-full sm:max-w-md p-6 sm:p-7 rounded-b-none sm:rounded-[14px]" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="wallet-title" className="display text-2xl">
              Connect a wallet
            </h2>
            <p className="caption mt-2 text-[0.9rem]">This step sends a transaction on X Layer, so it needs a wallet with a little OKB. If your wallet is on another network, it will ask to switch.</p>
          </div>
          <button type="button" className="btn btn-ghost btn-sm -mr-2" onClick={w.closePicker} aria-label="Close">
            <svg width="16" height="16" viewBox="0 0 20 20" aria-hidden>
              <path d="M4 4l12 12M16 4 4 16" stroke="currentColor" strokeWidth="2.2" />
            </svg>
          </button>
        </div>
        <div className="mt-6 grid gap-2">
          {w.options.map((o) => (
            <button key={o.id} type="button" className="btn btn-quiet justify-start w-full h-14 text-base" disabled={w.busy} onClick={() => void w.connect(o)}>
              {o.icon ? <img src={o.icon} alt="" className="size-7" /> : <span className="size-7 rounded-md bg-sheet-2" aria-hidden />}
              <span>{o.name}</span>
            </button>
          ))}
          {w.options.length === 0 && (
            <div className="text-sm space-y-2">
              <p>No wallet was found in this browser.</p>
              <p className="text-slate">
                Install{' '}
                <a className="link" href="https://web3.okx.com/download" target="_blank" rel="noreferrer">
                  OKX Wallet
                </a>{' '}
                or open this page in the OKX app. Everything else in Xnor works without one, including catching a wrong claim.
              </p>
            </div>
          )}
        </div>
        {w.error && <p className="mt-4 text-sm well p-3">{w.error}</p>}
      </div>
    </div>
  );
}
