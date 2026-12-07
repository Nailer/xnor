import { Link } from 'react-router-dom';
import { Page } from '../components/Layout.tsx';
import { SectionHead, Skeleton, Stat } from '../components/ui.tsx';
import { factoryAbi, xnorAbi } from '../lib/chain/abi.ts';
import { publicClient } from '../lib/chain/client.ts';
import { deployment, TAPEOUT } from '../lib/chain/config.ts';
import { newestId } from '../lib/chain/circuits.ts';
import { overview } from '../lib/chain/reads.ts';
import { num, okb, PRICE_NOTE, usd } from '../lib/format.ts';
import { useAsync } from '../lib/hooks.ts';

const pct = (bps: number) => `${(bps / 100).toFixed(bps % 100 === 0 ? 0 : 1)}%`;

const FREE = [
  ['The Lab', 'Write logic, compile it to NAND gates, and check every row in your browser.'],
  ['Checking and catching', 'Ask any circuit on X Layer any row. Catch a wrong claim and keep its deposit; the gas helper pays the gas.'],
  ['Learn', 'From one switch to catching a wrong claim, in ten minutes.'],
  ['The conformance page and census', 'Every processor and circuit on X Layer, read live.'],
];

const RETENTION = [
  {
    title: 'Bounties have a clock',
    body: 'A bounty pays the smallest standing circuit when its time is up. Every new, smaller claim takes the lead, so designers come back to beat it before the deadline.',
  },
  {
    title: 'Wrong claims are paydays',
    body: 'The home page and the specs list show every standing claim the browser finds wrong. Each one is a deposit for the first person to run its bad row. With the gas helper it takes no wallet and no OKB.',
  },
  {
    title: 'Deposits come back',
    body: 'An honest builder can take the deposit back after three days, so claiming costs only gas. A record of claims that stood is something builders keep adding to.',
  },
  {
    title: 'Learning turns into building',
    body: 'Learn ends in the Lab, and the Lab ends with a tape-out and a claim. Every step is one click from the next.',
  },
];

const ROADMAP: { when: string; items: string[] }[] = [
  {
    when: 'First 30 days',
    items: [
      'Xnor live on X Layer mainnet with the first specs, claims and bounties.',
      'A copy of the app stored on X Layer itself (TapeOut DeWEB), next to the web copy.',
      'The gas helper funded, so anyone can catch a wrong claim without a wallet.',
      'Ten specs with open bounties, chosen with X Layer app teams.',
    ],
  },
  {
    when: 'Days 31 to 60',
    items: [
      'Alerts: tell a spec’s author when a claim breaks, and a builder when a bounty is about to settle.',
      'Builder records: claims made, claims that stood, deposits caught.',
      'A command-line checker, so a team can test a circuit against a spec in its own build.',
      'Claims on more processors: the contract already accepts any processor the factory lists.',
      'A summary index for the market, so the specs list stays quick with hundreds of specs and claims.',
    ],
  },
  {
    when: 'Days 61 to 90',
    items: [
      'Xnor Pro for teams: private drafts, alerts in chat, and an API for “does this circuit match this spec?”.',
      'Specs for circuits with memory, checked beat by beat.',
      'Three X Layer apps using Xnor-checked circuits in production.',
    ],
  },
];

/** Targets, not results: bounties funded by other teams, counted from launch. */
const TARGETS = [
  { by: 'Day 30', bounties: 5, typical: 2 },
  { by: 'Day 60', bounties: 20, typical: 4 },
  { by: 'Day 90', bounties: 50, typical: 6 },
];
/** What one free catch costs the gas helper: 327,620 gas at 0.02 gwei, measured in the fork rehearsal on 6 Dec 2026. */
const FREE_CATCH_OKB = 0.0000066;
const wei = (n: number) => BigInt(Math.round(n * 1e6)) * 10n ** 12n;

