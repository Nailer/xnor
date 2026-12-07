import { Link } from 'react-router-dom';
import { LiveCircuit } from '../components/LiveCircuit.tsx';
import { ErrorNote, SectionHead, Skeleton, Stat, Verdict } from '../components/ui.tsx';
import { newestId } from '../lib/chain/circuits.ts';
import { publicClient } from '../lib/chain/client.ts';
import { deployment, TAPEOUT } from '../lib/chain/config.ts';
import { factoryAbi } from '../lib/chain/abi.ts';
import { overview } from '../lib/chain/reads.ts';
import { num, okb, PRICE_NOTE, usd } from '../lib/format.ts';
import { useAsync } from '../lib/hooks.ts';
import { marketScan } from '../lib/market.ts';
import demo from '../lib/specs/demo.json';

const MAJORITY = demo.specs[0].source;

const STEPS = [
  {
    title: 'Write the answers',
    body: 'Say what the logic must do, in plain words like “yes when at least two say yes”. Xnor turns it into an answer sheet with one right answer per input, and stores it on X Layer as a spec.',
  },
  {
    title: 'Build the circuit',
    body: 'Anyone tapes out a TapeOut circuit, from Xnor’s compiler or by hand, and claims it matches the spec. The claim is backed by a small deposit.',
  },
  {
    title: 'Catch mistakes',
    body: 'Anyone can run any row through the circuit’s own processor on X Layer. One wrong answer breaks the claim, and the deposit goes to whoever found it.',
  },
  {
    title: 'Pay the smallest',
    body: 'When a bounty closes and the catch window ends, the claim with the fewest gates that is still standing is paid. Apps can ask Xnor whether a circuit matches before they trust it.',
  },
];

const WHO = [
  {
    title: 'App teams',
    body: 'Need an age gate, a vote rule or a game rule they can trust on chain? Post the answers with a bounty, and get a circuit with a public promise that anyone can check.',
  },
  {
    title: 'Circuit designers and miners',
    body: 'Win bounties by taping out the smallest correct circuit. Fewer gates is the same skill TapeOut miners and proof-of-design contests reward.',
  },
  {
    title: 'Checkers',
    body: 'Xnor finds wrong claims for you, in your browser. Run the bad row on chain, with or without a wallet, and the deposit is yours.',
  },
];

function Market() {
  const m = useAsync(() => marketScan(8), [], { enabled: !!deployment, refreshMs: 30_000 });
  if (!deployment) return null;
  if (m.error && !m.data) return <ErrorNote error={m.error} retry={m.reload} />;
  if (!m.data)
    return (
      <div className="grid gap-3">
        <Skeleton className="h-20" />
        <Skeleton className="h-16" />
        <Skeleton className="h-16" />
      </div>
    );
  const { specs, wrong } = m.data;
  return (
    <div className="grid gap-6">
      {wrong.map((w) => (
        <Link
          key={w.claim.id.toString()}
          to={`/spec/${w.spec.id}?catch=${w.claim.id}`}
          className="block sheet p-5 sm:p-6 hover:border-ink transition-colors"
          aria-label={`Claim ${w.claim.id} on ${w.spec.name} is wrong at row ${w.row}. Catch it.`}
        >
          <div className="flex flex-wrap items-center gap-3">
            <Verdict equal={false}>Wrong at row {w.row}</Verdict>
            <span className="caption">found in your browser just now</span>
          </div>
          <p className="display text-[1.35rem] mt-3 leading-snug">
            Claim #{w.claim.id.toString()} says circuit #{w.claim.circuitId.toString()} answers “{w.spec.name}” correctly. It doesn’t.
          </p>
          <p className="mt-2 text-slate text-[0.95rem]">
            {w.spec.best?.id === w.claim.id && w.spec.openReward > 0n && `Its ${w.claim.gates} gates make it the smallest claim standing, so it leads the open bounty. `}
            Run row {w.row} on X Layer and its {okb(w.claim.deposit)} OKB deposit is yours. No wallet needed.
          </p>
          <span className="btn btn-primary mt-4">Catch it</span>
        </Link>
      ))}
      <div className="sheet divide-y divide-[var(--rule)]">
        {specs.length === 0 && <p className="p-5 text-sm text-slate">No specs yet. Write the first one in the Lab.</p>}
        {specs.map((s) => (
          <Link key={s.id.toString()} to={`/spec/${s.id}`} className="grid grid-cols-[1fr_auto] sm:grid-cols-[1fr_7rem_7rem_8rem] items-center gap-x-4 gap-y-1 p-4 sm:px-5 hover:bg-sheet-2 transition-colors">
            <span className="min-w-0">
              <span className="font-semibold">{s.name}</span>
              <span className="caption block">
                Spec #{s.id.toString()}, {s.nIn} in, {s.nOut} out
              </span>
            </span>
            <span className="text-sm nums hidden sm:block">
              {s.standing} standing
              <span className="caption block">{s.broken ? `${s.broken} caught` : 'none caught'}</span>
            </span>
            <span className="text-sm nums hidden sm:block">
              {s.best ? `${s.best.gates} gates` : 'no claim yet'}
              <span className="caption block">smallest standing</span>
            </span>
            <span className="text-sm nums text-right">
              {s.openReward > 0n ? `${okb(s.openReward)} OKB` : 'no bounty'}
              <span className="caption block">{s.openReward > 0n ? `about ${usd(s.openReward)}` : 'add one'}</span>
            </span>
          </Link>
        ))}
      </div>
      {specs.some((s) => s.openReward > 0n) && <p className="caption -mt-3">{PRICE_NOTE}</p>}
    </div>
  );
}

