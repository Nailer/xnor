import { useSyncExternalStore, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Page } from '../components/Layout.tsx';
import { Addr, BlockLink, CopyButton, Empty, ErrorNote, Loading, SectionHead, TxLink } from '../components/ui.tsx';
import { xnorAbi } from '../lib/chain/abi.ts';
import { CROSS_CHECK, nodeHosts, publicClient } from '../lib/chain/client.ts';
import { deployment, NETWORK_NAME, ON_FORK, ONCHAIN_COPY, REPO_URL, TAPEOUT } from '../lib/chain/config.ts';
import { tapeLabel } from '../lib/chain/names.ts';
import { overview } from '../lib/chain/reads.ts';
import { sentTxs } from '../lib/chain/tx.ts';
import { num, okb } from '../lib/format.ts';
import { useAsync, useBlock } from '../lib/hooks.ts';

const RPC = 'https://rpc.xlayer.tech';

const RULES = ['MAX_IN', 'MAX_OUT', 'EVAL_GAS', 'CATCH_WINDOW', 'DEPOSIT_LOCK', 'MIN_BOUNTY_TIME', 'MAX_BOUNTY_TIME', 'MAX_FEE_BPS'] as const;
type Rule = (typeof RULES)[number];

const days = (s: number) => (s % 86_400 === 0 ? `${s / 86_400} day${s === 86_400 ? '' : 's'}` : `${s / 3600} hour${s === 3600 ? '' : 's'}`);

function ruleText(r: Record<Rule, number>): [string, string][] {
  return [
    ['Answer sheets', `1 to ${r.MAX_IN} inputs (up to ${num(2 ** r.MAX_IN)} rows) and 1 to ${r.MAX_OUT} outputs.`],
    ['Every check', `Runs the circuit’s own processor with exactly ${num(r.EVAL_GAS)} gas. A circuit that needs more, or reverts, counts as wrong.`],
    ['Claims', 'Only a circuit’s owner can claim it, on a processor the TapeOut factory lists. One random row is checked on the spot. There is no limit on claims per spec, so nobody can fill one and keep a smaller circuit out.'],
    ['Deposits', `Locked for ${days(r.DEPOSIT_LOCK)}. A wrong row pays the deposit to the catcher at once; after the lock, the builder may take it back, which ends the claim.`],
    ['Bounties', `Open from ${days(r.MIN_BOUNTY_TIME)} to ${days(r.MAX_BOUNTY_TIME)}, then ${days(r.CATCH_WINDOW)} more to catch mistakes. The smallest standing claim wins; its row is checked again when it is paid.`],
    ['Fee', `Set by the owner, never above ${r.MAX_FEE_BPS / 100}%, and only on bounties.`],
  ];
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-slate">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </>
  );
}

function Command({ what, cmd }: { what: string; cmd: string }) {
  return (
    <li className="grid gap-1.5">
      <span className="text-sm">{what}</span>
      <div className="well px-3 py-2 flex items-center gap-2">
        <code className="mono text-[0.78rem] break-all flex-1">{cmd}</code>
        <CopyButton text={cmd} />
      </div>
    </li>
  );
}

/** Seed order: majority, wrong majority, adult check, then up to two more wrong majorities when the launch had OKB to spare. */
function wrongOnPurpose(circuits: number): string {
  const n = Math.max(1, circuits - 2);
  if (n === 1) return 'One claim is wrong on purpose, so there is something to catch from the first visit.';
  return `${n === 2 ? 'Two' : 'Three'} claims are wrong on purpose, each on a different row, so more than one visitor has a wrong claim to catch.`;
}

