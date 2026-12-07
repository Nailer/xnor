import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { parseEther, type Address } from 'viem';
import { AnswerSheet, plainPorts, type Port } from '../components/AnswerSheet.tsx';
import { Page } from '../components/Layout.tsx';
import { RowCheck } from '../components/RowCheck.tsx';
import { Addr, BlockLink, Empty, ErrorNote, Field, Loading, SectionHead, TxLink, TxStatus, Verdict } from '../components/ui.tsx';
import { auditCircuit, type Audit } from '../lib/audit.ts';
import { getChip } from '../lib/chain/circuits.ts';
import { TAPEOUT } from '../lib/chain/config.ts';
import { bountiesOfSpec, breakerOf, claimsOfSpec, getSpec, overview, specSource, specTable, txOfEvent, type BountyView, type ClaimView } from '../lib/chain/reads.ts';
import { CHECK_GAS, nextTx, useTx, writeXnor } from '../lib/chain/tx.ts';
import { useWallet } from '../lib/chain/wallet.tsx';
import { dateTime, okb, PRICE_DAY, relTime, shortAddr, toAddress, usd } from '../lib/format.ts';
import { useAsync, useChainNow } from '../lib/hooks.ts';
import { compile } from '../lib/xnorlang/index.ts';

const CATCH_WINDOW = 86_400;
const DEPOSIT_LOCK = 3 * 86_400;

type AuditResult = Audit | { error: string };

function cpuLabel(cpu: string) {
  return cpu.toLowerCase() === TAPEOUT.cpu0.toLowerCase() ? 'processor 0' : `processor ${shortAddr(cpu)}`;
}

function Breaker({ claim }: { claim: ClaimView }) {
  const b = useAsync(() => breakerOf(claim), [claim.id, claim.closedBlock]);
  return (
    <span className="caption">
      Caught at row {claim.brokenRow}
      {b.data && (
        <>
          {' '}
          by <Addr address={b.data.checker} />, in <TxLink hash={b.data.hash} />
        </>
      )}
      {!b.data && claim.closedBlock > 0 && (
        <>
          {' '}
          in block <BlockLink n={claim.closedBlock} />
        </>
      )}
    </span>
  );
}

function ClaimRow({
  claim,
  rank,
  audit,
  selected,
  open,
  onSelect,
  onOpen,
  children,
  now,
  onWithdraw,
}: {
  claim: ClaimView;
  rank: number | null;
  audit?: AuditResult;
  selected: boolean;
  open: boolean;
  onSelect: () => void;
  onOpen: () => void;
  children?: React.ReactNode;
  now: number;
  onWithdraw?: () => void;
}) {
  const standing = claim.status === 'standing';
  const wrong = audit && 'wrong' in audit ? audit.wrong : null;
  const unlocks = claim.createdAt + DEPOSIT_LOCK;
  return (
    <li id={`claim-${claim.id}`} className={`sheet p-4 sm:p-5 ${selected ? 'border-ink' : ''} ${standing ? '' : 'opacity-80'}`}>
      <div className="flex flex-wrap items-start gap-x-5 gap-y-3">
        <button type="button" className="text-left min-w-0 flex-1" onClick={onSelect} aria-pressed={selected} aria-label={`Show claim ${claim.id} on the answer sheet`}>
          <span className="flex flex-wrap items-center gap-2.5">
            {rank !== null && <span className="display text-[1.35rem] leading-none nums w-6">{rank}</span>}
            <span className="font-semibold">Claim #{claim.id.toString()}</span>
            {standing && wrong === null && !audit && <span className="caption">checking in your browser…</span>}
            {standing && audit && 'error' in audit && <span className="caption">{audit.error}</span>}
            {standing && wrong !== null && (wrong.length === 0 ? <Verdict equal size="sm">All {(audit as Audit).rows} rows equal</Verdict> : <Verdict equal={false} size="sm">Wrong at row {wrong[0]}{wrong.length > 1 ? ` and ${wrong.length - 1} more` : ''}</Verdict>)}
            {claim.status === 'broken' && <Verdict equal={false} size="sm">Broken</Verdict>}
            {claim.status === 'withdrawn' && <span className="caption">Withdrawn by its owner</span>}
          </span>
          <span className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm text-slate">
            <span>
              <Link className="link" to={`/chip/${claim.cpu}/${claim.circuitId}`} onClick={(e) => e.stopPropagation()}>
                Circuit #{claim.circuitId.toString()}
              </Link>{' '}
              on {cpuLabel(claim.cpu)}
            </span>
            <span className="text-ink font-medium nums">{claim.gates} gates</span>
            <span>
              by <Addr address={claim.claimant} plain />
            </span>
            {standing && <span className="nums">{okb(claim.deposit)} OKB at stake</span>}
            <span className="nums">
              {claim.checks} {claim.checks === 1 ? 'row' : 'rows'} checked on chain
            </span>
          </span>
          {claim.status === 'broken' && (
            <span className="block mt-1.5">
              <Breaker claim={claim} />
            </span>
          )}
        </button>
        {standing && (
          <div className="flex flex-wrap gap-2">
            {wrong && wrong.length > 0 ? (
              <button type="button" className="btn btn-primary btn-sm" onClick={onOpen} aria-expanded={open}>
                {open ? 'Close' : 'Catch it'}
              </button>
            ) : (
              <button type="button" className="btn btn-quiet btn-sm" onClick={onOpen} aria-expanded={open}>
                {open ? 'Close' : 'Check a row'}
              </button>
            )}
            {onWithdraw && now >= unlocks && (
              <button type="button" className="btn btn-quiet btn-sm" onClick={onWithdraw}>
                Withdraw deposit
              </button>
            )}
          </div>
        )}
      </div>
      {open && children}
    </li>
  );
}

