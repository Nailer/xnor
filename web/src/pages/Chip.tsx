import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { getAddress, isAddress, type Address } from 'viem';
import { ChainCheck } from '../components/ChainCheck.tsx';
import { Page } from '../components/Layout.tsx';
import { Schematic } from '../components/Schematic.tsx';
import { Addr, Bit, CopyButton, Empty, ErrorNote, Loading, SectionHead, Verdict } from '../components/ui.tsx';
import { rowOutputs } from '../lib/audit.ts';
import { cpuName, cpuNumber, useCensus, type ProcessorRow } from '../lib/chain/census.ts';
import { evalRow, getChip, isNandCell, isProcessor, loadChip } from '../lib/chain/circuits.ts';
import { deployment, TAPEOUT } from '../lib/chain/config.ts';
import { tapeLabel, tapeName } from '../lib/chain/names.ts';
import { claimIdOf, getClaim, getSpec, specIdOfTable } from '../lib/chain/reads.ts';
import { fromCircuit, MAX_DRAWN } from '../lib/drawing.ts';
import { num, shortAddr } from '../lib/format.ts';
import { useAsync } from '../lib/hooks.ts';
import { depth, LATCH, NAND, REF, refKey, rowBits, signals, toHex, truthTable, type Circuit } from '../lib/tap02.ts';

const TABLE_PAGE = 32;
const ELEMENTS_SHOWN = 40;

function TruthTable({ c, table, selected, onSelect }: { c: Circuit; table: Uint8Array; selected: number; onSelect: (r: number) => void }) {
  const rows = 2 ** c.nIn;
  const [page, setPage] = useState(0);
  useEffect(() => setPage(Math.floor(selected / TABLE_PAGE)), [selected]);
  const shown = Array.from({ length: Math.min(TABLE_PAGE, rows - page * TABLE_PAGE) }, (_, i) => page * TABLE_PAGE + i);
  const pages = Math.ceil(rows / TABLE_PAGE);
  const wide = c.nIn + c.nOut > 14;
  return (
    <div>
      <div className="overflow-x-auto">
        <table className="text-sm nums">
          <caption className="sr-only">
            Rows {shown[0]} to {shown[shown.length - 1]} of the circuit's answers, computed in your browser
          </caption>
          <thead>
            <tr className="text-left text-slate border-b border-rule">
              <th className="py-1.5 pr-4 font-medium">Row</th>
              <th className="py-1.5 pr-4 font-medium">{wide ? 'Inputs, in0 first' : Array.from({ length: c.nIn }, (_, i) => `in${i}`).join(' ')}</th>
              <th className="py-1.5 font-medium">{wide ? 'Outputs, out0 first' : Array.from({ length: c.nOut }, (_, i) => `out${i}`).join(' ')}</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r} className={`border-b border-rule cursor-pointer ${r === selected ? 'bg-cobalt-soft' : 'hover:bg-sheet-2'}`} onClick={() => onSelect(r)}>
                <td className="py-1 pr-4">{r}</td>
                <td className="py-1 pr-4">
                  <span className="inline-flex gap-0.5">
                    {rowBits(r, c.nIn).map((b, i) => (
                      <Bit key={i} v={b} />
                    ))}
                  </span>
                </td>
                <td className="py-1">
                  <span className="inline-flex gap-0.5">
                    {rowOutputs(table, r, c.nOut).map((b, i) => (
                      <Bit key={i} v={b} />
                    ))}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {pages > 1 && (
        <div className="mt-2 flex items-center justify-between gap-2 text-sm">
          <button type="button" className="btn btn-quiet btn-sm" disabled={page === 0} onClick={() => setPage(page - 1)}>
            Earlier rows
          </button>
          <span className="caption nums">
            rows {page * TABLE_PAGE} to {Math.min(rows, (page + 1) * TABLE_PAGE) - 1} of {num(rows)}
          </span>
          <button type="button" className="btn btn-quiet btn-sm" disabled={page >= pages - 1} onClick={() => setPage(page + 1)}>
            Later rows
          </button>
        </div>
      )}
    </div>
  );
}

