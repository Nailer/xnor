import { useEffect, useMemo, useRef, useState } from 'react';
import type { Address } from 'viem';
import { evalRow, isNandCell, loadChip } from '../lib/chain/circuits.ts';
import { bitNames, fromCircuit, fromMapped, type Drawable } from '../lib/drawing.ts';
import { useReducedMotion } from '../lib/hooks.ts';
import { load, rowBits, signals, type Circuit } from '../lib/tap02.ts';
import { compile } from '../lib/xnorlang/index.ts';
import { Schematic } from './Schematic.tsx';
import { Verdict } from './ui.tsx';

interface Props {
  source: string;
  /** The same logic taped out on X Layer, when there is one. */
  chip?: { cpu: Address; id: bigint } | null;
  caption: (onChain: boolean) => string;
}

/**
 * The hero: a real circuit, powered up in a wavefront, then flipping an input every few seconds. Each new input row
 * is also asked of the circuit's own processor on X Layer (a free eth_call), and the two answers are compared.
 */
export function LiveCircuit({ source, chip, caption }: Props) {
  const compiled = useMemo(() => compile(source), [source]);
  const inNames = useMemo(() => bitNames(compiled.inputs), [compiled]);
  const outNames = useMemo(() => bitNames(compiled.outputs), [compiled]);
  const local = useMemo(() => load(compiled.nand, compiled.nIn, compiled.nOut), [compiled]);
  const [chain, setChain] = useState<Circuit | null>(null);
  const [row, setRow] = useState(5);
  const [asked, setAsked] = useState<{ row: number; out: number[] | null } | null>(null);
  const reduced = useReducedMotion();
  const touched = useRef(0);
  // The idle flips stop while the figure is off screen, and whenever the visitor pauses them.
  const figure = useRef<HTMLElement>(null);
  const [inView, setInView] = useState(true);
  const [paused, setPaused] = useState(false);
  // Screen readers hear the status line only once the visitor has flipped an input themselves.
  const [interacted, setInteracted] = useState(false);
  useEffect(() => {
    const el = figure.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([e]) => setInView(e.isIntersecting), { threshold: 0.15 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!chip) return;
    let alive = true;
    loadChip(chip.cpu, chip.id).then(
      (c) => alive && c.nIn === compiled.nIn && c.nOut === compiled.nOut && setChain(c),
      () => {},
    );
    return () => {
      alive = false;
    };
  }, [chip, compiled]);

  const circuit = chain ?? local;
  const net: Drawable = useMemo(
    () => (chain ? fromCircuit(chain, isNandCell, inNames, outNames) : fromMapped(compiled.mapped, inNames, outNames)),
    [chain, compiled, inNames, outNames],
  );
  const bits = rowBits(row, compiled.nIn);
  const values = useMemo(() => signals(circuit, rowBits(row, compiled.nIn)), [circuit, row, compiled.nIn]);
  const outs = values.slice(values.length - compiled.nOut);

  // Idle: flip one input every few seconds, unless the visitor is playing with it, paused it or scrolled away.
  const idle = !reduced && !paused && inView;
  useEffect(() => {
    if (!idle) return;
    const t = setInterval(() => {
      if (document.visibilityState !== 'visible' || Date.now() - touched.current < 9000) return;
      setRow((r) => r ^ (1 << Math.floor(Math.random() * compiled.nIn)));
    }, 3600);
    return () => clearInterval(t);
  }, [idle, compiled.nIn]);

  // Ask X Layer for the same row.
  useEffect(() => {
    if (!chip || !chain) return;
    let alive = true;
    const t = setTimeout(() => {
      evalRow(chip.cpu, chip.id, compiled.nIn, row).then(
        (b) => alive && setAsked({ row, out: Array.from({ length: compiled.nOut }, (_, o) => (b[o >> 3] >> (o & 7)) & 1) }),
        () => alive && setAsked({ row, out: null }),
      );
    }, 220);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [chip, chain, row, compiled.nIn, compiled.nOut]);

  const fresh = asked && asked.row === row ? asked : null;
  const agrees = fresh?.out ? fresh.out.every((v, i) => v === outs[i]) : null;

  return (
    <figure className="m-0" ref={figure}>
      <div className="sheet p-3 sm:p-5">
        <Schematic
          net={net}
          values={values}
          wave
          onToggle={(i) => {
            touched.current = Date.now();
            setInteracted(true);
            setRow((r) => r ^ (1 << i));
          }}
          label={`Schematic of ${net.nodes.length} NAND gates. Inputs ${inNames.map((n, i) => `${n}=${bits[i]}`).join(', ')}; output ${outNames[0]}=${outs[0]}.`}
        />
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-rule pt-3 text-sm" aria-live={interacted ? 'polite' : 'off'}>
          <span className="nums">
            Row {row}: {inNames.map((n, i) => `${n} ${bits[i]}`).join(', ')}
          </span>
          <span className="text-slate">
            answer {outNames.map((n, i) => `${n} ${outs[i]}`).join(', ')}
          </span>
          {!reduced && (
            <button type="button" className="link text-[0.8125rem]" onClick={() => setPaused(!paused)}>
              {paused ? 'Play' : 'Pause'}
            </button>
          )}
          <span className="ml-auto">
            {!chip || !chain ? (
              <span className="caption">Computed in your browser</span>
            ) : agrees === null ? (
              <span className="caption">{fresh ? 'X Layer did not answer' : 'Asking X Layer…'}</span>
            ) : (
              <Verdict equal={agrees} size="sm">
                {`X Layer's processor says ${fresh!.out!.join('')}`}
              </Verdict>
            )}
          </span>
        </div>
      </div>
      <figcaption className="caption mt-2.5">{caption(Boolean(chain))}</figcaption>
    </figure>
  );
}
