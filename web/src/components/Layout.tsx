import { useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { APP_URL, deployment, NETWORK_NAME, ON_FORK, ONCHAIN_COPY, REPO_URL, VIDEO_URL } from '../lib/chain/config.ts';
import { useWallet } from '../lib/chain/wallet.tsx';
import { shortAddr } from '../lib/format.ts';
import { useBlock, useTheme } from '../lib/hooks.ts';
import { setTheme } from '../lib/theme.ts';
import { ProofDrawer } from './ProofDrawer.tsx';
import { Logo } from './ui.tsx';
import { WalletPicker } from './WalletPicker.tsx';

const NAV = [
  { to: '/lab', label: 'Lab' },
  { to: '/specs', label: 'Specs' },
  { to: '/circuits', label: 'Circuits' },
  { to: '/learn', label: 'Learn' },
];

function ThemeToggle({ className = '' }: { className?: string }) {
  const t = useTheme();
  const next = t === 'dark' ? 'light' : 'dark';
  return (
    <button type="button" className={`btn btn-ghost btn-sm ${className}`} onClick={() => setTheme(next)} aria-label={`Switch to the ${next} theme`} title={`Switch to the ${next} theme`}>
      <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden>
        {t === 'dark' ? (
          <g fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
            <circle cx="12" cy="12" r="4.2" />
            <path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6" />
          </g>
        ) : (
          <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
        )}
      </svg>
    </button>
  );
}

function ChainPill({ onOpen }: { onOpen: () => void }) {
  const { block, blockError } = useBlock();
  const status = blockError ? 'X Layer not answering' : block ? `${ON_FORK ? 'Fork' : 'X Layer'} #${Number(block.number).toLocaleString()}` : 'X Layer';
  return (
    <button type="button" className="btn btn-ghost btn-sm gap-2 px-2.5" onClick={onOpen} title="Contracts, nodes and transactions: check them yourself" aria-label={`${status}. Open the proof drawer.`}>
      <span className={`inline-block size-2 rounded-full ${block && !blockError ? 'bg-cobalt' : 'bg-rule'}`} aria-hidden />
      {/* On a phone the dot alone says whether X Layer answers; the block number needs the room of a wider screen. */}
      <span className="hidden sm:inline nums text-[0.8125rem]">{status}</span>
      <span className={`text-[0.8125rem] ${blockError ? 'sm:hidden' : 'text-slate sm:hidden md:inline'}`}>{blockError ? 'Offline' : 'Proof'}</span>
    </button>
  );
}

function WalletButton() {
  const w = useWallet();
  if (w.account)
    return (
      <button type="button" className="btn btn-quiet btn-sm mono" onClick={w.disconnect} title={`${w.walletName}: ${w.account}. Click to disconnect.`}>
        {shortAddr(w.account)}
      </button>
    );
  return (
    <button type="button" className="btn btn-quiet btn-sm" onClick={w.openPicker} title="Only needed to tape out, claim or fund. Everything else works without one.">
      Connect
    </button>
  );
}

export function Layout({ children }: { children: ReactNode }) {
  const [proof, setProof] = useState(false);
  const [menu, setMenu] = useState(false);
  const loc = useLocation();
  useEffect(() => {
    setMenu(false);
    window.scrollTo({ top: 0 });
  }, [loc.pathname]);

  return (
    <div className="min-h-screen flex flex-col">
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <header className="sticky top-0 z-30 border-b border-rule bg-[color-mix(in_srgb,var(--paper)_88%,transparent)] backdrop-blur-md">
        <div className="mx-auto max-w-[1240px] px-4 sm:px-6 h-14 flex items-center gap-2">
          <Link to="/" className="mr-3 shrink-0" aria-label="Xnor home">
            <Logo />
          </Link>
          <nav className="hidden md:flex items-center gap-0.5" aria-label="Main">
            {NAV.map((n) => (
              <NavLink key={n.to} to={n.to} className={({ isActive }) => `btn btn-ghost btn-sm ${isActive ? 'bg-sheet-2 font-semibold' : 'font-medium text-slate hover:text-ink'}`}>
                {n.label}
              </NavLink>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-1">
            <ChainPill onOpen={() => setProof(true)} />
            <ThemeToggle className="hidden sm:inline-flex" />
            <WalletButton />
            <button type="button" className="btn btn-ghost btn-sm md:hidden" aria-expanded={menu} aria-controls="mobile-nav" onClick={() => setMenu((m) => !m)} aria-label="Menu">
              <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden>
                <path d={menu ? 'M5 5l14 14M19 5 5 19' : 'M4 7h16M4 12h16M4 17h16'} stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
              </svg>
            </button>
          </div>
        </div>
        {menu && (
          <nav id="mobile-nav" className="md:hidden border-t border-rule px-4 py-2 grid" aria-label="Main">
            {[...NAV, { to: '/plans', label: 'Plans' }, { to: '/proof', label: 'Proof' }].map((n) => (
              <NavLink key={n.to} to={n.to} className={({ isActive }) => `py-2.5 text-base ${isActive ? 'font-semibold' : ''}`}>
                {n.label}
              </NavLink>
            ))}
            <div className="sm:hidden flex items-center justify-between border-t border-rule mt-1 pt-2">
              <span className="text-base">Theme</span>
              <ThemeToggle />
            </div>
          </nav>
        )}
      </header>

      {!deployment && (
        <div className="border-b border-rule bg-sheet-2">
          <p className="mx-auto max-w-[1240px] px-4 sm:px-6 py-2.5 text-sm">
            Xnor's own contract is not on {NETWORK_NAME} yet, so specs, claims and bounties are empty here. Everything that reads TapeOut works now: the Lab, every
            circuit's page, the census and the TAP-02 checks.
            {VIDEO_URL && (
              <>
                {' '}
                <a className="link" href={VIDEO_URL} target="_blank" rel="noreferrer">
                  The demo video
                </a>{' '}
                shows the market on a copy of mainnet.
              </>
            )}
          </p>
        </div>
      )}

      <main id="main" className="flex-1">
        {children}
      </main>

      <footer className="border-t border-rule mt-20">
        <div className="mx-auto max-w-[1240px] px-4 sm:px-6 py-10 grid gap-8 sm:grid-cols-[1.4fr_1fr_1fr]">
          <div className="max-w-sm">
            <Logo />
            <p className="caption mt-3 text-[0.875rem]">
              Xnor holds TapeOut circuits to their answer sheets on X Layer. Built for X Layer TapeOut Accelerate, December 2026. Open source under the MIT licence.
            </p>
          </div>
          <nav className="grid gap-1.5 text-sm content-start" aria-label="Product">
            <Link className="hover:underline" to="/lab">
              Lab
            </Link>
            <Link className="hover:underline" to="/specs">
              Specs and bounties
            </Link>
            <Link className="hover:underline" to="/circuits">
              Every circuit on X Layer
            </Link>
            <Link className="hover:underline" to="/tap02">
              TAP-02 conformance
            </Link>
          </nav>
          <nav className="grid gap-1.5 text-sm content-start" aria-label="About">
            <Link className="hover:underline" to="/learn">
              Learn, from zero
            </Link>
            <Link className="hover:underline" to="/plans">
              Plans and roadmap
            </Link>
            <Link className="hover:underline" to="/proof">
              Proof and addresses
            </Link>
            {REPO_URL && (
              <a className="hover:underline" href={REPO_URL} target="_blank" rel="noreferrer">
                Source code
              </a>
            )}
            {ONCHAIN_COPY && APP_URL && (
              <a className="hover:underline" href={APP_URL}>
                Web copy (with the gas helper)
              </a>
            )}
          </nav>
        </div>
      </footer>

      <ProofDrawer open={proof} onClose={() => setProof(false)} />
      <WalletPicker />
    </div>
  );
}

/** Page frame: consistent width and top spacing. */
export function Page({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  return <div className={`mx-auto ${wide ? 'max-w-[1240px]' : 'max-w-[1080px]'} px-4 sm:px-6 pt-10 sm:pt-14`}>{children}</div>;
}