/** What Xnor knows about this circuit: the spec whose answers it gives exactly, and any claim on it. */
function OnXnor({ cpu, id, c, table, owner }: { cpu: Address; id: bigint; c: Circuit; table: Uint8Array; owner: Address | null }) {
  const info = useAsync(async () => {
    const sid = await specIdOfTable(c.nIn, c.nOut, table);
    if (!sid) return null;
    const [spec, cid] = await Promise.all([getSpec(sid), claimIdOf(sid, cpu, id)]);
    return { spec, claim: cid ? await getClaim(cid) : null };
  }, [cpu, id.toString(), toHex(table)]);
  if (info.loading && !info.data) return <Loading what="Xnor's specs" />;
  if (info.error) return <ErrorNote error={info.error} retry={info.reload} />;
  const d = info.data;
  if (!d)
    return (
      <p className="text-sm text-slate">
        No spec on Xnor has exactly these answers.{' '}
        <Link className="link" to="/lab">
          Write the logic in the Lab
        </Link>{' '}
        and post it as a spec to put circuits like this one to work.
      </p>
    );
  const { spec, claim } = d;
  return (
    <div className="grid gap-2 text-sm">
      <p>
        <Verdict equal size="sm">
          Matches
        </Verdict>{' '}
        Its answers are exactly{' '}
        <Link className="link" to={`/spec/${spec.id}`}>
          spec #{spec.id.toString()}, “{spec.name}”
        </Link>
        .
      </p>
      {claim ? (
        <p>
          {claim.status === 'standing' ? (
            <>
              Claimed as{' '}
              <Link className="link" to={`/spec/${spec.id}?catch=${claim.id}`}>
                claim #{claim.id.toString()}
              </Link>
              , still standing, with {claim.checks} row{claim.checks === 1 ? '' : 's'} checked on chain.
            </>
          ) : claim.status === 'broken' ? (
            <>
              Claim #{claim.id.toString()} on it was caught at row {claim.brokenRow}.
            </>
          ) : (
            <>Claim #{claim.id.toString()} on it was withdrawn by its builder.</>
          )}
        </p>
      ) : (
        <p className="text-slate">
          Nobody has claimed it for that spec yet.{owner ? ` Only its owner, ${shortAddr(owner)}, can.` : ''}{' '}
          <Link className="link" to={`/spec/${spec.id}`}>
            Open the spec
          </Link>
        </p>
      )}
    </div>
  );
}

