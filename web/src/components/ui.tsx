import { useState, type ReactNode } from 'react';
import type { Hex } from 'viem';
import { explorerAddress, explorerBlock, explorerTx } from '../lib/chain/config.ts';
import type { TxState } from '../lib/chain/tx.ts';
import { explain } from '../lib/errors.ts';
import { shortAddr } from '../lib/format.ts';

export function Logo({ className = '' }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 ${className}`}>
      <svg viewBox="0 0 64 64" className="size-7" aria-hidden>
        <rect width="64" height="64" rx="14" fill="var(--cobalt)" />
        <g fill="none" stroke="var(--on-cobalt)" strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M6 25.5h9.2M6 38.5h9.2" />
          <path d="M11.5 15c4.6 5.4 4.6 28.6 0 34" />
          <path d="M17.5 15c4.6 5.4 4.6 28.6 0 34c12.5 0 21-5.4 26-17c-5-11.6-13.5-17-26-17z" />
          <circle cx="47.6" cy="32" r="3.4" />
          <path d="M51 32h6" />
        </g>
      </svg>
      <span className="display text-[1.35rem] leading-none tracking-[-0.03em]">Xnor</span>
    </span>
  );
}

export function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'blocked'>('idle');
  return (
    <>
      <button
        type="button"
        className="btn btn-ghost btn-sm caption"
        onClick={() => {
          copyText(text).then((ok) => {
            setState(ok ? 'copied' : 'blocked');
            setTimeout(() => setState('idle'), ok ? 1400 : 3000);
          });
        }}
        aria-label={`${label}: ${text}`}
      >
        {state === 'copied' ? 'Copied' : state === 'blocked' ? 'Copy blocked' : label}
      </button>
      <span role="status" className="sr-only">
        {state === 'copied' ? 'Copied.' : state === 'blocked' ? 'This browser blocked copying. Select the text and copy it yourself.' : ''}
      </span>
    </>
  );
}

/** The clipboard API first, then the older copy command, which some browsers and embedding pages still allow. */
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const focused = document.activeElement as HTMLElement | null;
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
    document.body.append(area);
    area.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    area.remove();
    focused?.focus();
    return ok;
  }
}

export function Addr({ address, full = false, plain = false }: { address: string; full?: boolean; plain?: boolean }) {
  const text = full ? address : shortAddr(address);
  if (plain) return <span className={`mono${full ? ' break-all' : ''}`}>{text}</span>;
  return (
    <a className={`mono link${full ? ' break-all' : ''}`} href={explorerAddress(address)} target="_blank" rel="noreferrer" title={address}>
      {text}
    </a>
  );
}

export function TxLink({ hash, children }: { hash: Hex | string; children?: ReactNode }) {
  return (
    <a className="mono link" href={explorerTx(hash)} target="_blank" rel="noreferrer" title={hash}>
      {children ?? `${hash.slice(0, 10)}…`}
    </a>
  );
}

export function BlockLink({ n }: { n: number | bigint }) {
  return (
    <a className="link nums" href={explorerBlock(n)} target="_blank" rel="noreferrer">
      {Number(n).toLocaleString()}
    </a>
  );
}

/** The verdict mark: = (equal, blue) or ≠ (differs, hatched). */
export function Verdict({ equal, children, size = 'md' }: { equal: boolean; children?: ReactNode; size?: 'sm' | 'md' }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md font-semibold ${size === 'sm' ? 'px-1.5 py-0.5 text-xs' : 'px-2.5 py-1 text-sm'} ${
        equal ? 'verdict-eq' : 'verdict-ne'
      }`}
    >
      <span className="display text-[1.15em] leading-none" aria-hidden>
        {equal ? '=' : '≠'}
      </span>
      <span className={equal ? '' : 'bg-sheet px-1 rounded-sm'}>{children ?? (equal ? 'Equal' : 'Differs')}</span>
    </span>
  );
}

export function Bit({ v }: { v: number | boolean }) {
  return <span className={`bit ${v ? 'hi' : ''}`}>{v ? 1 : 0}</span>;
}

export function Bits({ value, width, label }: { value: number; width: number; label?: string }) {
  return (
    <span className="inline-flex items-center gap-0.5" aria-label={label ? `${label} = ${value}` : undefined}>
      {Array.from({ length: width }, (_, i) => width - 1 - i).map((b) => (
        <Bit key={b} v={(Math.floor(value / 2 ** b) & 1) === 1} />
      ))}
    </span>
  );
}

export function SectionHead({ title, aside, id, level = 2 }: { title: ReactNode; aside?: ReactNode; id?: string; level?: 2 | 3 }) {
  const H = level === 2 ? 'h2' : 'h3';
  return (
    <div className="section-head" id={id}>
      <H className={`display ${level === 2 ? 'text-[1.45rem]' : 'text-[1.1rem]'}`}>{title}</H>
      {aside && <div className="caption">{aside}</div>}
    </div>
  );
}

export function Stat({ value, label, hint }: { value: ReactNode; label: string; hint?: string }) {
  return (
    <div className="min-w-0">
      <div className="display text-[1.9rem] leading-none nums tracking-[-0.03em]">{value}</div>
      <div className="mt-1.5 text-sm text-slate" title={hint}>
        {label}
      </div>
    </div>
  );
}

export function Skeleton({ className = '' }: { className?: string }) {
  return <div className={`animate-pulse rounded-md bg-sheet-2 ${className}`} aria-hidden />;
}

export function Loading({ what }: { what: string }) {
  return (
    <div className="flex flex-col gap-2 py-2" role="status" aria-live="polite">
      <span className="sr-only">Reading {what} from X Layer…</span>
      <Skeleton className="h-4 w-2/3" />
      <Skeleton className="h-4 w-1/2" />
      <Skeleton className="h-4 w-3/5" />
    </div>
  );
}

export function ErrorNote({ error, retry }: { error: unknown; retry?: () => void }) {
  return (
    <div className="well p-4 text-sm flex flex-wrap items-center gap-3" role="alert">
      <span className="verdict-ne rounded px-1.5 font-semibold">!</span>
      <span className="flex-1 min-w-[12rem]">{explain(error)}</span>
      {retry && (
        <button type="button" className="btn btn-quiet btn-sm" onClick={retry}>
          Try again
        </button>
      )}
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="well p-6">
      <p className="font-semibold">{title}</p>
      {children && <div className="mt-1 text-sm text-slate">{children}</div>}
    </div>
  );
}

/** Where a transaction is: in the wallet, on its way, in a block, or refused (and why). */
export function TxStatus({ state, done }: { state: TxState; done?: ReactNode }) {
  if (state.phase === 'idle') return null;
  return (
    <div className="text-sm mt-3" role="status" aria-live="polite">
      {state.phase === 'wallet' && <p>Confirm in your wallet…</p>}
      {state.phase === 'pending' && state.hash && (
        <p>
          Sent. Waiting for X Layer to put <TxLink hash={state.hash} /> in a block…
        </p>
      )}
      {state.phase === 'done' && state.receipt && (
        <p>
          {done ?? 'Done.'} In block <BlockLink n={state.receipt.blockNumber} />, transaction <TxLink hash={state.receipt.transactionHash} />.
        </p>
      )}
      {state.phase === 'error' && (
        <p className="well p-3">
          {state.error}
          {state.hash && (
            <>
              {' '}
              Transaction: <TxLink hash={state.hash} />.
            </>
          )}
        </p>
      )}
    </div>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5 text-sm min-w-0 max-w-full">
      <span className="font-medium">{label}</span>
      {children}
      {hint && <span className="caption">{hint}</span>}
    </label>
  );
}
