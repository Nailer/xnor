import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { getAddress, isAddress, type Address } from 'viem';
import { Page } from '../components/Layout.tsx';
import { Addr, Empty, ErrorNote, Field, Loading, SectionHead, Skeleton, Stat } from '../components/ui.tsx';
import { cpuName, refreshCensus, useCensus } from '../lib/chain/census.ts';
import { chipSummaries, idsDown, isProcessor, newestId } from '../lib/chain/circuits.ts';
import { TAPEOUT } from '../lib/chain/config.ts';
import { num, relTime, shortAddr } from '../lib/format.ts';
import { useAsync, useNow } from '../lib/hooks.ts';

const PAGE = 20;
const CPU_PAGE = 25;

function CircuitList({ cpu, label }: { cpu: Address; label: string }) {
  const [shown, setShown] = useState(PAGE);
  const top = useAsync(() => newestId(cpu), [cpu]);
  const list = useAsync(async () => (top.data ? chipSummaries(cpu, idsDown(top.data, shown)) : []), [cpu, top.data?.toString(), shown], { enabled: top.data !== undefined });
  const navigate = useNavigate();
  const [go, setGo] = useState('');
  const goId = /^\d{1,20}$/.test(go.trim()) ? go.trim() : null;

  if (top.error) return <ErrorNote error={top.error} retry={top.reload} />;
  return (
    <div className="grid gap-5">
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (goId) navigate(`/chip/${cpu}/${goId}`);
        }}
      >
        <Field label={`Open a circuit on ${label}`}>
          <input className="field nums w-44" inputMode="numeric" placeholder={top.data ? `1 to ${top.data}` : 'number'} value={go} onChange={(e) => setGo(e.target.value)} />
        </Field>
        <button type="submit" className="btn btn-quiet" disabled={!goId}>
          Open
        </button>
      </form>

      {top.data === 0n ? (
        <Empty title="No circuits yet">Nobody has taped out a circuit on this processor.</Empty>
      ) : !list.data ? (
        <Loading what="circuits" />
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full text-sm nums">
              <caption className="sr-only">Newest circuits on {label}</caption>
              <thead>
                <tr className="text-left text-slate border-b border-rule">
                  <th className="py-2 pr-4 font-medium">Circuit</th>
                  <th className="py-2 pr-4 font-medium">Pins</th>
                  <th className="py-2 pr-4 font-medium">Gates</th>
                  <th className="py-2 pr-4 font-medium">Memory</th>
                  <th className="py-2 font-medium">Owner</th>
                </tr>
              </thead>
              <tbody>
                {list.data.map((c) => (
                  <tr key={c.id.toString()} className="border-b border-rule hover:bg-sheet-2">
                    <td className="py-2 pr-4">
                      <Link className="link font-semibold" to={`/chip/${cpu}/${c.id}`}>
                        #{c.id.toString()}
                      </Link>
                      {cpu.toLowerCase() === TAPEOUT.cpu0.toLowerCase() && c.id === TAPEOUT.nandCell && <span className="caption ml-2">the NAND cell</span>}
                    </td>
                    <td className="py-2 pr-4">
                      {num(c.nIn)} in, {num(c.nOut)} out
                    </td>
                    <td className="py-2 pr-4">{num(c.gates)}</td>
                    <td className="py-2 pr-4">{c.nState ? `${num(c.nState)} bit${c.nState === 1 ? '' : 's'}` : 'none'}</td>
                    <td className="py-2">{c.owner ? <Addr address={c.owner} /> : <span className="text-slate">none</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {top.data !== undefined && BigInt(shown) < top.data && (
            <button type="button" className="btn btn-quiet btn-sm justify-self-start" onClick={() => setShown(shown + PAGE)} disabled={list.loading}>
              {list.loading ? 'Reading…' : `Show ${PAGE} older circuits`}
            </button>
          )}
        </>
      )}
    </div>
  );
}

export default function Circuits() {
  const params = useParams();
  const fromRoute = params.cpu && isAddress(params.cpu, { strict: false }) ? getAddress(params.cpu) : null;
  const cpu = fromRoute ?? TAPEOUT.cpu0;
  const census = useCensus();
  const now = useNow(15_000);
  const zero = useAsync(() => newestId(TAPEOUT.cpu0), []);
  const listed = useAsync(async () => (fromRoute ? isProcessor(fromRoute) : true), [fromRoute]);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<'busy' | 'index'>('busy');
  const [cpuShown, setCpuShown] = useState(CPU_PAGE);

  const rows = census && census.rows.length ? census.rows : null;
  const label = cpuName(cpu, rows);
  const counting = Boolean(census?.running);
  const totals = useMemo(() => {
    if (!rows || rows.every((r) => r.circuits === null)) return null;
    const circuits = rows.reduce((t, r) => t + (r.circuits ?? 0), 0);
    const used = rows.filter((r) => (r.circuits ?? 0) > 0).length;
    const unknown = rows.filter((r) => r.circuits === null).length;
    return { circuits, used, unknown };
  }, [rows]);
  const filtered = useMemo(() => {
    if (!rows) return [];
    const q = query.trim().toLowerCase();
    const hit = q ? rows.filter((r) => String(r.index) === q || r.cpu.toLowerCase().includes(q)) : rows;
    return [...hit].sort((a, b) => (sort === 'busy' ? (b.circuits ?? -1) - (a.circuits ?? -1) || a.index - b.index : a.index - b.index));
  }, [rows, query, sort]);

  return (
    <Page wide>
      <h1 className="display">Every circuit on X Layer</h1>
      <p className="lede mt-3">
        TapeOut’s factory lists every processor on X Layer, and each processor holds the circuits taped out on it. This page reads them straight from the chain,
        so it is as current as the latest block.
      </p>

      <div className="mt-10 grid grid-cols-2 lg:grid-cols-4 gap-x-6 gap-y-8">
        <Stat value={rows ? num(rows.length) : <Skeleton className="h-8 w-16" />} label="processors listed by the factory" />
        <Stat value={totals ? num(totals.used) : <Skeleton className="h-8 w-16" />} label="processors with circuits" />
        <Stat value={totals ? num(totals.circuits) : <Skeleton className="h-8 w-16" />} label="circuits taped out in all" />
        <Stat value={zero.data !== undefined ? num(zero.data) : <Skeleton className="h-8 w-16" />} label="circuits on processor 0" />
      </div>
      <p className="caption mt-4 min-h-[1.25rem]" aria-live="polite">
        {counting ? (
          <>
            Counting circuits on X Layer: {num(census!.counted)} of {num(census!.rows.length || 0)} processors so far.
            {census!.at ? ` The numbers on screen are from ${relTime(Math.min(census!.at / 1000, now), now)} until each new count lands.` : ' The first count takes 10 to 20 seconds: X Layer’s public node answers one processor after another. After that, this browser remembers.'}
          </>
        ) : census?.error ? (
          <>
            {census.error}{' '}
            <button type="button" className="link" onClick={() => void refreshCensus()}>
              Count again
            </button>
          </>
        ) : census?.at ? (
          <>
            Counted {relTime(Math.min(census.at / 1000, now), now)}
            {totals && totals.unknown > 0 ? `; ${num(totals.unknown)} processor${totals.unknown === 1 ? '' : 's'} did not answer, so the totals leave them out` : ''}.{' '}
            <button type="button" className="link" onClick={() => void refreshCensus()}>
              Count again
            </button>
          </>
        ) : null}
      </p>

      <div className="mt-14 grid lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] gap-12 items-start">
        <section aria-labelledby="cpus">
          <SectionHead id="cpus" title="Processors" aside={<Addr address={TAPEOUT.factory} />} />
          {census?.error && !rows ? (
            <ErrorNote error={new Error(census.error)} retry={() => void refreshCensus()} />
          ) : !rows ? (
            <Loading what="the processors" />
          ) : (
            <div className="grid gap-4">
              <div className="flex flex-wrap items-end gap-3">
                <Field label="Find a processor">
                  <input className="field w-56" placeholder="number or address" value={query} onChange={(e) => setQuery(e.target.value)} spellCheck={false} />
                </Field>
                <div className="flex gap-1" role="group" aria-label="Order">
                  <button type="button" className={`btn btn-sm ${sort === 'busy' ? 'btn-quiet font-semibold' : 'btn-ghost'}`} aria-pressed={sort === 'busy'} onClick={() => setSort('busy')}>
                    Most circuits
                  </button>
                  <button type="button" className={`btn btn-sm ${sort === 'index' ? 'btn-quiet font-semibold' : 'btn-ghost'}`} aria-pressed={sort === 'index'} onClick={() => setSort('index')}>
                    By number
                  </button>
                </div>
              </div>
              <div className="sheet divide-y divide-[var(--rule)]">
                {filtered.slice(0, cpuShown).map((r) => {
                  const on = r.cpu.toLowerCase() === cpu.toLowerCase();
                  return (
                    <Link
                      key={r.cpu}
                      to={`/circuits/${r.cpu}`}
                      aria-current={on ? 'page' : undefined}
                      className={`grid grid-cols-[4.5rem_1fr_auto] items-center gap-3 px-4 py-2.5 text-sm ${on ? 'bg-cobalt-soft' : 'hover:bg-sheet-2'}`}
                    >
                      <span className="nums font-semibold">#{r.index}</span>
                      <span className="mono text-[0.8rem] truncate">{shortAddr(r.cpu)}</span>
                      <span className="nums text-right">
                        {r.circuits === null ? (
                          <span className="text-slate">no answer</span>
                        ) : (
                          <>
                            {num(r.circuits)} <span className="text-slate">circuit{r.circuits === 1 ? '' : 's'}</span>
                          </>
                        )}
                      </span>
                    </Link>
                  );
                })}
                {filtered.length === 0 && <p className="p-4 text-sm text-slate">No processor matches “{query}”.</p>}
              </div>
              {filtered.length > cpuShown && (
                <button type="button" className="btn btn-quiet btn-sm justify-self-start" onClick={() => setCpuShown(cpuShown + CPU_PAGE * 2)}>
                  Show more of the {num(filtered.length)}
                </button>
              )}
            </div>
          )}
        </section>

        <section aria-labelledby="chips">
          <SectionHead id="chips" title={`Newest on ${label}`} aside={<Addr address={cpu} />} />
          {listed.data === false ? (
            <Empty title="Not a TapeOut processor">The factory does not list this address, so it holds no TapeOut circuits that Xnor accepts.</Empty>
          ) : (
            <CircuitList cpu={cpu} label={label} />
          )}
        </section>
      </div>
    </Page>
  );
}
