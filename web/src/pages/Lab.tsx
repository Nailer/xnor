import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { decodeEventLog, type Address, type Hex } from 'viem';
import { ChainCheck } from '../components/ChainCheck.tsx';
import { Editor } from '../components/Editor.tsx';
import { Page } from '../components/Layout.tsx';
import { ROW, RowMap } from '../components/RowMap.tsx';
import { Schematic } from '../components/Schematic.tsx';
import { CopyButton, Field, SectionHead, TxStatus, Verdict } from '../components/ui.tsx';
import { cpuAbi } from '../lib/chain/abi.ts';
import { getChip, tapeoutFee } from '../lib/chain/circuits.ts';
import { deployment, NETWORK_NAME, TAPEOUT } from '../lib/chain/config.ts';
import { tapeLabel } from '../lib/chain/names.ts';
import { claimIdOf, getClaim, overview, specIdOfTable, specSource, getSpec } from '../lib/chain/reads.ts';
import { findSeedCircuit, findTapeout, rememberTapeout } from '../lib/chain/tapeouts.ts';
import { CHECK_GAS, nextTx, tapeout, useTx, writeXnor } from '../lib/chain/tx.ts';
import { useWallet } from '../lib/chain/wallet.tsx';
import { bitNames, fromMapped } from '../lib/drawing.ts';
import { num, okb, PRICE_DAY, shortAddr, toAddress, usd } from '../lib/format.ts';
import { useAsync } from '../lib/hooks.ts';
import demo from '../lib/specs/demo.json';
import { load, rowBits, signals, toHex } from '../lib/tap02.ts';
import { compile, LangError, type Compiled } from '../lib/xnorlang/index.ts';

/** The six examples are the six specs the launch posted on X Layer, so each one has a home on chain. */
const EXAMPLES = demo.specs.map((s) => ({ name: s.label, source: s.source }));

/** Gas TapeOut's eval needs, measured on X Layer: about 33,000 plus 34,000 per gate built from REFs. */
const evalGas = (gates: number) => 33_000 + 34_000 * gates;
const EVAL_GAS = 6_000_000;
const MAX_SPEC_IN = 12;
const MAX_SPEC_OUT = 32;