function BountyRow({ b, claims, now, onSettle, busy }: { b: BountyView; claims: ClaimView[]; now: number; onSettle: () => void; busy: boolean }) {
  const leader = claims.find((c) => c.id === b.leader);
  const due = b.deadline + CATCH_WINDOW;
  return (
    <li className="py-3.5 grid sm:grid-cols-[1fr_auto] gap-3 items-center border-b border-rule last:border-0">
      <div className="text-sm">
        <span className="display text-[1.3rem] nums">{okb(b.reward)} OKB</span> <span className="text-slate">
          about {usd(b.reward)} at {PRICE_DAY} prices
        </span>
        <span className="block mt-1 text-slate">
          Bounty #{b.id.toString()} from <Addr address={b.sponsor} plain />.{' '}
          {b.settled
            ? b.winner > 0n
              ? `Paid to claim #${b.winner}.`
              : 'No claim stood, so it went back to the sponsor.'
            : now < b.deadline
              ? `Claims count until ${dateTime(b.deadline)} (${relTime(b.deadline, now)}), then one more day to catch mistakes.`
              : now < due
                ? `Closed to new claims. Catch window open until ${dateTime(due)} (${relTime(due, now)}).`
                : 'Ready to pay: anyone can settle it.'}
        </span>
        {!b.settled && (
          <span className="block mt-1">
            {leader ? (
              <>
                Leading now: claim #{leader.id.toString()}, {leader.gates} gates.
              </>
            ) : (
              'No standing claim yet: be the first.'
            )}
          </span>
        )}
      </div>
      {!b.settled && (
        <button type="button" className="btn btn-quiet btn-sm justify-self-start" disabled={now < due || busy} onClick={onSettle} title={now < due ? `Settles after ${dateTime(due)}` : 'Pay the bounty'}>
          {now < due ? `Settles ${relTime(due, now)}` : 'Settle now'}
        </button>
      )}
    </li>
  );
}

