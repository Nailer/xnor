import { useEffect, useMemo, useRef, useState } from 'react';
import type { Address } from 'viem';
import { rowBytes, sameBytes } from '../lib/audit.ts';
import { evalRows, rowsToAsk } from '../lib/chain/circuits.ts';
import { ROW, RowMap } from './RowMap.tsx';
import { Verdict } from './ui.tsx';

interface Props {
  /** The answers to hold the circuit to, packed like a spec (one row after another). */
  table: Uint8Array;
  nIn: number;
  nOut: number;
  cpu: Address;
  id: bigint;
  /** How to name the circuit in the text, e.g. "circuit #131". */
  label: string;
  /** What the answers are, for the verdict: "your source", "the browser's answers". */
  against: string;
  onSelect?: (row: number) => void;
  selected?: number;
}

/**
 * Asks a circuit's own processor on X Layer for every row (or an even sample of a big table), a few at a time, and
 * marks each die of the wafer as it answers. Free: every row is a read-only eth_call.
 */
export function ChainCheck({ table, nIn, nOut, cpu, id, label, against, onSelect, selected }: Props) {
  const [states, setStates] = useState<Uint8Array>(() => new Uint8Array(2 ** nIn));
  const [phase, setPhase] = useState<'idle' | 'running' | 'done'>('idle');
  const [asked, setAsked] = useState(0);
  const rows = useMemo(() => rowsToAsk(nIn), [nIn]);
  const all = rows.length === 2 ** nIn;
  // A run belongs to one circuit: a new circuit, or leaving the page, stops it, so its answers never land on another map.
  const running = useRef<AbortController | null>(null);

  useEffect(() => {
    running.current?.abort();
    running.current = null;
    setStates(new Uint8Array(2 ** nIn));
    setPhase('idle');
    setAsked(0);
  }, [table, nIn, nOut, cpu, id]);
  useEffect(() => () => running.current?.abort(), []);

  const run = async () => {
    running.current?.abort();
    const ctl = new AbortController();
    running.current = ctl;
    const s = new Uint8Array(2 ** nIn);
    for (const r of rows) s[r] = ROW.asking;
    setStates(s.slice());
    setPhase('running');
    let n = 0;
    await evalRows(
      cpu,
      id,
      nIn,
      rows,
      (row, out) => {
        s[row] = out === null ? ROW.failed : sameBytes(out, rowBytes(table, row, nOut)) ? ROW.equal : ROW.differs;
        n++;
        if (n % 4 === 0 || n === rows.length) {
          setStates(s.slice());
          setAsked(n);
        }
      },
      { signal: ctl.signal },
    );
    if (ctl.signal.aborted) return;
    running.current = null;
    setStates(s.slice());
    setAsked(n);
    setPhase('done');
  };

  const differ = states.reduce((t, x) => t + (x === ROW.differs ? 1 : 0), 0);
  const failed = states.reduce((t, x) => t + (x === ROW.failed ? 1 : 0), 0);
  const label2 = all ? 'Ask X Layer about every row' : `Ask X Layer about ${rows.length} rows`;

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="btn btn-primary btn-sm" onClick={run} disabled={phase === 'running'}>
          {phase === 'running' ? `Asking X Layer… ${asked} of ${rows.length}` : phase === 'done' ? 'Ask again' : label2}
        </button>
        <span className="caption">
          Free: each row is a read-only call to {label}
          {all ? '.' : `, spread evenly over all ${(2 ** nIn).toLocaleString()} rows.`}
        </span>
      </div>
      {phase !== 'idle' && <RowMap rows={2 ** nIn} states={states} label={`X Layer's answers for ${label}`} size={260} onSelect={onSelect} selected={selected} />}
      {phase === 'done' && (
        <div aria-live="polite">
          {differ === 0 && failed === 0 ? (
            <Verdict equal>{all ? `All ${rows.length.toLocaleString()} rows equal on X Layer` : `${rows.length} sampled rows equal on X Layer`}</Verdict>
          ) : (
            <Verdict equal={false}>
              {differ ? `${differ} row${differ === 1 ? '' : 's'} differ from ${against}` : ''}
              {differ && failed ? ', ' : ''}
              {failed ? `${failed} did not answer` : ''}
            </Verdict>
          )}
        </div>
      )}
    </div>
  );
}