function Numbers() {
  const ov = useAsync(overview, [], { enabled: !!deployment, refreshMs: 30_000 });
  const tape = useAsync(
    async () => {
      const [cpus, onZero] = await Promise.all([publicClient.readContract({ address: TAPEOUT.factory, abi: factoryAbi, functionName: 'cpuCount' }), newestId(TAPEOUT.cpu0)]);
      return { cpus, onZero };
    },
    [],
    { refreshMs: 60_000 },
  );
  const o = ov.data;
  const dash = <Skeleton className="h-8 w-16" />;
  // Market numbers only exist once Xnor's contract does; TapeOut's own numbers are live either way.
  return (
    <div className={`grid grid-cols-2 gap-x-6 gap-y-8 py-2 ${deployment ? 'lg:grid-cols-5' : 'max-w-[36rem]'}`}>
      {deployment && (
        <>
          <Stat value={o ? num(o.rowsChecked) : dash} label="rows run through eval by Xnor" />
          <Stat value={o ? num(o.claimsBroken) : dash} label="wrong claims caught" />
          <Stat value={o ? okb(o.paidToCheckers) : dash} label="OKB paid to checkers" />
        </>
      )}
      <Stat value={tape.data ? num(tape.data.cpus) : dash} label="TapeOut processors on X Layer" />
      <Stat value={tape.data ? num(tape.data.onZero) : dash} label="circuits on processor 0" />
    </div>
  );
}

export function Home() {
  const seedChip = deployment?.seed ? { cpu: TAPEOUT.cpu0, id: BigInt(deployment.seed.circuits[0]) } : null;
  return (
    <>
      <section className="mx-auto max-w-[1240px] px-4 sm:px-6 pt-10 sm:pt-16 lg:pt-20 grid lg:grid-cols-[1fr_1.08fr] gap-10 lg:gap-14 items-center">
        <div>
          <h1 className="display">Every answer, checked on X{'\u00a0'}Layer.</h1>
          <p className="lede mt-5">
            Xnor holds TapeOut circuits to the answer sheet they promise. Builders back each claim with a deposit. Anyone can run any row through the circuit’s own
            processor, and a wrong answer pays whoever found it. When a bounty closes, the smallest circuit still standing wins.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Link to="/lab" className="btn btn-primary h-11 px-5 text-base">
              Open the Lab
            </Link>
            <Link to={deployment ? '/specs' : '/circuits'} className="btn btn-quiet h-11 px-5 text-base">
              {deployment ? 'See the bounties' : 'Browse X Layer circuits'}
            </Link>
          </div>
          <p className="caption mt-3">
            {deployment ? 'No wallet or sign-up needed to compile, check, or catch a wrong claim.' : 'No wallet or sign-up needed to compile logic or check any TapeOut circuit on X Layer.'}
          </p>
        </div>
        <LiveCircuit
          source={MAJORITY}
          chip={seedChip}
          caption={(onChain) =>
            onChain
              ? `Figure 1. Majority of three: circuit #${seedChip!.id} on TapeOut processor 0, six NAND gates, read from X Layer. Click an input to flip it. Yellow wires carry a 1.`
              : 'Figure 1. Majority of three, six NAND gates, compiled in your browser. Click an input to flip it. Yellow wires carry a 1.'
          }
        />
      </section>

      <section className="mx-auto max-w-[1240px] px-4 sm:px-6 mt-16 sm:mt-24">
        <Numbers />
      </section>

      {deployment && (
        <section className="mx-auto max-w-[1240px] px-4 sm:px-6 mt-16 sm:mt-20" aria-labelledby="market">
          <SectionHead
            id="market"
            title="On X Layer now"
            aside={
              <Link className="link" to="/specs">
                All specs
              </Link>
            }
          />
          <Market />
        </section>
      )}

      <section className="mx-auto max-w-[1240px] px-4 sm:px-6 mt-16 sm:mt-24" aria-labelledby="how">
        <SectionHead id="how" title="How it works" />
        <ol className="grid sm:grid-cols-2 lg:grid-cols-4 gap-x-8 gap-y-10">
          {STEPS.map((s, i) => (
            <li key={s.title}>
              <span className="display text-[2.6rem] leading-none text-cobalt nums">{i + 1}</span>
              <h3 className="display text-[1.2rem] mt-3">{s.title}</h3>
              <p className="mt-2 text-[0.95rem] text-slate">{s.body}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="mx-auto max-w-[1240px] px-4 sm:px-6 mt-16 sm:mt-24" aria-labelledby="who">
        <SectionHead id="who" title="Who it is for" />
        <div className="grid md:grid-cols-3 gap-8">
          {WHO.map((w) => (
            <div key={w.title}>
              <h3 className="display text-[1.2rem]">{w.title}</h3>
              <p className="mt-2 text-[0.95rem] text-slate">{w.body}</p>
            </div>
          ))}
        </div>
        <div className="mt-12 well p-6 sm:p-8 grid md:grid-cols-[1fr_auto] gap-6 items-center">
          <div>
            <h3 className="display text-[1.35rem]">New to circuits?</h3>
            <p className="mt-2 text-slate max-w-[60ch]">Learn starts from a single switch and ends with you catching a wrong claim. It takes about ten minutes, and no maths.</p>
          </div>
          <Link to="/learn" className="btn btn-quiet h-11 px-5">
            Start learning
          </Link>
        </div>
      </section>
    </>
  );
}
