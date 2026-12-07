import { useEffect, useState } from 'react';
import type { Address } from 'viem';
import { rowBytes, rowOutputs, sameBytes } from '../lib/audit.ts';
import { evalRow } from '../lib/chain/circuits.ts';
import { askTwoNodes, CROSS_CHECK, type NodeAnswer } from '../lib/chain/client.ts';
import { HAS_RELAYER } from '../lib/chain/config.ts';
import type { ClaimView } from '../lib/chain/reads.ts';
import { relay, type RelayCheck } from '../lib/chain/relayer.ts';
import { CHECK_GAS, nextTx, useTx, writeXnor } from '../lib/chain/tx.ts';
import { useWallet } from '../lib/chain/wallet.tsx';
import { explain } from '../lib/errors.ts';
import { okb, toAddress } from '../lib/format.ts';
import { outValues, portValues, type Port } from './AnswerSheet.tsx';
import { BlockLink, TxLink, TxStatus, Verdict } from './ui.tsx';

interface Props {
  claim: ClaimView;
  row: number;
  nIn: number;
  nOut: number;
  inputs: Port[];
  outputs: Port[];
  expected: Uint8Array;
  /** The circuit's own answer for every row, computed in the browser. */
  actual: Uint8Array | null;
  onDone: () => void;
}

const fmt = (ports: Port[], vals: number[]) => ports.map((p, i) => `${p.name} ${vals[i]}`).join(', ');

/**
 * Checks one row of a claim: first asked of X Layer for free (two nodes when there are two), then, if the person
 * wants, sent as a `check` transaction. A row that differs breaks the claim and pays its deposit; the gas helper
 * sends only those. A matching row can be recorded on chain with the person's own wallet.
 */