function FundBounty({ specId, feeBps, onDone }: { specId: bigint; feeBps: number; onDone: () => void }) {
  const wallet = useWallet();
  const [amount, setAmount] = useState('0.001');
  const [days, setDays] = useState('7');
  const [tx, run] = useTx();
  const now = useChainNow();
  let wei = 0n;
  try {
    wei = parseEther(amount.trim() || '0');
  } catch {
    wei = -1n;
  }
  const d = Number(days);
  const okDays = Number.isFinite(d) && d >= 0.05 && d <= 90;
  const fee = wei > 0n ? (wei * BigInt(feeBps)) / 10_000n : 0n;
  return (
    <form
      className="grid sm:grid-cols-[1fr_1fr_auto] gap-3 items-end"
      onSubmit={async (e) => {
        e.preventDefault();
        if (wei <= 0n || !okDays) return;
        nextTx(`Funded a bounty on spec #${specId}`);
        const r = await run(async () => {
          const w = await wallet.ensure();
          return (await writeXnor(w, 'fundBounty', [specId, Math.floor(now + d * 86_400)], { value: wei })).hash;
        });
        if (r) onDone();
      }}
    >
      <Field label="Amount (OKB)" hint={wei > 0n ? `${okb(wei - fee)} OKB to the winner, ${okb(fee)} fee` : wei < 0n ? 'Enter a number, like 0.001.' : ' '}>
        <input className="field nums" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
      </Field>
      <Field label="Open for (days)" hint={okDays ? `Closes ${dateTime(now + d * 86_400)}` : 'Between 0.05 (about an hour) and 90.'}>
        <input className="field nums" inputMode="decimal" value={days} onChange={(e) => setDays(e.target.value)} />
      </Field>
      <button type="submit" className="btn btn-primary mb-[1.35rem]" disabled={wei <= 0n || !okDays || tx.phase === 'wallet' || tx.phase === 'pending'}>
        Fund with wallet
      </button>
      <div className="sm:col-span-3">
        <TxStatus state={tx} done="The bounty is live." />
      </div>
    </form>
  );
}

function MakeClaim({ specId, spec, table, minDeposit, onDone }: { specId: bigint; spec: { nIn: number; nOut: number }; table: Uint8Array; minDeposit: bigint; onDone: () => void }) {
  const wallet = useWallet();
  const [cpuText, setCpuText] = useState<string>(TAPEOUT.cpu0);
  const [idText, setIdText] = useState('');
  const [tx, run] = useTx();
  const cpu = toAddress(cpuText);
  const id = /^\d{1,18}$/.test(idText.trim()) ? BigInt(idText.trim()) : null;
  const audit = useAsync(async () => (cpu && id ? auditCircuit(cpu, id, { table, nIn: spec.nIn, nOut: spec.nOut }) : null), [cpu, id?.toString()], { enabled: Boolean(cpu && id) });
  const owner = useAsync(async () => (cpu && id ? (await getChip(cpu, id)).owner : null), [cpu, id?.toString()], { enabled: Boolean(cpu && id) });
  const mine = owner.data && wallet.account ? owner.data.toLowerCase() === wallet.account.toLowerCase() : null;
  return (
    <form
      className="grid gap-3"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!cpu || id === null) return;
        nextTx(`Claimed circuit #${id} on spec #${specId}`);
        const r = await run(async () => {
          const w = await wallet.ensure();
          return (await writeXnor(w, 'claim', [specId, cpu as Address, id], { value: minDeposit, gas: CHECK_GAS })).hash;
        });
        if (r) onDone();
      }}
    >
      <div className="grid sm:grid-cols-[1.6fr_1fr] gap-3">
        <Field label="Processor" hint="Processor 0 is where the Lab tapes out.">
          <input className="field mono text-[0.8rem]" value={cpuText} onChange={(e) => setCpuText(e.target.value)} spellCheck={false} />
        </Field>
        <Field label="Circuit number">
          <input className="field nums" inputMode="numeric" placeholder="Its number on the processor" value={idText} onChange={(e) => setIdText(e.target.value)} />
        </Field>
      </div>
      <div className="text-sm min-h-[1.5rem]" aria-live="polite">
        {audit.loading && 'Checking every row in your browser…'}
        {audit.error != null && <span className="caption">{(audit.error as Error).message}</span>}
        {audit.data &&
          (audit.data.wrong.length === 0 ? (
            <Verdict equal size="sm">
              All {audit.data.rows} rows equal: safe to claim
            </Verdict>
          ) : (
            <Verdict equal={false} size="sm">
              Wrong at row {audit.data.wrong[0]}: a claim would be refused or caught
            </Verdict>
          ))}
        {mine === false && <span className="caption block mt-1">Your connected wallet does not own this circuit, so X Layer will refuse the claim.</span>}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className="btn btn-primary" disabled={!cpu || id === null || tx.phase === 'wallet' || tx.phase === 'pending'}>
          Claim with a {okb(minDeposit)} OKB deposit
        </button>
        <span className="caption">The deposit comes back after 3 days if nobody catches a wrong row. One random row is checked on X Layer right away.</span>
      </div>
      <TxStatus state={tx} done="Claimed." />
    </form>
  );
}

