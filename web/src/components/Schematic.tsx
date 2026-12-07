import { useEffect, useMemo, useState } from 'react';
import { layout, MAX_DRAWN, type Drawable } from '../lib/drawing.ts';
import { useReducedMotion } from '../lib/hooks.ts';

interface Props {
  net: Drawable;
  /** Value of every signal (0/1), or undefined while there is nothing to show. */
  values?: number[];
  /** Power up in a wavefront from the inputs to the outputs when first shown. */
  wave?: boolean;
  onToggle?: (input: number) => void;
  /** Outputs whose value differs from the answer sheet. */
  wrongOutputs?: boolean[];
  label: string;
  className?: string;
}

/** A live schematic. Yellow wires are HIGH (1); grey wires are LOW (0). */
export function Schematic({ net, values, wave, onToggle, wrongOutputs, label, className = '' }: Props) {
  const reduced = useReducedMotion();
  const lay = useMemo(() => (net.nodes.length <= MAX_DRAWN ? layout(net) : null), [net]);
  const [powered, setPowered] = useState(!wave || reduced);
  const [waving, setWaving] = useState(Boolean(wave) && !reduced);

  useEffect(() => {
    if (!wave || reduced) return;
    // Two frames: let the unpowered drawing paint, then switch on so every wire transitions with its delay.
    let r2 = 0;
    const r1 = requestAnimationFrame(() => {
      r2 = requestAnimationFrame(() => setPowered(true));
    });
    const done = setTimeout(() => setWaving(false), 600 + (lay?.maxLevel ?? 6) * 150 + 400);
    return () => {
      cancelAnimationFrame(r1);
      cancelAnimationFrame(r2);
      clearTimeout(done);
    };
  }, [wave, reduced, lay?.maxLevel]);

  if (!lay) {
    return (
      <div className={`well grid place-items-center p-8 text-center caption ${className}`}>
        {net.nodes.length.toLocaleString()} gates are too many to draw clearly. The answer sheet below still checks every row.
      </div>
    );
  }

  const on = (sig: number) => (sig === 1 ? true : sig === 0 ? false : values ? values[sig] === 1 : false);
  const live = powered && values !== undefined;

  return (
    <svg
      viewBox={`0 0 ${lay.width} ${lay.height}`}
      className={`block w-full h-auto ${live ? '' : 'unpowered'} ${waving ? 'wave' : ''} ${className}`}
      role="img"
      aria-label={label}
    >
      <g>
        {lay.wires.map((w, i) => (
          <path key={i} d={w.d} className={`wire ${live && on(w.sig) ? 'on' : ''}`} style={{ ['--d' as string]: w.level }} />
        ))}
      </g>
      {lay.ties.map((t, i) => (
        <text key={i} x={t.x} y={t.y + 3.5} textAnchor="end" className="fill-slate" fontSize="10" fontFamily="var(--font-mono)">
          {t.v}
        </text>
      ))}
      {lay.nodes.map((n, i) =>
        n.kind === 'nand' ? (
          <g key={i}>
            <path className="gate-body" d={`M${n.x} ${n.y}h${n.w - n.h / 2}a${n.h / 2} ${n.h / 2} 0 0 1 0 ${n.h}h${-(n.w - n.h / 2)}z`} />
            <circle className="gate-body" cx={n.x + n.w + 3.4} cy={n.y + n.h / 2} r={3.2} />
          </g>
        ) : (
          <g key={i}>
            <rect className="gate-body" x={n.x} y={n.y} width={n.w} height={n.h} rx={4} />
            <text x={n.x + n.w / 2} y={n.y + n.h / 2 + 3.5} textAnchor="middle" fontSize="9.5" className="fill-ink" fontFamily="var(--font-mono)">
              {n.kind === 'latch' ? 'L' : n.label}
            </text>
          </g>
        ),
      )}
      {lay.inputs.map((t, i) => {
        const hi = live && on(t.sig);
        return (
          <g
            key={t.sig}
            role={onToggle ? 'button' : undefined}
            tabIndex={onToggle ? 0 : undefined}
            aria-label={onToggle ? `Input ${t.name} is ${hi ? 1 : 0}. Flip it.` : undefined}
            aria-pressed={onToggle ? hi : undefined}
            onClick={onToggle ? () => onToggle(i) : undefined}
            onKeyDown={
              onToggle
                ? (e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onToggle(i);
                    }
                  }
                : undefined
            }
            className={onToggle ? 'cursor-pointer' : ''}
          >
            <rect x={t.x - 46} y={t.y - 11} width={46} height={22} rx={6} fill="transparent" />
            <text x={t.x - 24} y={t.y + 4} textAnchor="end" fontSize="11.5" className="fill-ink" fontFamily="var(--font-sans)" fontWeight={560}>
              {t.name}
            </text>
            <rect x={t.x - 20} y={t.y - 9} width={18} height={18} rx={4} fill={hi ? 'var(--signal)' : 'var(--sheet)'} stroke={hi ? 'var(--signal)' : 'var(--rule)'} />
            <text x={t.x - 11} y={t.y + 4} textAnchor="middle" fontSize="11" fontWeight={650} fill={hi ? '#11161d' : 'var(--slate)'} fontFamily="var(--font-mono)">
              {live ? (hi ? 1 : 0) : '·'}
            </text>
            <circle className={`pin-dot ${hi ? 'on' : ''}`} cx={t.x} cy={t.y} r={2.6} style={{ ['--d' as string]: 0 }} />
          </g>
        );
      })}
      {lay.outputs.map((t, k) => {
        const hi = live && on(t.sig);
        const wrong = wrongOutputs?.[k];
        return (
          <g key={k}>
            <circle className={`pin-dot ${hi ? 'on' : ''}`} cx={t.x} cy={t.y} r={2.6} style={{ ['--d' as string]: lay.levelOf[t.sig] ?? 0 }} />
            <rect
              x={t.x + 4}
              y={t.y - 9}
              width={18}
              height={18}
              rx={4}
              fill={hi ? 'var(--signal)' : 'var(--sheet)'}
              stroke={wrong ? 'var(--ink)' : hi ? 'var(--signal)' : 'var(--rule)'}
              strokeWidth={wrong ? 1.6 : 1}
              strokeDasharray={wrong ? '3 2' : undefined}
            />
            <text x={t.x + 13} y={t.y + 4} textAnchor="middle" fontSize="11" fontWeight={650} fill={hi ? '#11161d' : 'var(--slate)'} fontFamily="var(--font-mono)">
              {live ? (hi ? 1 : 0) : '·'}
            </text>
            <text x={t.x + 27} y={t.y + 4} fontSize="11.5" className="fill-ink" fontFamily="var(--font-sans)" fontWeight={560}>
              {t.name}
              {wrong ? ' ≠' : ''}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