export function RowCheck({ claim, row, nIn, nOut, inputs, outputs, expected, actual, onDone }: Props) {
  const wallet = useWallet();
  const [asked, setAsked] = useState<{ out: Uint8Array; host: string; witness: NodeAnswer<Uint8Array> | null } | null>(null);
  const [asking, setAsking] = useState(false);
  const [askError, setAskError] = useState<string>();
  const [to, setTo] = useState('');
  const [helper, setHelper] = useState<{ busy: boolean; result?: RelayCheck; error?: string; deposit?: bigint; toTank?: boolean }>({ busy: false });
  const [tx, run] = useTx();

  useEffect(() => {
    setAsked(null);
    setAskError(undefined);
    setHelper({ busy: false });
  }, [row, claim.id]);

  const want = rowBytes(expected, row, nOut);
  const wantBits = rowOutputs(expected, row, nOut);
  const browserBits = actual ? rowOutputs(actual, row, nOut) : null;
  const browserWrong = browserBits ? browserBits.some((b, i) => b !== wantBits[i]) : null;
  const chainWrong = asked ? !sameBytes(asked.out, want) : null;
  const wrong = chainWrong ?? browserWrong;
  const chainBits = asked ? Array.from({ length: nOut }, (_, o) => (asked.out[o >> 3] >> (o & 7)) & 1) : null;
  const toAddr = to.trim() ? toAddress(to) : null;
  const toBad = to.trim() !== '' && !toAddr;

  const ask = async () => {
    setAsking(true);
    setAskError(undefined);
    try {
      const [first, second] = await askTwoNodes((client) => evalRow(claim.cpu, claim.circuitId, nIn, row, client));
      if (!first) throw new Error('No X Layer node answered. Check your connection and ask again.');
      setAsked({ out: first.value, host: first.host, witness: second ?? null });
    } catch (e) {
      setAskError(explain(e));
    } finally {
      setAsking(false);
    }
  };

  const viaHelper = async () => {
    const deposit = claim.deposit;
    const toTank = !toAddr;
    setHelper({ busy: true });
    try {
      const result = await relay.check(claim.id, row, toAddr ?? undefined);
      setHelper({ busy: false, result, deposit, toTank });
      onDone();
    } catch (e) {
      setHelper({ busy: false, error: explain(e) });
    }
  };

  const viaWallet = async () => {
    nextTx(wrong ? `Caught claim #${claim.id} at row ${row}` : `Checked row ${row} of claim #${claim.id}`);
    const r = await run(async () => {
      const w = await wallet.ensure();
      return (await writeXnor(w, 'check', [claim.id, BigInt(row), '0x0000000000000000000000000000000000000000' as Address], { gas: CHECK_GAS })).hash;
    });
    if (r) onDone();
  };

  const inVals = portValues(row, inputs);
  const done = helper.result || tx.phase === 'done';
  // A claim caught or withdrawn elsewhere: nothing left to do here.
  if (claim.status !== 'standing' && !done) return null;

  return (
    <div className="mt-4 border-t border-rule pt-4 grid gap-4 text-sm">
      <p>
        <span className="font-semibold nums">Row {row}:</span> {fmt(inputs, inVals)}. The spec wants {fmt(outputs, outValues(wantBits, outputs))}.
        {browserBits && (
          <>
            {' '}
            Computed in your browser, this circuit answers {fmt(outputs, outValues(browserBits, outputs))}
            {browserWrong ? ', which differs.' : ', which is equal.'}
          </>
        )}
      </p>

      <div>
        <p className="font-semibold">1. Ask X Layer first. It is free.</p>
        <p className="caption mt-0.5">The circuit’s own processor runs the row (an eth_call). Nothing is sent and nothing is spent.</p>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <button type="button" className="btn btn-quiet btn-sm" onClick={ask} disabled={asking}>
            {asking ? 'Asking…' : asked ? 'Ask again' : 'Ask the processor'}
          </button>
          {chainBits && (
            <span className="flex flex-wrap items-center gap-2">
              <Verdict equal={!chainWrong} size="sm">
                X Layer says {fmt(outputs, outValues(chainBits, outputs))}
              </Verdict>
              {asked && (
                <span className="caption">
                  {!CROSS_CHECK || asked.witness === null
                    ? `Answered by ${asked.host}.${CROSS_CHECK ? ' No second node answered, so this answer is not cross-checked.' : ''}`
                    : sameBytes(asked.witness.value, asked.out)
                      ? `Answered by ${asked.host} and ${asked.witness.host}: the same answer.`
                      : `${asked.host} and ${asked.witness.host} gave different answers: do not trust either.`}
                </span>
              )}
            </span>
          )}
          {askError && <span className="caption">{askError}</span>}
        </div>
      </div>

      {!done && (
        <div>
          <p className="font-semibold">{wrong ? '2. Catch it on X Layer.' : '2. Record this check on X Layer (optional).'}</p>
          <p className="caption mt-0.5">
            {wrong
              ? `Xnor's contract runs the row itself. Because the answer differs, the claim breaks and its ${okb(claim.deposit)} OKB deposit is paid out in the same transaction.`
              : 'Xnor’s contract runs the row itself and counts it. The claim keeps standing; nothing is paid.'}
          </p>
          <div className="mt-3 grid md:grid-cols-2 gap-3">
            {HAS_RELAYER && wrong === false && (
              <div className="well p-3.5 grid gap-2 content-start">
                <span className="font-medium">No wallet?</span>
                <span className="caption">
                  Nothing to catch here: this row is equal, and asking X Layer above was free. The gas helper only pays for checks that catch a wrong row, so recording an
                  equal row on chain needs a wallet.
                </span>
              </div>
            )}
            {HAS_RELAYER && wrong !== false && (
              <div className="well p-3.5 grid gap-2 content-start">
                <span className="font-medium">No wallet: the gas helper sends it</span>
                {wrong && (
                  <label className="grid gap-1">
                    <span className="caption">Send the deposit to (optional)</span>
                    <input className="field mono text-[0.8rem]" placeholder="0x… your address" value={to} onChange={(e) => setTo(e.target.value)} spellCheck={false} aria-invalid={toBad} />
                    <span className="caption">{toBad ? 'That is not a valid address.' : 'Left empty, it refills the gas helper’s tank for the next person.'}</span>
                  </label>
                )}
                <button type="button" className="btn btn-primary btn-sm justify-self-start" onClick={viaHelper} disabled={helper.busy || toBad}>
                  {helper.busy ? 'Sending…' : 'Catch it for free'}
                </button>
                {wrong === null && <span className="caption">Ask X Layer first to know whether this row catches the claim. The gas helper sends only checks that do.</span>}
                {helper.error && <span className="caption">{helper.error}</span>}
              </div>
            )}
            <div className="well p-3.5 grid gap-2 content-start">
              <span className="font-medium">With your wallet</span>
              <span className="caption">{wrong ? 'The deposit comes to your wallet. You pay a little gas.' : 'You pay a little gas.'}</span>
              <button type="button" className={`btn btn-sm justify-self-start ${HAS_RELAYER && wrong !== false ? 'btn-quiet' : 'btn-primary'}`} onClick={viaWallet} disabled={tx.phase === 'wallet' || tx.phase === 'pending'}>
                {wrong ? 'Catch it with my wallet' : 'Check it with my wallet'}
              </button>
              <TxStatus state={tx} />
            </div>
          </div>
        </div>
      )}

      {helper.result && helper.result.pending && (
        <div className="well p-4" role="status">
          <p className="font-semibold">Sent. X Layer has not confirmed it yet.</p>
          <p className="mt-2">
            The gas helper sent the check for row {row}, transaction <TxLink hash={helper.result.hash} />. Open it to follow it; this page updates by itself once it lands.
          </p>
        </div>
      )}
      {helper.result && !helper.result.pending && (
        <div className="well p-4" role="status">
          <Verdict equal={false}>Caught: the claim is broken</Verdict>
          <p className="mt-2">
            {helper.toTank
              ? `Claim #${claim.id} is broken. Its ${okb(helper.deposit ?? 0n)} OKB deposit went back into the gas helper’s tank, so the next person catches for free.`
              : `Claim #${claim.id} is broken. Its ${okb(helper.deposit ?? 0n)} OKB deposit went to `}
            {!helper.toTank && helper.result.paidTo && (
              <>
                <span className="mono break-all">{helper.result.paidTo}</span>.
              </>
            )}{' '}
            {helper.result.block && (
              <>
                In block <BlockLink n={BigInt(helper.result.block)} />,{' '}
              </>
            )}
            transaction <TxLink hash={helper.result.hash} />, sent by the gas helper.
          </p>
        </div>
      )}
      {tx.phase === 'done' && <TxStatus state={tx} done={wrong ? `Caught. The deposit was paid to your wallet.` : 'Checked and counted.'} />}
    </div>
  );
}