export default function SpecPage() {
  const params = useParams();
  const [search] = useSearchParams();
  const valid = /^\d{1,12}$/.test(params.id ?? '');
  const specId = valid ? BigInt(params.id!) : 0n;
  // Times on this page are days and hours away: a 15-second clock is plenty and keeps the page from redrawing every second.
  const now = useChainNow(15);
  const wallet = useWallet();
  const [act, run] = useTx();

  const data = useAsync(
    async () => {
      const [spec, source, table, claims, bounties, ov] = await Promise.all([getSpec(specId), specSource(specId), specTable(specId), claimsOfSpec(specId), bountiesOfSpec(specId), overview()]);
      return { spec, source, table, claims, bounties, ov };
    },
    [specId],
    { enabled: valid, refreshMs: 15_000 },
  );
  const d = data.data;
  // After a catch, the broken claim moves below the standing ones: bring it, with its result, back into view.
  const scrollAfter = useRef<{ key: string; from: unknown } | null>(null);
  useEffect(() => {
    const s = scrollAfter.current;
    if (!s || !d || d === s.from) return;
    scrollAfter.current = null;
    const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    requestAnimationFrame(() => document.getElementById(`claim-${s.key}`)?.scrollIntoView({ block: 'center', behavior: smooth ? 'smooth' : 'auto' }));
  }, [d]);
  const postedTx = useAsync(() => txOfEvent(d!.spec.blockNumber, 'SpecPosted', specId), [d?.spec.blockNumber], { enabled: Boolean(d) });

  const ports = useMemo((): { inputs: Port[]; outputs: Port[]; compiled: boolean } => {
    if (!d) return { inputs: [], outputs: [], compiled: false };
    try {
      const c = compile(d.source);
      if (c.nIn === d.spec.nIn && c.nOut === d.spec.nOut) return { inputs: c.inputs, outputs: c.outputs, compiled: true };
    } catch {
      /* no readable source */
    }
    return { inputs: plainPorts(d.spec.nIn, 'in'), outputs: plainPorts(d.spec.nOut, 'out'), compiled: false };
  }, [d]);

  const claimKey = d?.claims.map((c) => `${c.id}:${c.status}`).join(',');
  const audits = useAsync(
    async () => {
      const out = new Map<string, AuditResult>();
      await Promise.all(
        d!.claims.map(async (c) => {
          try {
            out.set(c.id.toString(), await auditCircuit(c.cpu, c.circuitId, { table: d!.table, nIn: d!.spec.nIn, nOut: d!.spec.nOut }));
          } catch (e) {
            out.set(c.id.toString(), { error: (e as Error).message });
          }
        }),
      );
      return out;
    },
    [claimKey],
    { enabled: Boolean(d) },
  );

  const ranked = useMemo(() => {
    if (!d) return [];
    const order = { standing: 0, broken: 1, withdrawn: 2, none: 3 } as const;
    return [...d.claims].sort((a, b) => order[a.status] - order[b.status] || a.gates - b.gates || Number(a.id - b.id));
  }, [d]);

  const catchParam = search.get('catch');
  const [selectedClaim, setSelectedClaim] = useState<string | null>(catchParam);
  const [openClaim, setOpenClaim] = useState<string | null>(catchParam);
  const [row, setRow] = useState<number | null>(null);

  // Default selection: the claim named in the link, else the first standing claim.
  useEffect(() => {
    if (!selectedClaim && ranked.length) setSelectedClaim(ranked[0].id.toString());
  }, [ranked, selectedClaim]);
  const sel = ranked.find((c) => c.id.toString() === selectedClaim) ?? null;
  const selAudit = sel ? audits.data?.get(sel.id.toString()) : undefined;
  const selActual = selAudit && 'table' in selAudit ? selAudit.table : null;
  // Default row: the first wrong row of the selected claim, else 0.
  useEffect(() => {
    if (row !== null || !selAudit) return;
    setRow('wrong' in selAudit && selAudit.wrong.length ? selAudit.wrong[0] : 0);
  }, [selAudit, row]);
  useEffect(() => {
    if (catchParam && ranked.length) document.getElementById(`claim-${catchParam}`)?.scrollIntoView({ block: 'center' });
  }, [catchParam, ranked.length]);

  if (!valid)
    return (
      <Page>
        <Empty title="That is not a spec number." />
      </Page>
    );
  if (data.error && !d)
    return (
      <Page>
        <ErrorNote error={data.error} retry={data.reload} />
      </Page>
    );
  if (!d)
    return (
      <Page>
        <Loading what={`spec #${specId}`} />
      </Page>
    );

  const { spec, source, table, bounties, ov } = d;
  const standing = ranked.filter((c) => c.status === 'standing');
  const selectedRow = row ?? 0;

  return (
    <Page wide>
      <div className="grid lg:grid-cols-[1fr_400px] gap-10 lg:gap-12">
        <div className="min-w-0">
          <p className="caption text-[0.9rem]">
            <Link className="link" to="/specs">
              Specs
            </Link>{' '}
            / Spec #{spec.id.toString()}
          </p>
          <h1 className="display mt-2 text-[clamp(2rem,3.6vw,3rem)]">{spec.name}</h1>
          <dl className="mt-6 grid grid-cols-2 sm:grid-cols-4 gap-x-6 gap-y-4 text-sm border-y border-rule py-4">
            <div>
              <dt className="text-slate">Inputs, outputs</dt>
              <dd className="font-medium nums mt-0.5">
                {spec.nIn} in, {spec.nOut} out
              </dd>
            </div>
            <div>
              <dt className="text-slate">Rows</dt>
              <dd className="font-medium nums mt-0.5">{(2 ** spec.nIn).toLocaleString()}</dd>
            </div>
            <div>
              <dt className="text-slate">Posted</dt>
              <dd className="mt-0.5">
                {dateTime(spec.createdAt)}, {postedTx.data ? <TxLink hash={postedTx.data}>see transaction</TxLink> : <>block <BlockLink n={spec.blockNumber} /></>}
              </dd>
            </div>
            <div>
              <dt className="text-slate">By</dt>
              <dd className="mt-0.5">
                <Addr address={spec.author} />
              </dd>
            </div>
          </dl>

          <section className="mt-10" aria-labelledby="claims">
            <SectionHead id="claims" title="Claims, smallest first" aside={`${standing.length} standing, ${ranked.length - standing.length} closed`} />
            {ranked.length === 0 ? (
              <Empty title="No claims yet.">
                Build a circuit in the{' '}
                <Link className="link" to={`/lab?spec=${spec.id}`}>
                  Lab
                </Link>
                , tape it out, and claim it below.
              </Empty>
            ) : (
              <ol className="grid gap-3">
                {ranked.map((c) => {
                  const key = c.id.toString();
                  const audit = audits.data?.get(key);
                  const rankIdx = standing.indexOf(c);
                  const isMine = wallet.account && c.claimant.toLowerCase() === wallet.account.toLowerCase();
                  return (
                    <ClaimRow
                      key={key}
                      claim={c}
                      rank={rankIdx >= 0 ? rankIdx + 1 : null}
                      audit={audit}
                      now={now}
                      selected={selectedClaim === key}
                      open={openClaim === key}
                      onSelect={() => {
                        setSelectedClaim(key);
                        const a = audits.data?.get(key);
                        setRow(a && 'wrong' in a && a.wrong.length ? a.wrong[0] : selectedRow);
                      }}
                      onOpen={() => {
                        setSelectedClaim(key);
                        const a = audits.data?.get(key);
                        if (a && 'wrong' in a && a.wrong.length && openClaim !== key) setRow(a.wrong[0]);
                        setOpenClaim(openClaim === key ? null : key);
                      }}
                      onWithdraw={
                        isMine
                          ? async () => {
                              nextTx(`Withdrew the deposit of claim #${c.id}`);
                              const r = await run(async () => (await writeXnor(await wallet.ensure(), 'withdrawDeposit', [c.id])).hash);
                              if (r) data.reload();
                            }
                          : undefined
                      }
                    >
                      <RowCheck
                        claim={c}
                        row={selectedClaim === key ? selectedRow : 0}
                        nIn={spec.nIn}
                        nOut={spec.nOut}
                        inputs={ports.inputs}
                        outputs={ports.outputs}
                        expected={table}
                        actual={audit && 'table' in audit ? audit.table : null}
                        onDone={() => {
                          scrollAfter.current = { key, from: d };
                          data.reload();
                        }}
                      />
                      <p className="caption mt-3">Pick another row on the answer sheet to check that one instead.</p>
                    </ClaimRow>
                  );
                })}
              </ol>
            )}
            <TxStatus state={act} />
          </section>

          <section className="mt-12" aria-labelledby="bounties">
            <SectionHead id="bounties" title="Bounties" aside="The smallest claim still standing when the catch window ends is paid." />
            {bounties.length === 0 ? (
              <p className="text-sm text-slate">No bounty on this spec yet.</p>
            ) : (
              <ul>
                {bounties.map((b) => (
                  <BountyRow
                    key={b.id.toString()}
                    b={b}
                    claims={d.claims}
                    now={now}
                    busy={act.phase === 'wallet' || act.phase === 'pending'}
                    onSettle={async () => {
                      nextTx(`Settled bounty #${b.id}`);
                      // One full check of the winner (more if wrong winners must be broken first), plus reading every standing claim once.
                      const gas = CHECK_GAS * BigInt(Math.max(1, Math.min(8, standing.length))) + 6_000n * BigInt(standing.length);
                      const r = await run(async () => (await writeXnor(await wallet.ensure(), 'settle', [b.id], { gas })).hash);
                      if (r) data.reload();
                    }}
                  />
                ))}
              </ul>
            )}
            <details className="mt-5 well p-4">
              <summary className="cursor-pointer font-medium">Fund a bounty on this spec</summary>
              <div className="mt-4">
                <FundBounty specId={spec.id} feeBps={ov.feeBps} onDone={data.reload} />
              </div>
            </details>
          </section>

          <section className="mt-12" aria-labelledby="claim-new">
            <SectionHead id="claim-new" title="Claim a circuit" />
            <p className="text-sm text-slate mb-4 measure">
              Own a TapeOut circuit that gives these exact answers? Claim it. Don’t have one yet? Build it in the{' '}
              <Link className="link" to={`/lab?spec=${spec.id}`}>
                Lab
              </Link>{' '}
              and tape it out there.
            </p>
            <MakeClaim specId={spec.id} spec={spec} table={table} minDeposit={ov.minDeposit} onDone={data.reload} />
          </section>
        </div>

        <aside className="min-w-0 lg:sticky lg:top-20 self-start grid gap-8">
          <section aria-labelledby="sheet">
            <SectionHead id="sheet" title="Answer sheet" level={3} aside={sel ? `against claim #${sel.id}` : undefined} />
            <AnswerSheet
              nIn={spec.nIn}
              nOut={spec.nOut}
              inputs={ports.inputs}
              outputs={ports.outputs}
              expected={table}
              actual={selActual}
              selected={selectedRow}
              onSelect={(r) => setRow(r)}
              mapLabel={sel ? `Rows of claim #${sel.id}, computed in your browser` : 'Answer sheet'}
            />
            {sel && <p className="caption mt-3">Each die is one input row. Computed in your browser from circuit #{sel.circuitId.toString()}’s netlist on X Layer; open a claim to ask the processor itself.</p>}
          </section>
          <section aria-labelledby="source">
            <SectionHead
              id="source"
              title="Source"
              level={3}
              aside={
                source ? (
                  <Link className="link" to={`/lab?spec=${spec.id}`}>
                    Open in the Lab
                  </Link>
                ) : undefined
              }
            />
            {source ? (
              <pre className="well p-4 mono text-[0.8rem] whitespace-pre-wrap leading-relaxed">{source}</pre>
            ) : (
              <p className="text-sm text-slate">This spec was posted as a bare answer sheet, without source.</p>
            )}
            {source && !ports.compiled && <p className="caption mt-2">The source does not compile to these pins, so inputs are shown as in0, in1…</p>}
            <p className="caption mt-3">
              Answer sheet hash <span className="mono">{spec.tableHash.slice(0, 18)}…</span>, stored at <Addr address={spec.table} />.
            </p>
          </section>
        </aside>
      </div>
    </Page>
  );
}