export default function Plans() {
  const ov = useAsync(overview, [], { enabled: !!deployment });
  const cap = useAsync(async () => (deployment ? Number(await publicClient.readContract({ address: deployment.xnor, abi: xnorAbi, functionName: 'MAX_FEE_BPS' })) : null), []);
  const tape = useAsync(async () => {
    const [cpus, onZero] = await Promise.all([publicClient.readContract({ address: TAPEOUT.factory, abi: factoryAbi, functionName: 'cpuCount' }), newestId(TAPEOUT.cpu0)]);
    return { cpus, onZero };
  }, []);
  const o = ov.data;
  const fee = o ? pct(o.feeBps) : '2.5%';
  const dash = <Skeleton className="h-8 w-16" />;
  // Worked example: a 10 OKB bounty at the live fee.
  const exampleFee = o ? (10 * o.feeBps) / 10_000 : null;
  const feeBps = o ? o.feeBps : 250;
  const targets = TARGETS.map((r) => ({ ...r, funded: r.bounties * r.typical, fees: (r.bounties * r.typical * feeBps) / 10_000 }));
  const lastFees = targets[targets.length - 1].fees;

  return (
    <Page>
      <h1 className="display">Plans and roadmap</h1>
      <p className="lede mt-3">
        Xnor earns when a bounty is funded, and only then. It never takes a cut of a deposit, a catch or a check. Everything a checker or a learner does is free and stays
        free.
      </p>

      {deployment ? (
        <div className="mt-10 grid grid-cols-2 lg:grid-cols-4 gap-x-6 gap-y-8">
          <Stat value={o ? pct(o.feeBps) : dash} label="fee on bounties, read from the contract" />
          <Stat value={cap.data ? pct(cap.data) : dash} label="the most the contract can ever charge" />
          <Stat value={o ? okb(o.paidToCheckers) : dash} label="OKB paid to checkers so far" />
          <Stat value={o ? okb(o.paidToWinners) : dash} label="OKB paid to winning builders so far" />
        </div>
      ) : (
        // Not deployed: these come from the code (Deploy.s.sol sets 2.5%; Xnor.sol caps it at 10%), so they say so.
        <div className="mt-10 grid grid-cols-2 gap-x-6 gap-y-8 max-w-[36rem]">
          <Stat value="2.5%" label="fee on bounties, set by the launch script" />
          <Stat value="10%" label="the most the contract’s code can ever charge" />
        </div>
      )}

      <section className="mt-16" aria-labelledby="money">
        <SectionHead id="money" title="How Xnor makes money" />
        <div className="grid md:grid-cols-2 gap-8">
          <div className="grid gap-3 content-start">
            <h3 className="display text-[1.15rem]">A {fee} fee on bounties</h3>
            <p className="text-slate">
              When someone funds a bounty, {fee} goes to Xnor’s treasury in the same transaction, and the rest waits for the winner.
              {exampleFee !== null && ` A 10 OKB bounty pays ${exampleFee.toLocaleString('en-US', { maximumFractionDigits: 4 })} OKB in fees.`} The contract caps the fee
              at {cap.data ? pct(cap.data) : '10%'}: even Xnor’s owner cannot raise it past that.
            </p>
            <p className="text-slate">
              The people paying are teams who need logic they can trust on chain: an age gate, a vote rule, a game rule. A bounty buys them the smallest circuit that
              nobody could break, plus a public record anyone can check.
            </p>
          </div>
          <div className="grid gap-3 content-start">
            <h3 className="display text-[1.15rem]">Planned: Xnor Pro for teams</h3>
            <p className="text-slate">
              Alerts in chat, private drafts before a spec goes public, a checker for a team’s own build, and an API that answers “does this circuit match this spec?”
              without running a node. A monthly plan per team, launching in the third month (see the roadmap).
            </p>
            <h3 className="display text-[1.15rem] mt-3">Never</h3>
            <p className="text-slate">
              No cut of deposits: a caught deposit goes to whoever caught it, and an uncaught one goes back to its builder. No fee for checking, for the Lab, or for
              learning.
            </p>
          </div>
        </div>
      </section>

      <section className="mt-16" aria-labelledby="targets">
        <SectionHead id="targets" title="What the fee would earn" aside="targets, not results" />
        <p className="text-slate max-w-[70ch] mb-5">
          If the plan below works, this is what the bounty fee brings in. Only bounties funded by other teams count: a bounty the treasury funds itself moves Xnor’s own
          money, so it is left out.
        </p>
        <div className="overflow-x-auto">
          <table className="w-full text-sm nums max-w-[46rem]">
            <caption className="sr-only">Targets for bounty fees in Xnor’s first 90 days</caption>
            <thead>
              <tr className="text-left text-slate border-b border-rule">
                <th className="py-2 pr-4 font-medium">By</th>
                <th className="py-2 pr-4 font-medium">Bounties funded by others</th>
                <th className="py-2 pr-4 font-medium">Typical bounty</th>
                <th className="py-2 pr-4 font-medium">Funded in all</th>
                <th className="py-2 font-medium">Fees to Xnor ({fee})</th>
              </tr>
            </thead>
            <tbody>
              {targets.map((r) => (
                <tr key={r.by} className="border-b border-rule">
                  <th scope="row" className="py-2 pr-4 text-left font-semibold whitespace-nowrap">
                    {r.by}
                  </th>
                  <td className="py-2 pr-4">{num(r.bounties)}</td>
                  <td className="py-2 pr-4">{num(r.typical)} OKB</td>
                  <td className="py-2 pr-4">{num(r.funded)} OKB</td>
                  <td className="py-2">
                    {r.fees.toLocaleString('en-US', { maximumFractionDigits: 3 })} OKB <span className="text-slate">({usd(wei(r.fees))})</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-4 text-sm text-slate max-w-[70ch]">
          Running Xnor costs little: hosting on a free plan, and the gas helper’s tank, about {FREE_CATCH_OKB.toFixed(7)} OKB for each wrong claim it catches for someone
          with no wallet. Day 90’s fees would pay for about {num(Math.round(lastFees / FREE_CATCH_OKB / 10_000) * 10_000)} of those. Xnor Pro, planned for the third
          month, is not counted. {PRICE_NOTE}
        </p>
      </section>

      <section className="mt-16" aria-labelledby="free">
        <SectionHead id="free" title="Free, always" />
        <dl className="grid sm:grid-cols-2 gap-x-8 gap-y-5">
          {FREE.map(([t, d]) => (
            <div key={t}>
              <dt className="font-semibold">{t}</dt>
              <dd className="text-slate text-[0.95rem] mt-1">{d}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="mt-16" aria-labelledby="back">
        <SectionHead id="back" title="Why people come back" />
        <div className="grid md:grid-cols-2 gap-x-8 gap-y-7">
          {RETENTION.map((r) => (
            <div key={r.title}>
              <h3 className="display text-[1.15rem]">{r.title}</h3>
              <p className="mt-1.5 text-slate text-[0.95rem]">{r.body}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="mt-16" aria-labelledby="gtm">
        <SectionHead id="gtm" title="Who comes first" />
        <div className="grid gap-4 text-[0.98rem] max-w-[70ch]">
          <p>
            <b className="font-semibold">TapeOut’s own designers.</b> X Layer already has{' '}
            {tape.data ? <span className="nums">{num(tape.data.cpus)}</span> : 'hundreds of'} TapeOut processors, and processor 0 alone holds{' '}
            {tape.data ? <span className="nums">{num(tape.data.onZero)}</span> : 'over a hundred'} circuits (read just now). The people who taped them out are the first
            builders and checkers: Xnor pays them for the skill they already have.
          </p>
          <p>
            <b className="font-semibold">X Layer app teams.</b> For each team with logic to put on chain, Xnor writes the first spec with them and seeds its bounty from the
            treasury. The team gets a checked circuit; the market gets a real job.
          </p>
          <p>
            <b className="font-semibold">Learners.</b> Learn needs no wallet and no maths. Students and hackathon teams start there, and the best of them become builders.
          </p>
          <p>
            <b className="font-semibold">Proof in public.</b> Every catch is an X Layer transaction with a link. A weekly post of the claims that broke, and who caught them,
            costs nothing to make and shows the market working.
          </p>
        </div>
      </section>

      <section className="mt-16" aria-labelledby="roadmap">
        <SectionHead id="roadmap" title="The next 90 days" />
        <ol className="grid md:grid-cols-3 gap-8">
          {ROADMAP.map((r, i) => (
            <li key={r.when}>
              <span className="display text-[2.2rem] leading-none text-cobalt nums">{(i + 1) * 30}</span>
              <h3 className="display text-[1.15rem] mt-2">{r.when}</h3>
              <ul className="mt-3 grid gap-2 text-[0.95rem] text-slate list-disc pl-5">
                {r.items.map((it) => (
                  <li key={it}>{it}</li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      </section>

      <div className="mt-16 well p-6 sm:p-8 grid md:grid-cols-[1fr_auto] gap-6 items-center">
        <div>
          <h2 className="display text-[1.35rem]">Have logic that needs checking?</h2>
          <p className="mt-2 text-slate max-w-[60ch]">Write it in the Lab and post it as a spec. Then fund a bounty on its page, and let the builders race.</p>
        </div>
        <Link to="/lab" className="btn btn-primary h-11 px-5">
          Open the Lab
        </Link>
      </div>
    </Page>
  );
}
