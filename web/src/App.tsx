import { lazy, Suspense, type ReactNode } from 'react';
import { HashRouter, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { Layout } from './components/Layout.tsx';
import { Loading } from './components/ui.tsx';
import { WalletProvider } from './lib/chain/wallet.tsx';
import { Home } from './pages/Home.tsx';

const Lab = lazy(() => import('./pages/Lab.tsx'));
const Specs = lazy(() => import('./pages/Specs.tsx'));
const SpecPage = lazy(() => import('./pages/SpecPage.tsx'));
const Chip = lazy(() => import('./pages/Chip.tsx'));
const Circuits = lazy(() => import('./pages/Circuits.tsx'));
const Conformance = lazy(() => import('./pages/Conformance.tsx'));
const Learn = lazy(() => import('./pages/Learn.tsx'));
const Plans = lazy(() => import('./pages/Plans.tsx'));
const Proof = lazy(() => import('./pages/Proof.tsx'));
const NotFound = lazy(() => import('./pages/NotFound.tsx'));
// The link-preview card (#/og), photographed into public/og.png. Dev server only.
const ShareCard = import.meta.env.DEV ? lazy(() => import('./pages/ShareCard.tsx')) : null;

/** Spec and circuit pages start fresh for each id, instead of carrying the last one's selection and data over. */
function SpecFresh() {
  const { id } = useParams();
  return <SpecPage key={id} />;
}
function ChipFresh() {
  const { cpu, id } = useParams();
  return <Chip key={`${cpu}/${id}`} />;
}

function Frame({ children }: { children: ReactNode }) {
  const loc = useLocation();
  return (
    <ErrorBoundary resetKey={loc.pathname}>
      <Suspense
        fallback={
          <div className="mx-auto max-w-[1080px] px-6 pt-14">
            <Loading what="the page" />
          </div>
        }
      >
        {children}
      </Suspense>
    </ErrorBoundary>
  );
}

// A hash router: the same files work on Vercel and on a TapeOut DeWEB gateway, which serves no rewrites.
export function App() {
  if (ShareCard && window.location.hash === '#/og')
    return (
      <Suspense fallback={null}>
        <ShareCard />
      </Suspense>
    );
  return (
    <WalletProvider>
      <HashRouter>
        <Layout>
          <Frame>
            <Routes>
              <Route path="/" element={<Home />} />
              <Route path="/lab" element={<Lab />} />
              <Route path="/specs" element={<Specs />} />
              <Route path="/spec/:id" element={<SpecFresh />} />
              <Route path="/chip/:cpu/:id" element={<ChipFresh />} />
              <Route path="/circuits" element={<Circuits />} />
              <Route path="/circuits/:cpu" element={<Circuits />} />
              <Route path="/tap02" element={<Conformance />} />
              <Route path="/learn" element={<Learn />} />
              <Route path="/plans" element={<Plans />} />
              <Route path="/proof" element={<Proof />} />
              <Route path="*" element={<NotFound />} />
            </Routes>
          </Frame>
        </Layout>
      </HashRouter>
    </WalletProvider>
  );
}
