import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Page } from '../components/Layout.tsx';
import { Empty, ErrorNote, Field, Loading, Skeleton, Stat, Verdict } from '../components/ui.tsx';
import { deployment, NETWORK_NAME } from '../lib/chain/config.ts';
import type { SpecSummary } from '../lib/chain/reads.ts';
import { num, okb, PRICE_DAY, relTime, usd } from '../lib/format.ts';
import { useAsync, useChainNow } from '../lib/hooks.ts';
import { marketScan } from '../lib/market.ts';

const CATCH_WINDOW = 86_400;

type Filter = 'all' | 'bounty' | 'wrong' | 'unclaimed';
type Sort = 'new' | 'reward' | 'small';

const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'bounty', label: 'Open bounties' },
  { key: 'wrong', label: 'Wrong claims to catch' },
  { key: 'unclaimed', label: 'No claim yet' },
];
const SORTS: { key: Sort; label: string }[] = [
  { key: 'new', label: 'Newest' },
  { key: 'reward', label: 'Biggest bounty' },
  { key: 'small', label: 'Smallest circuit' },
];

/** Where the spec's soonest open bounty stands, in words. */
function bountyWhen(s: SpecSummary, now: number): string {
  const open = s.bountyList.filter((b) => !b.settled).sort((a, b) => a.deadline - b.deadline);
  if (!open.length) return s.bounties ? 'all paid out' : 'add one';
  const b = open[0];
  if (now < b.deadline) return `claims close ${relTime(b.deadline, now)}`;
  if (now < b.deadline + CATCH_WINDOW) return `catch window ends ${relTime(b.deadline + CATCH_WINDOW, now)}`;
  return 'ready to pay out';
}

