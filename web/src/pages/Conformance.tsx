import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { getAddress, isAddress, type Address } from 'viem';
import { Page } from '../components/Layout.tsx';
import { Addr, CopyButton, ErrorNote, Field, Loading, SectionHead, Verdict } from '../components/ui.tsx';
import { cpuName, useCensus } from '../lib/chain/census.ts';
import { idsDown, newestId } from '../lib/chain/circuits.ts';
import { deployment, ON_FORK, TAPEOUT } from '../lib/chain/config.ts';
import { nextIdMeaning, runVectors, sweepCircuit, type SweepRow, type VectorResult } from '../lib/conformance.ts';
import { num } from '../lib/format.ts';
import { useAsync } from '../lib/hooks.ts';
import { TAP02_VERSION } from '../lib/tap02.ts';

const GROUPS: { key: VectorResult['group']; title: string; about: string }[] = [
  { key: 'valid', title: 'Circuits the TAP accepts', about: 'Each must decode, re-encode to the same bytes, and give every listed answer, beat by beat for circuits with memory.' },
  { key: 'illFormed', title: 'Circuits the TAP rejects', about: 'Each must be refused, as a processor refuses it at tape-out.' },
  { key: 'packing', title: 'How inputs are read', about: 'Bits are packed lowest first; missing bytes read as 0 and extra bits are ignored, as the deployed contracts do.' },
];

const SWEEP_NEWEST = 10;

