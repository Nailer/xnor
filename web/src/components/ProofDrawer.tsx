import { useEffect, useRef, useSyncExternalStore } from 'react';
import { Link } from 'react-router-dom';
import { CROSS_CHECK, nodeHosts } from '../lib/chain/client.ts';
import { deployment, NETWORK_NAME, ON_FORK, ONCHAIN_COPY, REPO_URL, TAPEOUT } from '../lib/chain/config.ts';
import { tapeLabel } from '../lib/chain/names.ts';
import { overview } from '../lib/chain/reads.ts';
import { sentTxs } from '../lib/chain/tx.ts';
import { okb, num } from '../lib/format.ts';
import { useAsync, useBlock } from '../lib/hooks.ts';
import { Addr, BlockLink, TxLink } from './ui.tsx';

/** Everything a sceptic needs to check Xnor's claims for themselves, one click from any page. */
export function ProofDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { block } = useBlock();
  const ov = useAsync(overview, [], { enabled: open && !!deployment, refreshMs: open ? 8000 : undefined });
  const txs = useSyncExternalStore(sentTxs.subscribe, sentTxs.list);
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    panel.current?.focus();
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  const o = ov.data;
  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-[color-mix(in_srgb,var(--ink)_35%,transparent)]" onClick={onClose}>
      <aside
        ref={panel}
        tabIndex={-1}
        className="h-full w-full max-w-md overflow-y-auto bg-sheet border-l border-rule p-6 outline-none"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="proof-title"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="proof-title" className="display text-2xl">
              Check it yourself
            </h2>
            <p className="caption mt-1.5 text-[0.9rem]">Every number in Xnor comes from these contracts on X Layer. Nothing is stored on our side.</p>
          </div>
          <button type="button" className="btn btn-ghost btn-sm -mr-2" onClick={onClose} aria-label="Close">
            <svg width="16" height="16" viewBox="0 0 20 20" aria-hidden>
              <path d="M4 4l12 12M16 4 4 16" stroke="currentColor" strokeWidth="2.2" />
            </svg>
          </button>
        </div>

        <dl className="mt-6 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2.5 text-sm">
          <dt className="text-slate">Network</dt>
          <dd>{ON_FORK ? 'A local copy (fork) of X Layer mainnet, chain 196' : 'X Layer mainnet, chain 196'}</dd>
          <dt className="text-slate">Latest block</dt>
          <dd>{block ? <BlockLink n={block.number} /> : 'reading…'}</dd>
          <dt className="text-slate">Nodes</dt>
          <dd>
            {nodeHosts().join(', ')}
            {CROSS_CHECK && <span className="text-slate"> (a free check asks two of them and compares)</span>}
          </dd>
          <dt className="text-slate">Xnor</dt>
          <dd>{deployment ? <Addr address={deployment.xnor} /> : `not on ${NETWORK_NAME} yet`}</dd>
          {deployment && (
            <>
              <dt className="text-slate">Deployed</dt>
              <dd>
                block <BlockLink n={deployment.block} />
              </dd>
            </>
          )}
          <dt className="text-slate">TapeOut factory</dt>
          <dd>
            <Addr address={TAPEOUT.factory} />
          </dd>
          <dt className="text-slate">Processor 0</dt>
          <dd>
            <Addr address={TAPEOUT.cpu0} />
          </dd>
          <dt className="text-slate">NAND cell</dt>
          <dd>
            <Link className="link" to={`/chip/${TAPEOUT.cpu0}/${TAPEOUT.nandCell}`} onClick={onClose}>
              circuit #{TAPEOUT.nandCell.toString()} on processor 0
            </Link>{' '}
            <span className="mono text-slate">({tapeLabel(TAPEOUT.nandCell, 0)})</span>
          </dd>
        </dl>

        {o && (
          <>
            <h3 className="display text-lg mt-8 mb-2">Market totals, read just now</h3>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm nums">
              <dt className="text-slate">Specs</dt>
              <dd>{num(o.specCount)}</dd>
              <dt className="text-slate">Claims</dt>
              <dd>
                {num(o.claimCount)} ({num(o.claimsBroken)} caught)
              </dd>
              <dt className="text-slate">Rows run through eval</dt>
              <dd>{num(o.rowsChecked)}</dd>
              <dt className="text-slate">Paid to checkers</dt>
              <dd>{okb(o.paidToCheckers)} OKB</dd>
              <dt className="text-slate">Paid to winners</dt>
              <dd>{okb(o.paidToWinners)} OKB</dd>
              <dt className="text-slate">Fee on bounties</dt>
              <dd>{(o.feeBps / 100).toFixed(2)}%</dd>
              <dt className="text-slate">Minimum deposit</dt>
              <dd>{okb(o.minDeposit)} OKB</dd>
            </dl>
          </>
        )}

        <h3 className="display text-lg mt-8 mb-2">Where each step happens</h3>
        <ul className="text-sm space-y-1.5">
          <li>
            <b className="font-semibold">In your browser:</b> compiling, drawing, and checking every row of an answer sheet.
          </li>
          <li>
            <b className="font-semibold">Asked of X Layer, free:</b> each circuit's <span className="mono">eval</span> on its own processor, and every record shown.
          </li>
          <li>
            <b className="font-semibold">Sent to X Layer:</b> tape-outs, specs, claims, checks and bounties. Only these cost gas.
          </li>
          {ONCHAIN_COPY && <li>This copy of the app is itself stored on X Layer (TapeOut DeWEB) and talks only to X Layer's own nodes.</li>}
        </ul>

        <h3 className="display text-lg mt-8 mb-2">This visit's transactions</h3>
        {txs.length === 0 ? (
          <p className="text-sm text-slate">None yet. Each one you send appears here with its link.</p>
        ) : (
          <ul className="text-sm space-y-2">
            {txs.map((t) => (
              <li key={t.hash}>
                {t.what} <span className="text-slate">via {t.via}</span>
                <br />
                <TxLink hash={t.hash} />
              </li>
            ))}
          </ul>
        )}

        <div className="mt-8 flex flex-wrap gap-2">
          <Link to="/proof" className="btn btn-quiet btn-sm" onClick={onClose}>
            Full proof page
          </Link>
          <Link to="/tap02" className="btn btn-quiet btn-sm" onClick={onClose}>
            TAP-02 conformance
          </Link>
          {REPO_URL && (
            <a className="btn btn-quiet btn-sm" href={REPO_URL} target="_blank" rel="noreferrer">
              Source code
            </a>
          )}
        </div>
      </aside>
    </div>
  );
}