export default function Specs() {
  const m = useAsync(() => marketScan(120), [], { enabled: !!deployment, refreshMs: 30_000 });
  const now = useChainNow(15);
  const [filter, setFilter] = useState<Filter>('all');
  const [sort, setSort] = useState<Sort>('new');
  const [q, setQ] = useState('');

  const wrongBySpec = useMemo(() => {
    const map = new Map<string, number>();
    for (const w of m.data?.wrong ?? []) map.set(w.spec.id.toString(), (map.get(w.spec.id.toString()) ?? 0) + 1);
    return map;
  }, [m.data]);

  const shown = useMemo(() => {
    const specs = m.data?.specs ?? [];
    const query = q.trim().toLowerCase().replace(/^#/, '');
    let list = specs.filter((s) => {
      if (query && !(s.name.toLowerCase().includes(query) || s.id.toString() === query)) return false;
      if (filter === 'bounty') return s.openReward > 0n;
      if (filter === 'wrong') return wrongBySpec.has(s.id.toString());
      if (filter === 'unclaimed') return s.standing === 0;
      return true;
    });
    list = [...list].sort((a, b) => {
      if (sort === 'reward') return a.openReward === b.openReward ? Number(b.id - a.id) : a.openReward < b.openReward ? 1 : -1;
      if (sort === 'small') return (a.best?.gates ?? Infinity) - (b.best?.gates ?? Infinity) || Number(b.id - a.id);
      return Number(b.id - a.id);
    });
    return list;
  }, [m.data, q, filter, sort, wrongBySpec]);

  if (!deployment)
    return (
      <Page>
        <h1 className="display">Specs and bounties</h1>
        <div className="mt-8">
          <Empty title={`Xnor's contract is not on ${NETWORK_NAME} yet`}>
            The Lab still works: write logic, compile it and check every row in your browser.{' '}
            <Link className="link" to="/lab">
              Open the Lab
            </Link>
            .
          </Empty>
        </div>
      </Page>
    );

  const specs = m.data?.specs;
  const totals = specs && {
    standing: specs.reduce((t, s) => t + s.standing, 0),
    open: specs.reduce((t, s) => t + s.openReward, 0n),
    caught: specs.reduce((t, s) => t + s.broken, 0),
  };
  const dash = <Skeleton className="h-8 w-16" />;

  return (
    <Page wide>
      <div className="grid lg:grid-cols-[1fr_auto] gap-6 items-end">
        <div>
          <h1 className="display">Specs and bounties</h1>
          <p className="lede mt-3">
            A spec is an answer sheet stored on X Layer: the right answer for every input. Builders claim circuits against it with a deposit, anyone can catch a wrong
            one, and bounties pay the smallest circuit still standing.
          </p>
        </div>
        <Link to="/lab" className="btn btn-primary h-11 px-5 justify-self-start">
          Post a spec from the Lab
        </Link>
      </div>

      <div className="mt-10 grid grid-cols-2 lg:grid-cols-4 gap-x-6 gap-y-8">
        <Stat value={specs ? num(specs.length) : dash} label="specs on X Layer" />
        <Stat value={totals ? num(totals.standing) : dash} label="claims standing" />
        <Stat value={totals ? okb(totals.open) : dash} label={totals ? `OKB in open bounties, about ${usd(totals.open)} at ${PRICE_DAY} prices` : 'OKB in open bounties'} />
        <Stat value={m.data ? num(m.data.wrong.length) : dash} label="wrong claims waiting to be caught" />
      </div>

      {m.data && m.data.wrong.length > 0 && (
        <div className="mt-10 grid gap-3">
          {m.data.wrong.map((w) => (
            <Link
              key={w.claim.id.toString()}
              to={`/spec/${w.spec.id}?catch=${w.claim.id}`}
              className="sheet p-4 sm:px-5 flex flex-wrap items-center gap-x-4 gap-y-2 hover:border-ink transition-colors"
            >
              <Verdict equal={false}>Wrong at row {w.row}</Verdict>
              <span className="flex-1 min-w-[16rem]">
                Claim #{w.claim.id.toString()} on “{w.spec.name}”: {w.wrongRows} wrong row{w.wrongRows === 1 ? '' : 's'}, found in your browser. Its{' '}
                {okb(w.claim.deposit)} OKB deposit goes to whoever runs one on X Layer.
              </span>
              <span className="btn btn-primary btn-sm">Catch it</span>
            </Link>
          ))}
        </div>
      )}

      <div className="mt-12 flex flex-wrap items-end gap-x-6 gap-y-4">
        <Field label="Find a spec">
          <input className="field w-64" placeholder="name or number" value={q} onChange={(e) => setQ(e.target.value)} />
        </Field>
        <div className="flex flex-wrap gap-1" role="group" aria-label="Show">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              className={`btn btn-sm ${filter === f.key ? 'btn-quiet font-semibold' : 'btn-ghost text-slate'}`}
              aria-pressed={filter === f.key}
              onClick={() => setFilter(f.key)}
            >
              {f.label}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-2 text-sm ml-auto">
          <span className="text-slate">Order</span>
          <select className="field h-9 min-h-0 w-auto py-0" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
            {SORTS.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="mt-5">
        {m.error != null && !m.data ? (
          <ErrorNote error={m.error} retry={m.reload} />
        ) : !m.data ? (
          <Loading what="the specs" />
        ) : m.data.specs.length === 0 ? (
          <Empty title="No specs yet">
            Write the first one in the{' '}
            <Link className="link" to="/lab">
              Lab
            </Link>
            : describe the logic, and Xnor stores its answer sheet on X Layer.
          </Empty>
        ) : shown.length === 0 ? (
          <Empty title="No spec matches">Try another name, or show all specs.</Empty>
        ) : (
          <div className="sheet divide-y divide-[var(--rule)]">
            <div className="hidden md:grid grid-cols-[minmax(0,1fr)_9rem_9rem_11rem] gap-4 px-5 py-2.5 caption">
              <span>Spec</span>
              <span>Claims</span>
              <span>Smallest standing</span>
              <span className="text-right">Bounty</span>
            </div>
            {shown.map((s) => {
              const wrong = wrongBySpec.get(s.id.toString()) ?? 0;
              return (
                <Link
                  key={s.id.toString()}
                  to={`/spec/${s.id}`}
                  className="grid grid-cols-[minmax(0,1fr)_auto] md:grid-cols-[minmax(0,1fr)_9rem_9rem_11rem] items-center gap-x-4 gap-y-1 px-4 sm:px-5 py-4 hover:bg-sheet-2 transition-colors"
                >
                  <span className="min-w-0">
                    <span className="font-semibold flex flex-wrap items-center gap-2">
                      {s.name}
                      {wrong > 0 && (
                        <Verdict equal={false} size="sm">
                          {wrong} wrong
                        </Verdict>
                      )}
                    </span>
                    <span className="caption block mt-0.5">
                      Spec #{s.id.toString()}: {s.nIn} in, {s.nOut} out, {num(2 ** s.nIn)} rows, posted {relTime(s.createdAt, now)}
                    </span>
                  </span>
                  <span className="text-sm nums hidden md:block">
                    {s.standing} standing
                    <span className="caption block">{s.broken ? `${s.broken} caught` : 'none caught'}</span>
                  </span>
                  <span className="text-sm nums hidden md:block">
                    {s.best ? `${s.best.gates} gates` : 'no claim yet'}
                    <span className="caption block">{s.best ? `claim #${s.best.id}` : 'be the first'}</span>
                  </span>
                  <span className="text-sm nums text-right">
                    {s.openReward > 0n ? `${okb(s.openReward)} OKB` : 'no open bounty'}
                    <span className="caption block">{bountyWhen(s, now)}</span>
                  </span>
                </Link>
              );
            })}
          </div>
        )}
      </div>
    </Page>
  );
}