function Vectors() {
  const results = useMemo(() => runVectors(), []);
  const passed = results.filter((r) => r.pass).length;
  return (
    <div className="grid gap-8">
      <p>
        <Verdict equal={passed === results.length}>
          {passed} of {results.length} vectors pass, run in your browser just now
        </Verdict>
      </p>
      {GROUPS.map((g) => {
        const rows = results.filter((r) => r.group === g.key);
        return (
          <div key={g.key}>
            <h3 className="display text-[1.1rem]">{g.title}</h3>
            <p className="text-sm text-slate mt-1">{g.about}</p>
            <ul className="mt-3 sheet divide-y divide-[var(--rule)]">
              {rows.map((r) => (
                <li key={r.name} className="grid grid-cols-[2rem_minmax(0,14rem)_1fr] gap-3 items-baseline px-4 py-2.5 text-sm">
                  <span className={`display text-lg leading-none ${r.pass ? 'text-cobalt' : ''}`} aria-label={r.pass ? 'passes' : 'fails'}>
                    {r.pass ? '=' : '≠'}
                  </span>
                  <span className="mono text-[0.8rem] break-all">{r.name}</span>
                  <span className="text-slate">{r.detail}</span>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

function statusText(r: SweepRow): string {
  if (r.status === 'equal') return `${r.equal} of ${r.rows} rows equal`;
  if (r.status === 'failed') return 'the node did not answer';
  if (r.status === 'skipped') return 'rows not compared';
  return r.differ ? `${r.differ} of ${r.rows} rows differ` : 'differs';
}

function Sweep() {
  // Only what this browser already counted (on the Circuits page): a census run would compete with the sweep.
  const census = useCensus(Infinity, false);
  const [cpuText, setCpuText] = useState<string>(TAPEOUT.cpu0);
  const [cpu, setCpu] = useState<Address>(TAPEOUT.cpu0);
  const [rows, setRows] = useState<(SweepRow & { error?: string })[]>([]);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<unknown>();
  const runId = useRef(0);

  const run = async (target: Address) => {
    const mine = ++runId.current;
    setRunning(true);
    setRows([]);
    setError(undefined);
    try {
      const top = await newestId(target);
      const ids = idsDown(top, SWEEP_NEWEST);
      // Processor 0 also gets its NAND cell and Xnor's own circuits.
      if (target.toLowerCase() === TAPEOUT.cpu0.toLowerCase()) {
        for (const extra of [TAPEOUT.nandCell, ...(deployment?.seed?.circuits ?? []).map(BigInt)]) if (extra <= top && !ids.includes(extra)) ids.push(extra);
      }
      for (const id of ids) {
        if (runId.current !== mine) return;
        let r: SweepRow & { error?: string };
        try {
          r = await sweepCircuit(target, id);
        } catch (e) {
          r = { cpu: target, id, nIn: 0, nOut: 0, gatesChain: 0, gatesLocal: null, rows: 0, equal: 0, differ: 0, failed: 0, status: 'failed', note: (e as Error).message, error: (e as Error).message };
        }
        if (runId.current !== mine) return;
        setRows((list) => [...list, r]);
      }
    } catch (e) {
      if (runId.current === mine) setError(e);
    } finally {
      if (runId.current === mine) setRunning(false);
    }
  };

  useEffect(() => {
    void run(TAPEOUT.cpu0);
    return () => {
      runId.current++;
    };
  }, []);

  const compared = rows.filter((r) => r.status === 'equal' || r.status === 'differs');
  const differs = rows.filter((r) => r.status === 'differs');
  const rowsEqual = rows.reduce((t, r) => t + r.equal, 0);
  const rowsAsked = rows.reduce((t, r) => t + r.rows, 0);
  const parsed = isAddress(cpuText.trim(), { strict: false }) ? getAddress(cpuText.trim()) : null;
  const name = cpuName(cpu, census?.rows);
  const busiest = census?.rows.length ? [...census.rows].sort((a, b) => (b.circuits ?? 0) - (a.circuits ?? 0)).slice(0, 3) : [];

  return (
    <div className="grid gap-6">
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!parsed) return;
          setCpu(parsed);
          void run(parsed);
        }}
      >
        <Field label="Processor to sweep">
          <input className="field mono text-[0.8rem] w-full sm:w-[26rem] max-w-full" value={cpuText} onChange={(e) => setCpuText(e.target.value)} spellCheck={false} />
        </Field>
        <button type="submit" className="btn btn-primary" disabled={!parsed || running}>
          {running ? 'Sweeping…' : 'Sweep its newest circuits'}
        </button>
        {busiest.length > 0 && (
          <span className="caption basis-full">
            Busiest processors:{' '}
            {busiest.map((b, i) => (
              <span key={b.cpu}>
                {i > 0 && ', '}
                <button type="button" className="link" onClick={() => setCpuText(b.cpu)}>
                  #{b.index}
                </button>{' '}
                ({num(b.circuits ?? 0)} circuits)
              </span>
            ))}
            .
          </span>
        )}
      </form>

      {error != null && <ErrorNote error={error} retry={() => void run(cpu)} />}

      <div aria-live="polite">
        {rows.length === 0 && running ? (
          <Loading what={`circuits on ${name}`} />
        ) : (
          rows.length > 0 && (
            <p className="flex flex-wrap items-center gap-3">
              <Verdict equal={differs.length === 0}>
                {differs.length === 0
                  ? `${compared.length} circuit${compared.length === 1 ? '' : 's'} on ${name}: all ${num(rowsEqual)} rows asked agree`
                  : `${differs.length} circuit${differs.length === 1 ? '' : 's'} on ${name} disagree`}
              </Verdict>
              {running && <span className="caption">still sweeping…</span>}
              {!running && rowsAsked > rowsEqual + rows.reduce((t, r) => t + r.differ, 0) && (
                <span className="caption">Some rows went unanswered; they count as neither.</span>
              )}
            </p>
          )
        )}
      </div>

      {rows.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm nums">
            <caption className="sr-only">Circuits on {name}, decoded by Xnor and run by the processor</caption>
            <thead>
              <tr className="text-left text-slate border-b border-rule">
                <th className="py-2 pr-4 font-medium">Circuit</th>
                <th className="py-2 pr-4 font-medium">Pins</th>
                <th className="py-2 pr-4 font-medium">Gates, processor / Xnor</th>
                <th className="py-2 pr-4 font-medium">Rows</th>
                <th className="py-2 font-medium">Notes</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id.toString()} className={`border-b border-rule align-top ${r.status === 'differs' ? 'hatch' : ''}`}>
                  <td className="py-2 pr-4">
                    <Link className="link font-semibold" to={`/chip/${r.cpu}/${r.id}`}>
                      #{r.id.toString()}
                    </Link>
                  </td>
                  <td className="py-2 pr-4">{r.error ? '' : `${num(r.nIn)} in, ${num(r.nOut)} out`}</td>
                  <td className="py-2 pr-4">
                    {r.gatesLocal === null ? (
                      r.error ? '' : num(r.gatesChain)
                    ) : (
                      <span className="inline-flex items-center gap-2">
                        {num(r.gatesChain)} / {num(r.gatesLocal)}
                        <span className={`font-semibold ${r.gatesLocal === r.gatesChain ? 'text-cobalt' : ''}`}>{r.gatesLocal === r.gatesChain ? '=' : '≠'}</span>
                      </span>
                    )}
                  </td>
                  <td className="py-2 pr-4 whitespace-nowrap">
                    <span className={`font-semibold mr-1.5 ${r.status === 'equal' ? 'text-cobalt' : ''}`}>{r.status === 'equal' ? '=' : r.status === 'differs' ? '≠' : '·'}</span>
                    {statusText(r)}
                  </td>
                  <td className="py-2 text-slate">{r.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function NextIdCheck() {
  const m = useAsync(() => nextIdMeaning(TAPEOUT.cpu0), []);
  if (m.error) return <ErrorNote error={m.error} retry={m.reload} />;
  if (!m.data) return <Loading what="processor 0" />;
  const { value, owner, nextOwner } = m.data;
  const newest = owner !== null && nextOwner === null;
  return (
    <div className="grid gap-3 text-sm">
      <p>
        <Verdict equal={newest}>{newest ? 'nextId() is the newest circuit' : 'nextId() is the next circuit'}</Verdict>
      </p>
      <p>
        Just now, processor 0’s <span className="mono">nextId()</span> returned <b className="nums">{num(value)}</b>. Circuit #{value.toString()}{' '}
        {owner ? (
          <>
            already exists (owner <Addr address={owner} />)
          </>
        ) : (
          'does not exist yet'
        )}
        , and circuit #{(value + 1n).toString()} {nextOwner ? 'exists too' : 'does not'}.{' '}
        {newest
          ? 'So on X Layer the name means “the newest id”, not “the id the next tape-out will get”. Xnor counts circuits that way everywhere.'
          : 'This processor behaves as the name says.'}
      </p>
    </div>
  );
}

const RPC = 'https://rpc.xlayer.tech';

export default function Conformance() {
  const commands = [
    { what: 'Ask processor 0 what the NAND cell (#105) answers for inputs 1 and 1 (bits 0b11). It prints 0x00.', cmd: `cast call ${TAPEOUT.cpu0} "eval(uint256,bytes)(bytes)" 105 0x03 --rpc-url ${RPC}` },
    { what: 'Read the NAND cell’s netlist: one record, opcode 00, reading signals 2 and 3.', cmd: `cast call ${TAPEOUT.cpu0} "netlist(uint256)(bytes)" 105 --rpc-url ${RPC}` },
    { what: 'Run the same TAP-02 vectors this page runs, from the source code.', cmd: 'cd xnor/web && npm test' },
  ];
  return (
    <Page>
      <h1 className="display">TAP-02 conformance</h1>
      <p className="lede mt-3">
        Xnor decodes, draws and checks TapeOut circuits in your browser with its own TAP-02 code, a TypeScript port of the TAP’s reference. This page holds that code
        to the standard twice, live: against the TAP’s own test vectors, and against the processors on X Layer.
      </p>
      <p className="caption mt-3">
        Implements {TAP02_VERSION}.{ON_FORK ? ' Reading a local fork of X Layer.' : ''}
      </p>

      <section className="mt-12" aria-labelledby="vectors">
        <SectionHead id="vectors" title="The TAP’s test vectors" aside="the same checks npm test runs" />
        <Vectors />
      </section>

      <section className="mt-16" aria-labelledby="sweep">
        <SectionHead id="sweep" title="Against X Layer" aside="decoded here, run there" />
        <p className="text-sm text-slate mb-5 max-w-[68ch]">
          For each of a processor’s newest circuits, Xnor reads the netlist and every circuit it REFs, counts the gates, and works out eight rows itself. Then the
          processor’s own <span className="mono">eval</span> answers the same rows. Any difference would show here, hatched.
        </p>
        <Sweep />
      </section>

      <section className="mt-16" aria-labelledby="deviation">
        <SectionHead id="deviation" title="Where X Layer reads differently" />
        <NextIdCheck />
      </section>

      <section className="mt-16" aria-labelledby="yourself">
        <SectionHead id="yourself" title="Check it yourself" />
        <ul className="grid gap-4">
          {commands.map((c) => (
            <li key={c.cmd} className="grid gap-1.5">
              <span className="text-sm">{c.what}</span>
              <div className="well px-3 py-2 flex items-center gap-2">
                <code className="mono text-[0.78rem] break-all flex-1">{c.cmd}</code>
                <CopyButton text={c.cmd} />
              </div>
            </li>
          ))}
        </ul>
      </section>
    </Page>
  );
}