export default function Proof() {
  const { block } = useBlock();
  const ov = useAsync(overview, [], { enabled: !!deployment, refreshMs: 15_000 });
  const rules = useAsync(
    async () => {
      const vals = await Promise.all(RULES.map((n) => publicClient.readContract({ address: deployment!.xnor, abi: xnorAbi, functionName: n })));
      return Object.fromEntries(RULES.map((n, i) => [n, Number(vals[i])])) as Record<Rule, number>;
    },
    [],
    { enabled: !!deployment },
  );
  const txs = useSyncExternalStore(sentTxs.subscribe, sentTxs.list);
  const seed = deployment?.seed;
  const x = deployment?.xnor;
  const o = ov.data;

  const commands: { what: string; cmd: string }[] = x
    ? [
        { what: 'How many specs Xnor holds.', cmd: `cast call ${x} "specCount()(uint256)" --rpc-url ${RPC}` },
        { what: 'How many rows Xnor has run through TapeOut’s eval, in every claim, check and payout.', cmd: `cast call ${x} "rowsChecked()(uint256)" --rpc-url ${RPC}` },
        ...(seed
          ? [
              {
                what: `Whether circuit #${seed.circuits[0]} on processor 0 stands as a match for spec #${seed.specs[0]} (true, and its claim number).`,
                cmd: `cast call ${x} "matches(uint256,address,uint256)(bool,uint256)" ${seed.specs[0]} ${TAPEOUT.cpu0} ${seed.circuits[0]} --rpc-url ${RPC}`,
              },
              {
                what: `Ask processor 0 to run circuit #${seed.circuits[0]} on inputs 1, 1, 0 (row 3). The spec wants 0x01.`,
                cmd: `cast call ${TAPEOUT.cpu0} "eval(uint256,bytes)(bytes)" ${seed.circuits[0]} 0x03 --rpc-url ${RPC}`,
              },
              { what: `The answer spec #${seed.specs[0]} wants for row 3.`, cmd: `cast call ${x} "rowOf(uint256,uint256)(bytes)" ${seed.specs[0]} 3 --rpc-url ${RPC}` },
            ]
          : []),
      ]
    : [{ what: 'The NAND cell on processor 0, run on inputs 1 and 1.', cmd: `cast call ${TAPEOUT.cpu0} "eval(uint256,bytes)(bytes)" 105 0x03 --rpc-url ${RPC}` }];

  return (
    <Page>
      <h1 className="display">Proof</h1>
      <p className="lede mt-3">
        Every number in Xnor is read from X Layer while you watch; nothing is stored on a server of ours.{' '}
        {deployment
          ? 'Here are the contracts, the records Xnor’s launch made, the rules the contract enforces, and commands to check each of them yourself.'
          : 'Here are the TapeOut contracts Xnor reads, the nodes it asks, and commands to check each of them yourself.'}
      </p>
      {ON_FORK && <p className="mt-4 well p-3 text-sm">This copy is reading a local fork of X Layer mainnet, so the addresses below are the fork’s.</p>}

      <section className="mt-12" aria-labelledby="contracts">
        <SectionHead id="contracts" title="Contracts" aside={block ? <>block <BlockLink n={block.number} /></> : undefined} />
        <dl className="grid grid-cols-[minmax(0,11rem)_1fr] gap-x-6 gap-y-3 text-sm">
          <Row label="Xnor">{x ? <span className="flex flex-wrap items-center gap-2"><Addr address={x} full /><CopyButton text={x} /></span> : `not on ${NETWORK_NAME} yet`}</Row>
          {deployment && (
            <>
              <Row label="Deployed in">
                block <BlockLink n={deployment.block} />
              </Row>
              <Row label="Deployer">
                <Addr address={deployment.deployer} full />
              </Row>
              <Row label="Treasury (fees)">
                <Addr address={o?.treasury ?? deployment.treasury} full />
              </Row>
              {o && (
                <Row label="Owner">
                  <Addr address={o.owner} full />
                </Row>
              )}
            </>
          )}
          <Row label="TapeOut factory">
            <Addr address={TAPEOUT.factory} full />
          </Row>
          <Row label="Processor 0">
            <Addr address={TAPEOUT.cpu0} full />
          </Row>
          <Row label="NAND cell">
            <Link className="link" to={`/chip/${TAPEOUT.cpu0}/${TAPEOUT.nandCell}`}>
              circuit #{TAPEOUT.nandCell.toString()} on processor 0
            </Link>{' '}
            <span className="mono text-slate">({tapeLabel(TAPEOUT.nandCell, 0)})</span>
            , the one gate every Xnor-compiled circuit is built from
          </Row>
          <Row label="Nodes">
            {nodeHosts().join(', ')}
            {CROSS_CHECK && <span className="text-slate">. Every free row check on a claim asks two different nodes and compares their answers.</span>}
          </Row>
          {ONCHAIN_COPY && <Row label="This copy">Stored on X Layer itself (TapeOut DeWEB). It talks only to X Layer’s own nodes.</Row>}
        </dl>
      </section>

      {deployment && (
        <section className="mt-14" aria-labelledby="totals">
          <SectionHead id="totals" title="Read just now" aside="every 15 seconds" />
          {ov.error != null && !o ? (
            <ErrorNote error={ov.error} retry={ov.reload} />
          ) : !o ? (
            <Loading what="Xnor's totals" />
          ) : (
            <dl className="grid grid-cols-2 sm:grid-cols-4 gap-x-6 gap-y-5 text-sm nums">
              {(
                [
                  ['Specs', num(o.specCount)],
                  ['Claims', num(o.claimCount)],
                  ['Bounties', num(o.bountyCount)],
                  ['Rows run through eval', num(o.rowsChecked)],
                  ['Claims caught', num(o.claimsBroken)],
                  ['Paid to checkers', `${okb(o.paidToCheckers)} OKB`],
                  ['Paid to winners', `${okb(o.paidToWinners)} OKB`],
                  ['Minimum deposit', `${okb(o.minDeposit)} OKB`],
                ] as const
              ).map(([k, v]) => (
                <div key={k}>
                  <dt className="text-slate">{k}</dt>
                  <dd className="display text-[1.35rem] mt-0.5">{v}</dd>
                </div>
              ))}
            </dl>
          )}
        </section>
      )}

      {deployment && (
        <section className="mt-14" aria-labelledby="rules">
          <SectionHead id="rules" title="Rules the contract enforces" aside="read from its constants" />
          {!rules.data ? (
            <Loading what="the rules" />
          ) : (
            <dl className="grid sm:grid-cols-[minmax(0,10rem)_1fr] gap-x-6 gap-y-3 text-sm">
              {ruleText(rules.data).map(([k, v]) => (
                <Row key={k} label={k}>
                  {v}
                </Row>
              ))}
            </dl>
          )}
        </section>
      )}

      {seed && (
        <section className="mt-14" aria-labelledby="launch">
          <SectionHead id="launch" title="Records from Xnor’s launch" />
          <p className="text-sm text-slate mb-4 max-w-[68ch]">
            The launch script posted real specs, taped out real circuits on processor 0, and claimed them with real deposits.{' '}
            {wrongOnPurpose(seed.circuits.length)}
          </p>
          <dl className="grid grid-cols-[minmax(0,8rem)_1fr] gap-x-6 gap-y-3 text-sm">
            <Row label="Circuits">
              {seed.circuits.map((c, i) => (
                <span key={c}>
                  {i > 0 && ', '}
                  <Link className="link mono" to={`/chip/${TAPEOUT.cpu0}/${c}`}>
                    {tapeLabel(c, 0)}
                  </Link>
                </span>
              ))}{' '}
              <span className="text-slate">: TapeOut’s names for circuits on processor 0 of X Layer (area code {TAPEOUT.area})</span>
            </Row>
            <Row label="Specs">
              {seed.specs.map((s, i) => (
                <span key={s}>
                  {i > 0 && ', '}
                  <Link className="link" to={`/spec/${s}`}>
                    #{s}
                  </Link>
                </span>
              ))}
            </Row>
            <Row label="Claims">{[...seed.claims].sort((a, b) => a - b).map((c) => `#${c}`).join(', ')}</Row>
            <Row label="Bounties">{seed.bounties.map((b) => `#${b}`).join(', ')}</Row>
          </dl>
        </section>
      )}

      <section className="mt-14" aria-labelledby="terminal">
        <SectionHead id="terminal" title="Check it from a terminal" aside={<a className="link" href="https://getfoundry.sh" target="_blank" rel="noreferrer">needs Foundry’s cast</a>} />
        <ul className="grid gap-4">
          {commands.map((c) => (
            <Command key={c.cmd} {...c} />
          ))}
        </ul>
      </section>

      <section className="mt-14" aria-labelledby="tests">
        <SectionHead id="tests" title="Tests" />
        <ul className="grid gap-2 text-sm max-w-[70ch]">
          <li>
            <b className="font-semibold">Contract:</b> <span className="mono">forge test</span> in <span className="mono">xnor/contracts</span> runs the unit tests, and
            fork tests that tape out and check real circuits against a copy of X Layer mainnet.
          </li>
          <li>
            <b className="font-semibold">App:</b> <span className="mono">npm test</span> in <span className="mono">xnor/web</span> runs the compiler’s tests and the TAP’s
            own vectors. The vectors also run live on the{' '}
            <Link className="link" to="/tap02">
              conformance page
            </Link>
            .
          </li>
          {REPO_URL && (
            <li>
              <a className="link" href={REPO_URL} target="_blank" rel="noreferrer">
                Source code
              </a>
              , MIT licence.
            </li>
          )}
        </ul>
      </section>

      <section className="mt-14" aria-labelledby="visit">
        <SectionHead id="visit" title="This visit’s transactions" />
        {txs.length === 0 ? (
          <Empty title="None yet">Each transaction you send from this tab, by wallet or by the gas helper, is listed here with its link.</Empty>
        ) : (
          <ul className="grid gap-2 text-sm">
            {txs.map((t) => (
              <li key={t.hash} className="flex flex-wrap gap-x-3">
                <span>{t.what}</span>
                <span className="text-slate">via {t.via}</span>
                <TxLink hash={t.hash} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </Page>
  );
}

