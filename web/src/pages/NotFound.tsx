import { Link, useLocation } from 'react-router-dom';
import { Page } from '../components/Layout.tsx';

export default function NotFound() {
  const { pathname } = useLocation();
  return (
    <Page>
      <p className="display text-[4rem] leading-none text-cobalt" aria-hidden>
        ≠
      </p>
      <h1 className="display mt-4">No page here</h1>
      <p className="lede mt-3">
        Nothing answers to <span className="mono text-[0.95em]">{pathname}</span>. The link may be mistyped, or from an older version of Xnor.
      </p>
      <div className="mt-8 flex flex-wrap gap-3">
        <Link to="/" className="btn btn-primary h-11 px-5">
          Go to the start
        </Link>
        <Link to="/lab" className="btn btn-quiet h-11 px-5">
          Open the Lab
        </Link>
        <Link to="/specs" className="btn btn-quiet h-11 px-5">
          See the specs
        </Link>
      </div>
    </Page>
  );
}