function firstComment(src: string): string {
  const m = src.match(/^\s*(?:\/\/|#)\s*(.+)$/m);
  return (m?.[1] ?? '').trim().slice(0, 64);
}

const REFERENCE = [
  ['in a, b, c', 'one-bit inputs'],
  ['in age[7]', 'a 7-bit number, 0 to 127'],
  ['out yes = …', 'an output (out sum[3] = … for several bits)'],
  ['let t = …', 'a name for a middle step'],
  ['and  or  xor  not', 'also nand, nor, xnor, & | ^ ! ~'],
  ['s ? x : y', 'pick x when s is 1, else y'],
  ['==  !=  <  <=  >  >=', 'compare numbers'],
  ['x + y', 'add numbers'],
  ['count(v)  any(v)  all(v)', 'how many are 1, any 1, all 1'],
  ['maj(a, b, c)  v[2]', 'majority of three; one bit of a number'],
  ['// …   # …', 'comments'],
];

function OnChain({ c, source }: { c: Compiled; source: string }) {
  const wallet = useWallet();
  const fitsSpec = c.nIn <= MAX_SPEC_IN && c.nOut <= MAX_SPEC_OUT && c.table !== null;
  const table = c.table;
  const specId = useAsync(async () => (deployment && fitsSpec && table ? specIdOfTable(c.nIn, c.nOut, table) : 0n), [toHex(table ?? new Uint8Array()), c.nIn, c.nOut], {
    enabled: Boolean(deployment && fitsSpec),
  });
  const ov = useAsync(overview, [], { enabled: !!deployment });
  const fee = useAsync(() => tapeoutFee(), []);
  // The name follows the source's first comment, but a name typed here survives edits to the rest of the source.
  const suggested = firstComment(source) || 'Untitled spec';
  const [name, setName] = useState(suggested);
  useEffect(() => setName(suggested), [suggested]);
  const [postTx, runPost] = useTx();
  const [tapeTx, runTape] = useTx();
  const [claimTx, runClaim] = useTx();
  const [tapedOut, setTapedOut] = useState<{ id: bigint; owner: Address | null; seed?: boolean } | null>(null);
  const taped = tapedOut?.id ?? null;
  const [otherCpu, setOtherCpu] = useState<string>(TAPEOUT.cpu0);
  const [otherId, setOtherId] = useState('');
  // A circuit this browser already taped out for exactly this netlist, or one of the demo circuits taped out at
  // launch, confirmed by the processor.
  const refHex = toHex(c.ref);
  useEffect(() => {
    let live = true;
    setTapedOut(null);
    (async () => {
      const mine = await findTapeout(TAPEOUT.cpu0, c.ref);
      const seeded = mine ? null : await findSeedCircuit(TAPEOUT.cpu0, c.ref);
      if (live && (mine || seeded)) setTapedOut(mine ?? { ...seeded!, seed: true });
    })();
    return () => {
      live = false;
    };
  }, [refHex]); // c.ref is the same bytes whenever refHex is
  const ownedHere = Boolean(tapedOut?.owner && wallet.account && tapedOut.owner.toLowerCase() === wallet.account.toLowerCase());
  const notOwner = Boolean(tapedOut?.owner && wallet.account && !ownedHere);

  const sid = specId.data ?? 0n;
  const gas = evalGas(c.gates);
  const tooBig = gas > EVAL_GAS;

  const post = async () => {
    nextTx(`Posted spec “${name}”`);
    const r = await runPost(async () => (await writeXnor(await wallet.ensure(), 'postSpec', [name.trim().slice(0, 64) || 'Untitled spec', source.slice(0, 4096), c.nIn, c.nOut, `0x${toHex(table!)}` as Hex])).hash);
    if (r) specId.reload();
  };
  const doTapeout = async () => {
    nextTx('Taped out a circuit on processor 0');
    const r = await runTape(async () => (await tapeout(await wallet.ensure(), TAPEOUT.cpu0, `0x${toHex(c.ref)}` as Hex, c.nIn, c.nOut, fee.data!)).hash);
    if (!r) return;
    for (const log of r.logs) {
      if (log.address.toLowerCase() !== TAPEOUT.cpu0.toLowerCase()) continue;
      try {
        const ev = decodeEventLog({ abi: cpuAbi, data: log.data, topics: log.topics });
        if (ev.eventName === 'Transfer') {
          rememberTapeout(TAPEOUT.cpu0, c.ref, ev.args.tokenId);
          setTapedOut({ id: ev.args.tokenId, owner: ev.args.to });
        }
      } catch {
        /* not a Transfer */
      }
    }
  };
  const doClaim = async () => {
    if (!taped || !sid || !ov.data) return;
    nextTx(`Claimed circuit #${taped} on spec #${sid}`);
    await runClaim(async () => (await writeXnor(await wallet.ensure(), 'claim', [sid, TAPEOUT.cpu0, taped], { value: ov.data!.minDeposit, gas: CHECK_GAS })).hash);
  };
  const otherAddr = toAddress(otherCpu);
  const otherNum = /^\d{1,18}$/.test(otherId.trim()) ? BigInt(otherId.trim()) : null;
  const other = useAsync(async () => (otherAddr && otherNum ? getChip(otherAddr, otherNum) : null), [otherAddr, otherNum?.toString()], { enabled: Boolean(otherAddr && otherNum) });
  const claimed = useAsync(
    async () => {
      const id = taped && sid ? await claimIdOf(sid, TAPEOUT.cpu0, taped) : 0n;
      return id > 0n ? getClaim(id) : null;
    },
    [taped?.toString(), sid.toString(), claimTx.phase],
    { enabled: Boolean(taped && sid && deployment) },
  );

  return (
    <div className="grid gap-8">
      <section aria-labelledby="spec-step">
        <SectionHead id="spec-step" title="1. The answer sheet on X Layer" level={3} />
        {!fitsSpec ? (
          <p className="text-sm text-slate">Specs on X Layer take 1 to 12 inputs and 1 to 32 outputs. This one has {c.nIn} in and {c.nOut} out.</p>
        ) : !deployment ? (
          <p className="text-sm text-slate">Xnor's contract is not on {NETWORK_NAME} yet, so specs cannot be posted here.</p>
        ) : specId.loading && !specId.data ? (
          <p className="text-sm text-slate">Looking for this answer sheet on X Layer…</p>
        ) : sid > 0n ? (
          <p className="text-sm">
            <Verdict equal size="sm">
              Already on X Layer
            </Verdict>{' '}
            This exact answer sheet is{' '}
            <Link className="link" to={`/spec/${sid}`}>
              spec #{sid.toString()}
            </Link>
            . Its claims and bounties are there.
          </p>
        ) : (
          <div className="grid gap-3">
            <p className="text-sm text-slate">No spec on X Layer has these answers yet. Post it so anyone can build and claim a circuit for it.</p>
            <div className="grid sm:grid-cols-[1fr_auto] gap-3 items-end">
              <Field label="Name">
                <input className="field" maxLength={64} value={name} onChange={(e) => setName(e.target.value)} />
              </Field>
              <button type="button" className="btn btn-primary" onClick={post} disabled={postTx.phase === 'wallet' || postTx.phase === 'pending'}>
                Post the spec
              </button>
            </div>
            <span className="caption">Needs a wallet. Costs only gas: the {num(table!.length)}-byte answer sheet and your source are stored on X Layer.</span>
            <TxStatus state={postTx} done="Posted." />
          </div>
        )}
      </section>

      <section aria-labelledby="tape-step">
        <SectionHead id="tape-step" title="2. Tape the circuit out" level={3} />
        <p className="text-sm text-slate">
          {c.gates === 1 ? 'Its one gate becomes' : `Each of the ${c.gates} gates becomes`} a REF to processor 0’s one-gate NAND circuit #105, so no transistor tokens are needed. Checking a row will need about {num(gas)} gas;
          Xnor gives every check {num(EVAL_GAS)}.
        </p>
        {tooBig && <p className="mt-2 text-sm well p-3">This circuit is too big for an on-chain check: every row would fail, so a claim would be refused. Try to make it smaller.</p>}
        {taped ? (
          <div className="mt-3 grid gap-3 text-sm">
            <p>
              <Verdict equal size="sm">
                {tapedOut?.seed ? 'Already on X Layer' : 'Taped out'}
              </Verdict>{' '}
              This netlist is{' '}
              <Link className="link" to={`/chip/${TAPEOUT.cpu0}/${taped}`}>
                circuit #{taped.toString()} on processor 0
              </Link>{' '}
              <span className="mono">({tapeLabel(taped, 0)})</span>
              {tapedOut?.owner ? (
                <>
                  , owned by <span className="mono">{shortAddr(tapedOut.owner)}</span>.
                </>
              ) : (
                '.'
              )}{' '}
              {tapedOut?.seed ? 'It is one of Xnor’s demo circuits, so step 3 can ask X Layer about it straight away.' : 'No need to pay for it again.'}
            </p>
            {tapedOut?.seed && !ownedHere && (
              <div className="flex flex-wrap items-center gap-3">
                <button type="button" className="btn btn-quiet btn-sm" onClick={doTapeout} disabled={!fee.data || tooBig || tapeTx.phase === 'wallet' || tapeTx.phase === 'pending'}>
                  Tape out my own copy{fee.data ? ` for ${okb(fee.data)} OKB` : ''}
                </button>
                <span className="caption">Only a circuit’s owner can claim it. Needs a wallet.</span>
              </div>
            )}
          </div>
        ) : (
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <button type="button" className="btn btn-primary" onClick={doTapeout} disabled={!fee.data || tooBig || tapeTx.phase === 'wallet' || tapeTx.phase === 'pending'}>
              Tape out for {fee.data ? `${okb(fee.data)} OKB` : '…'}
            </button>
            <span className="caption">{fee.data ? `About ${usd(fee.data)} at ${PRICE_DAY} prices: TapeOut’s own fee, plus gas. Needs a wallet.` : ''}</span>
          </div>
        )}
        <TxStatus state={tapeTx} />
      </section>

      <section aria-labelledby="check-step">
        <SectionHead id="check-step" title="3. Ask X Layer" level={3} />
        {!c.table ? (
          <p className="text-sm text-slate">Circuits with more than 16 inputs are too big to check row by row here.</p>
        ) : taped ? (
          <ChainCheck table={c.table} nIn={c.nIn} nOut={c.nOut} cpu={TAPEOUT.cpu0} id={taped} label={`circuit #${taped}`} against="your source" />
        ) : (
          <div className="grid gap-3">
            <p className="text-sm text-slate">Compare your source with any circuit already on X Layer. No wallet needed.</p>
            <div className="grid sm:grid-cols-[1.6fr_1fr] gap-3">
              <Field label="Processor">
                <input className="field mono text-[0.8rem]" value={otherCpu} onChange={(e) => setOtherCpu(e.target.value)} spellCheck={false} />
              </Field>
              <Field label="Circuit number">
                <input className="field nums" inputMode="numeric" placeholder={deployment?.seed ? `e.g. ${deployment.seed.circuits[0]}` : 'e.g. 105'} value={otherId} onChange={(e) => setOtherId(e.target.value)} />
              </Field>
            </div>
            {other.error != null && <p className="caption">{(other.error as Error).message}</p>}
            {other.data &&
              (other.data.nIn !== c.nIn || other.data.nOut !== c.nOut ? (
                <p className="caption">
                  That circuit has {other.data.nIn} inputs and {other.data.nOut} outputs; your source has {c.nIn} and {c.nOut}.
                </p>
              ) : (
                <ChainCheck table={c.table} nIn={c.nIn} nOut={c.nOut} cpu={otherAddr!} id={otherNum!} label={`circuit #${otherNum}`} against="your source" />
              ))}
          </div>
        )}
      </section>

      {deployment && sid > 0n && taped !== null && (
        <section aria-labelledby="claim-step">
          <SectionHead id="claim-step" title="4. Claim it" level={3} />
          {claimed.data ? (
            <p className="text-sm">
              <Verdict equal={claimed.data.status === 'standing'} size="sm">
                {claimed.data.status === 'standing' ? 'Claimed' : claimed.data.status === 'broken' ? 'Caught' : 'Withdrawn'}
              </Verdict>{' '}
              Claim #{claimed.data.id.toString()} on{' '}
              <Link className="link" to={`/spec/${sid}`}>
                spec #{sid.toString()}
              </Link>{' '}
              {claimed.data.status === 'standing' ? 'is standing.' : claimed.data.status === 'broken' ? 'was caught at a wrong row.' : 'was withdrawn by its owner.'}
            </p>
          ) : tapedOut?.seed && !ownedHere ? (
            <p className="text-sm text-slate">This demo circuit belongs to Xnor’s launch wallet. To claim one yourself, tape out your own copy in step 2.</p>
          ) : notOwner ? (
            <p className="text-sm text-slate">Only the circuit’s owner can claim it. Connect the wallet that taped it out ({shortAddr(tapedOut!.owner!)}).</p>
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" className="btn btn-primary" onClick={doClaim} disabled={!ov.data || claimTx.phase === 'wallet' || claimTx.phase === 'pending'}>
                Claim with a {ov.data ? okb(ov.data.minDeposit) : '…'} OKB deposit
              </button>
              <span className="caption">Back to you after 3 days if nobody finds a wrong row.</span>
            </div>
          )}
          <TxStatus state={claimTx} done="Claimed." />
        </section>
      )}
    </div>
  );
}

export default function Lab() {
  const [search, setSearch] = useSearchParams();
  const specParam = search.get('spec');
  const codeParam = search.get('code');
  const [source, setSource] = useState<string>(() => codeParam ?? EXAMPLES[0].source);
  const [row, setRow] = useState(5);
  const [view, setView] = useState<'ref' | 'nand'>('ref');

  // Open a spec's source from X Layer.
  const fromSpec = useAsync(
    async () => {
      if (!specParam || !/^\d{1,12}$/.test(specParam)) return null;
      const id = BigInt(specParam);
      const [spec, src] = await Promise.all([getSpec(id), specSource(id)]);
      return { spec, src };
    },
    [specParam],
    { enabled: Boolean(specParam && deployment) },
  );
  useEffect(() => {
    if (fromSpec.data?.src) setSource(fromSpec.data.src);
  }, [fromSpec.data]);

  const [debounced, setDebounced] = useState(source);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(source), 140);
    return () => clearTimeout(t);
  }, [source]);

  const result = useMemo((): { c: Compiled; error: null } | { c: null; error: LangError | Error } => {
    try {
      return { c: compile(debounced), error: null };
    } catch (e) {
      return { c: null, error: e as Error };
    }
  }, [debounced]);
  // Keep the last good compile on screen while the source is being edited into shape.
  const [good, setGood] = useState<Compiled | null>(null);
  useEffect(() => {
    if (result.c) setGood(result.c);
  }, [result]);
  const c = result.c ?? good;
  const errorLine = result.error instanceof LangError ? result.error.line : null;

  const inNames = useMemo(() => (c ? bitNames(c.inputs) : []), [c]);
  const outNames = useMemo(() => (c ? bitNames(c.outputs) : []), [c]);
  const net = useMemo(() => (c ? fromMapped(c.mapped, inNames, outNames) : null), [c, inNames, outNames]);
  const circuit = useMemo(() => (c ? load(c.nand, c.nIn, c.nOut) : null), [c]);
  const r = c ? row % 2 ** c.nIn : 0;
  const values = useMemo(() => (circuit && c ? signals(circuit, rowBits(r, c.nIn)) : undefined), [circuit, c, r]);
  const proofStates = useMemo(() => {
    if (!c || !c.table) return null;
    const s = new Uint8Array(2 ** c.nIn).fill(ROW.equal);
    return s;
  }, [c]);
  const netlist = c ? (view === 'ref' ? c.ref : c.nand) : new Uint8Array();

  return (
    <Page wide>
      <h1 className="display">Lab</h1>
      <p className="lede mt-3">Write logic in plain words. Xnor compiles it to TapeOut NAND gates, checks every row in your browser, and can put it on X Layer.</p>

      <div className="mt-6 flex flex-wrap gap-2" role="group" aria-label="Examples">
        {EXAMPLES.map((e) => (
          <button
            key={e.name}
            type="button"
            className={`btn btn-sm ${source === e.source ? 'btn-primary' : 'btn-quiet'}`}
            onClick={() => {
              setSource(e.source);
              setRow(0);
              if (specParam || codeParam) setSearch({});
            }}
          >
            {e.name}
          </button>
        ))}
      </div>
      {fromSpec.data && (
        <p className="caption mt-3">
          Opened the source of{' '}
          <Link className="link" to={`/spec/${fromSpec.data.spec.id}`}>
            spec #{fromSpec.data.spec.id.toString()}, {fromSpec.data.spec.name}
          </Link>{' '}
          from X Layer.
        </p>
      )}

      <div className="mt-6 grid lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] gap-8 xl:gap-10">
        <div className="min-w-0 grid gap-4 content-start">
          <Editor value={source} onChange={setSource} errorLine={errorLine} label="Logic source" />
          <div className="min-h-[1.5rem] text-sm" aria-live="polite">
            {result.error ? (
              <p className="well p-3">
                {errorLine ? <b className="font-semibold">Line {errorLine}: </b> : null}
                {result.error.message.replace(/^line \d+(, col(umn)? \d+)?:\s*/i, '')}
                {good && <span className="caption block mt-1">Showing the last version that compiled.</span>}
              </p>
            ) : c ? (
              <p className="flex flex-wrap gap-x-5 gap-y-1 text-slate">
                <span>
                  <b className="text-ink font-semibold nums">{c.gates}</b> NAND gates
                </span>
                <span>
                  <b className="text-ink font-semibold nums">{c.depth}</b> deep
                </span>
                <span>
                  <b className="text-ink font-semibold nums">{c.nIn}</b> in, <b className="text-ink font-semibold nums">{c.nOut}</b> out
                </span>
                <span>
                  <b className="text-ink font-semibold nums">{num(c.ref.length)}</b> bytes to tape out
                </span>
              </p>
            ) : null}
          </div>
          <details className="well p-4 text-sm">
            <summary className="cursor-pointer font-medium">How to write it</summary>
            <dl className="mt-3 grid grid-cols-[minmax(9rem,auto)_1fr] gap-x-4 gap-y-1.5">
              {REFERENCE.map(([k, v]) => (
                <div key={k} className="contents">
                  <dt className="mono text-[0.8rem]">{k}</dt>
                  <dd className="text-slate">{v}</dd>
                </div>
              ))}
            </dl>
            <p className="caption mt-3">Input bit i is bit i of the row number, so row 5 of “in a, b, c” means a 1, b 0, c 1.</p>
          </details>
          <div className="flex flex-wrap items-center gap-2">
            <CopyButton text={`${location.origin}${location.pathname}#/lab?code=${encodeURIComponent(source)}`} label="Copy a link to this logic" />
          </div>
        </div>

        <div className="min-w-0 grid gap-10 content-start">
          {c && net && (
            <figure className="m-0">
              <div className="sheet p-3 sm:p-5">
                <Schematic
                  net={net}
                  values={values}
                  onToggle={(i) => setRow((x) => x ^ (1 << i))}
                  label={`Schematic of ${c.gates} NAND gate${c.gates === 1 ? '' : 's'} for your source.`}
                />
              </div>
              <figcaption className="caption mt-2.5">
                Row {r}. Click an input to flip it; yellow wires carry a 1. Every gate here is one NAND, the only gate TapeOut needs.
              </figcaption>
            </figure>
          )}

          {c && (
            <section aria-labelledby="proof">
              <SectionHead id="proof" title="Checked in your browser" level={3} />
              {c.table && proofStates ? (
                <div className="grid sm:grid-cols-[auto_1fr] gap-6 items-center">
                  <RowMap rows={2 ** c.nIn} states={c.check.mismatches ? new Uint8Array(2 ** c.nIn) : proofStates} label="Compiled circuit against your source" size={220} onSelect={(x) => setRow(x)} selected={r} />
                  <p className="text-sm">
                    {c.check.mismatches === 0 ? (
                      <>
                        <Verdict equal size="sm">
                          All {num(c.check.rows)} rows equal
                        </Verdict>
                        <span className="block mt-2 text-slate">
                          The {c.gates}-gate circuit was run on every possible input and gave exactly what your source says, row for row. Click a die to see that row in the
                          schematic.
                        </span>
                      </>
                    ) : (
                      <Verdict equal={false}>Compiler error at row {c.check.firstMismatch}</Verdict>
                    )}
                  </p>
                </div>
              ) : (
                <p className="text-sm text-slate">With more than 16 inputs, the browser does not try every row.</p>
              )}
            </section>
          )}

          {c && <OnChain c={c} source={debounced} />}

          {c && (
            <section aria-labelledby="netlist">
              <SectionHead
                id="netlist"
                title="Netlist"
                level={3}
                aside={
                  <span className="inline-flex gap-1" role="group" aria-label="Netlist format">
                    <button type="button" className={`btn btn-sm ${view === 'ref' ? 'btn-primary' : 'btn-quiet'}`} onClick={() => setView('ref')} aria-pressed={view === 'ref'}>
                      REF to #105
                    </button>
                    <button type="button" className={`btn btn-sm ${view === 'nand' ? 'btn-primary' : 'btn-quiet'}`} onClick={() => setView('nand')} aria-pressed={view === 'nand'}>
                      Raw NAND
                    </button>
                  </span>
                }
              />
              <p className="text-sm text-slate mb-3">
                {view === 'ref'
                  ? `TAP-02 netlist, ${num(netlist.length)} bytes: each gate is a 37-byte REF to circuit #105 on processor 0. This is what the Lab tapes out.`
                  : `TAP-02 netlist, ${num(netlist.length)} bytes: 7 bytes per NAND record. Smaller, but taping it out burns transistor tokens.`}
              </p>
              <pre className="well p-3 mono text-[0.72rem] leading-relaxed break-all whitespace-pre-wrap max-h-56 overflow-auto">0x{toHex(netlist)}</pre>
              <div className="mt-2">
                <CopyButton text={`0x${toHex(netlist)}`} label="Copy netlist" />
              </div>
            </section>
          )}
        </div>
      </div>
    </Page>
  );
}