function Netlist({ c, netlist, cpus }: { c: Circuit; netlist: Uint8Array; cpus?: ProcessorRow[] | null }) {
  const [all, setAll] = useState(false);
  const [hexAll, setHexAll] = useState(false);
  const els = all ? c.elements : c.elements.slice(0, ELEMENTS_SHOWN);
  const hex = `0x${toHex(netlist)}`;
  const long = hex.length > 2400;
  return (
    <div className="grid gap-4">
      <p className="text-sm text-slate">
        Signals 0 and 1 are the constants 0 and 1, inputs are 2 to {c.nIn + 1}, and each element’s outputs come next, in order. The circuit’s outputs are its last{' '}
        {c.nOut === 1 ? 'signal' : `${c.nOut} signals`}.
      </p>
      <div className="overflow-x-auto">
        <table className="text-sm nums">
          <thead>
            <tr className="text-left text-slate border-b border-rule">
              <th className="py-1.5 pr-4 font-medium">Element</th>
              <th className="py-1.5 pr-4 font-medium">Kind</th>
              <th className="py-1.5 pr-4 font-medium">Reads</th>
              <th className="py-1.5 pr-4 font-medium">Gives</th>
              <th className="py-1.5 font-medium">Runs</th>
            </tr>
          </thead>
          <tbody>
            {els.map((e, i) => (
              <tr key={i} className="border-b border-rule">
                <td className="py-1 pr-4">{i}</td>
                <td className="py-1 pr-4">{e.op === NAND ? 'NAND' : e.op === LATCH ? 'LATCH' : 'REF'}</td>
                <td className="py-1 pr-4 mono text-[0.8rem]">{e.ins.length > 8 ? `${e.ins.slice(0, 8).join(' ')} …` : e.ins.join(' ')}</td>
                <td className="py-1 pr-4 mono text-[0.8rem]">{e.nOut === 1 ? e.firstOut : `${e.firstOut} to ${e.firstOut + e.nOut - 1}`}</td>
                <td className="py-1">
                  {e.op === REF ? (
                    <Link className="link" to={`/chip/${getAddress(e.cpu!)}/${e.cid}`}>
                      #{e.cid!.toString()} on {cpuName(getAddress(e.cpu!), cpus)}
                    </Link>
                  ) : e.op === NAND ? (
                    'one NAND gate'
                  ) : (
                    'one memory bit'
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {c.elements.length > ELEMENTS_SHOWN && (
        <button type="button" className="btn btn-quiet btn-sm justify-self-start" onClick={() => setAll(!all)}>
          {all ? `Show the first ${ELEMENTS_SHOWN}` : `Show all ${num(c.elements.length)} elements`}
        </button>
      )}
      <div className="well p-3">
        <div className="flex items-center justify-between gap-2">
          <span className="caption">{num(netlist.length)} bytes, as stored on X Layer</span>
          <CopyButton text={hex} label="Copy netlist" />
        </div>
        <p className="mono text-[0.78rem] break-all mt-2 leading-relaxed">{long && !hexAll ? `${hex.slice(0, 2400)}…` : hex}</p>
        {long && (
          <button type="button" className="btn btn-ghost btn-sm mt-1" onClick={() => setHexAll(!hexAll)}>
            {hexAll ? 'Show less' : 'Show all of it'}
          </button>
        )}
      </div>
    </div>
  );
}

export default function Chip() {
  const params = useParams();
  const cpu = params.cpu && isAddress(params.cpu, { strict: false }) ? getAddress(params.cpu) : null;
  const id = params.id && /^\d{1,20}$/.test(params.id) ? BigInt(params.id) : null;
  const ok = Boolean(cpu && id !== null);

  const registered = useAsync(async () => (cpu ? isProcessor(cpu) : false), [cpu], { enabled: ok });
  const chip = useAsync(async () => getChip(cpu!, id!), [cpu, id?.toString()], { enabled: ok });
  const circuit = useAsync(async () => loadChip(cpu!, id!), [cpu, id?.toString()], { enabled: ok && Boolean(chip.data) });
  // Processor numbers come from the factory's whole list: read it only when a processor other than 0 is named.
  const isCpu0 = (a?: string) => a?.toLowerCase() === TAPEOUT.cpu0.toLowerCase();
  const needCensus = Boolean(cpu && !isCpu0(cpu)) || Boolean(circuit.data?.elements.some((e) => e.op === REF && !isCpu0(e.cpu)));
  const cpus = useCensus(10 * 60_000, needCensus);
  const [row, setRow] = useState(0);
  const [asked, setAsked] = useState<{ row: number; out: number[] | null } | null>(null);

  const c = circuit.data;
  const combinational = Boolean(c && c.nState === 0);
  const table = useMemo(() => (c && c.nState === 0 && c.nIn <= 16 ? truthTable(c) : null), [c]);
  const net = useMemo(() => (c && c.elements.length <= MAX_DRAWN ? fromCircuit(c, isNandCell) : null), [c]);
  const values = useMemo(() => (c && combinational && c.nIn <= 48 ? signals(c, rowBits(row, c.nIn)) : undefined), [c, combinational, row]);
  const outs = values ? values.slice(values.length - c!.nOut) : null;

  useEffect(() => setRow(0), [cpu, id]);
  // Ask the processor for the row on screen, a moment after it changes.
  useEffect(() => {
    if (!c || !combinational || !cpu || id === null || c.nIn > 48) return;
    let alive = true;
    const t = setTimeout(() => {
      evalRow(cpu, id, c.nIn, row).then(
        (b) => alive && setAsked({ row, out: Array.from({ length: c.nOut }, (_, o) => (b[o >> 3] >> (o & 7)) & 1) }),
        () => alive && setAsked({ row, out: null }),
      );
    }, 250);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [c, combinational, cpu, id, row]);

  if (!ok)
    return (
      <Page>
        <Empty title="That is not a circuit address">
          A circuit page looks like <span className="mono">/chip/0x839b…574e/105</span>: a processor’s address, then a circuit number.{' '}
          <Link className="link" to="/circuits">
            Browse every circuit
          </Link>
          .
        </Empty>
      </Page>
    );

  const name = cpuName(cpu!, cpus?.rows);
  const number = cpuNumber(cpu!, cpus?.rows);
  const fresh = asked && asked.row === row ? asked : null;
  const agrees = fresh?.out && outs ? fresh.out.every((v, i) => v === outs[i]) : null;
  const counts = c ? { nand: c.elements.filter((e) => e.op === NAND).length, ref: c.elements.filter((e) => e.op === REF).length, latch: c.elements.filter((e) => e.op === LATCH).length } : null;
  const targets = c ? new Set(c.elements.filter((e) => e.op === REF).map((e) => refKey(e.cpu!, e.cid!))).size : 0;
  const bits = c ? rowBits(row, Math.min(c.nIn, 48)) : [];

  return (
    <Page wide>
      <nav className="caption" aria-label="Breadcrumb">
        <Link className="link" to="/circuits">
          Circuits
        </Link>{' '}
        /{' '}
        <Link className="link" to={`/circuits/${cpu}`}>
          {name}
        </Link>{' '}
        / #{id!.toString()}
      </nav>
      <h1 className="display mt-3">Circuit #{id!.toString()}</h1>
      {number !== null && (
        <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate">
          <span>
            TapeOut name <span className="mono text-ink">{tapeLabel(id!, number)}</span>, on chain <span className="mono text-ink">{tapeName(id!, number)}</span>: circuit{' '}
            {id!.toString()} on X Layer (area code {TAPEOUT.area}), {name}.
          </span>
          <CopyButton text={tapeName(id!, number)} label="Copy name" />
        </p>
      )}
      <p className="lede mt-3">
        On TapeOut {name}, <Addr address={cpu!} />
        {chip.data && (
          <>
            . {chip.data.nIn} input{chip.data.nIn === 1 ? '' : 's'}, {chip.data.nOut} output{chip.data.nOut === 1 ? '' : 's'}, {num(chip.data.gates)} gate
            {chip.data.gates === 1 ? '' : 's'}
            {chip.data.owner && (
              <>
                , owned by <Addr address={chip.data.owner} />
              </>
            )}
          </>
        )}
        .
      </p>
      {registered.data === false && (
        <p className="mt-4 well p-3 text-sm">
          The TapeOut factory does not list this address as a processor. Xnor will not accept claims on circuits here.
        </p>
      )}

      {chip.error != null && (
        <div className="mt-8">
          <ErrorNote error={chip.error} retry={chip.reload} />
        </div>
      )}
      {!chip.error && !c && !circuit.error && (
        <div className="mt-8">
          <Loading what="the circuit" />
        </div>
      )}
      {circuit.error != null && (
        <div className="mt-8">
          <ErrorNote error={circuit.error} retry={circuit.reload} />
        </div>
      )}

      {c && chip.data && (
        <>
          <div className="mt-10 grid lg:grid-cols-[minmax(0,1.25fr)_minmax(0,0.75fr)] gap-10 items-start">
            <figure className="m-0">
              <div className="sheet p-3 sm:p-5">
                {net ? (
                  <Schematic
                    net={net}
                    values={values}
                    wave
                    onToggle={combinational && c.nIn <= 48 ? (i) => setRow((r) => (Math.floor(r / 2 ** i) % 2 ? r - 2 ** i : r + 2 ** i)) : undefined}
                    label={`Schematic of circuit ${id}: ${c.elements.length} elements.`}
                  />
                ) : (
                  <p className="p-6 text-sm text-slate">
                    {num(c.elements.length)} elements are too many to draw clearly here. The netlist below lists every one.
                  </p>
                )}
                {combinational && outs && (
                  <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-rule pt-3 text-sm" aria-live="polite">
                    <span className="nums">
                      Row {num(row)}: in {bits.join('')}
                    </span>
                    <span className="text-slate">out {outs.join('')}</span>
                    <span className="ml-auto">
                      {agrees === null ? (
                        <span className="caption">{fresh ? 'X Layer did not answer' : 'Asking X Layer…'}</span>
                      ) : (
                        <Verdict equal={agrees} size="sm">
                          {`${name[0].toUpperCase()}${name.slice(1)} says ${fresh!.out!.join('')}`}
                        </Verdict>
                      )}
                    </span>
                  </div>
                )}
              </div>
              <figcaption className="caption mt-2.5">
                {combinational
                  ? 'Decoded from X Layer and run in your browser. Click an input to flip it; the processor answers the same row. Yellow wires carry a 1.'
                  : 'Decoded from X Layer. This circuit has memory (latches), so it is drawn without values.'}
              </figcaption>
            </figure>

            <div className="grid gap-8">
              <section aria-labelledby="facts">
                <SectionHead id="facts" title="Datasheet" level={3} />
                <dl className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-2 text-sm">
                  <dt className="text-slate">Pins</dt>
                  <dd className="nums">
                    {c.nIn} in, {c.nOut} out
                  </dd>
                  <dt className="text-slate">Memory</dt>
                  <dd className="nums">{c.nState ? `${num(c.nState)} latch bit${c.nState === 1 ? '' : 's'}` : 'none: the same inputs always give the same answer'}</dd>
                  <dt className="text-slate">Gates</dt>
                  <dd className="nums flex flex-wrap items-center gap-2">
                    {num(chip.data.gates)}, the processor’s count
                    <Verdict equal={c.nGates === chip.data.gates} size="sm">
                      {c.nGates === chip.data.gates ? 'Xnor counts the same' : `Xnor counts ${num(c.nGates)}`}
                    </Verdict>
                  </dd>
                  <dt className="text-slate">Built from</dt>
                  <dd className="nums">
                    {[counts!.nand && `${num(counts!.nand)} NAND`, counts!.ref && `${num(counts!.ref)} REF${counts!.ref === 1 ? '' : 's'} to ${targets} circuit${targets === 1 ? '' : 's'}`, counts!.latch && `${num(counts!.latch)} LATCH`]
                      .filter(Boolean)
                      .join(', ') || 'no elements'}
                  </dd>
                  <dt className="text-slate">Depth</dt>
                  <dd className="nums">{num(depth(c))} gates from input to output</dd>
                  <dt className="text-slate">Netlist</dt>
                  <dd className="nums">{num(chip.data.netlist.length)} bytes</dd>
                  <dt className="text-slate">Owner</dt>
                  <dd>{chip.data.owner ? <Addr address={chip.data.owner} /> : 'none'}</dd>
                </dl>
              </section>

              {deployment && table && c.nIn <= 12 && c.nOut <= 32 && (
                <section aria-labelledby="xnor">
                  <SectionHead id="xnor" title="On Xnor" level={3} />
                  <OnXnor cpu={cpu!} id={id!} c={c} table={table} owner={chip.data.owner} />
                </section>
              )}
            </div>
          </div>

          {table && (
            <section className="mt-14" aria-labelledby="answers">
              <SectionHead id="answers" title="Its answers" aside="computed in your browser from the netlist" />
              <div className="grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-10 items-start">
                <TruthTable c={c} table={table} selected={row} onSelect={setRow} />
                <div className="grid gap-3">
                  <h3 className="display text-[1.1rem]">Hold the processor to them</h3>
                  <p className="text-sm text-slate">Xnor read this circuit from X Layer and worked out every answer itself. Now ask the processor that holds it for the same rows.</p>
                  <ChainCheck table={table} nIn={c.nIn} nOut={c.nOut} cpu={cpu!} id={id!} label={`circuit #${id}`} against="Xnor's decoding" onSelect={setRow} selected={row} />
                </div>
              </div>
            </section>
          )}

          <section className="mt-14" aria-labelledby="netlist">
            <SectionHead id="netlist" title="Netlist" aside="TAP-02, read from the processor" />
            <Netlist c={c} netlist={chip.data.netlist} cpus={cpus?.rows} />
          </section>
        </>
      )}
    </Page>
  );
}
