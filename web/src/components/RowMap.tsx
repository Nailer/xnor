import { useEffect, useMemo, useRef, useState } from 'react';
import { useTheme } from '../lib/hooks.ts';

/** What is known about one row of an answer sheet. */
export const ROW = { unknown: 0, equal: 1, differs: 2, asking: 3, failed: 4 } as const;
export type RowState = (typeof ROW)[keyof typeof ROW];

interface Props {
  rows: number;
  states: Uint8Array;
  selected?: number | null;
  onSelect?: (row: number) => void;
  label: string;
  size?: number;
}

interface Cell {
  x: number;
  y: number;
}

/** Full dies of a round wafer cut into a g×g grid (a flat at the bottom, as real wafers have). */
function waferCells(rows: number): { g: number; cells: Cell[] } {
  for (let g = 1; g < 200; g++) {
    const c = g / 2;
    const r2 = (c + 0.08) * (c + 0.08);
    const cells: Cell[] = [];
    for (let y = 0; y < g; y++) {
      if (g > 6 && y === g - 1) continue; // the flat
      for (let x = 0; x < g; x++) {
        const corners = [
          [x, y],
          [x + 1, y],
          [x, y + 1],
          [x + 1, y + 1],
        ];
        if (corners.every(([px, py]) => (px - c) ** 2 + (py - c) ** 2 <= r2)) cells.push({ x, y });
      }
    }
    if (cells.length >= rows) return { g, cells };
  }
  throw new Error('too many rows');
}

const STATE_WORDS = ['not checked yet', 'equal', 'differs', 'being asked', 'did not answer'];

/**
 * The answer sheet as a wafer map: one die per input row, the way chip testers show a wafer's pass/fail bins.
 * Solid blue: X Layer's answer equals the spec. Hatched: it differs. Empty: not asked yet.
 * With `onSelect` it is also a control: the arrow keys move a cursor from row to row, and Enter or Space picks it.
 */
export function RowMap({ rows, states, selected, onSelect, label, size = 300 }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const theme = useTheme();
  const { g, cells } = useMemo(() => waferCells(rows), [rows]);
  const [hover, setHover] = useState<number | null>(null);
  const [cursor, setCursor] = useState<number | null>(null);
  // The latest cursor, so keys pressed faster than a render still move one row each.
  const cursorAt = useRef<number | null>(null);
  const moveTo = (n: number | null) => {
    cursorAt.current = n;
    setCursor(n);
  };
  const describe = (r: number) => `Row ${r}: ${STATE_WORDS[states[r] ?? 0]}`;
  const onKey = (e: React.KeyboardEvent<HTMLCanvasElement>) => {
    const at = cursorAt.current ?? selected ?? 0;
    const move: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1, PageDown: 16, PageUp: -16 };
    let next: number | null = null;
    if (e.key in move) next = Math.min(rows - 1, Math.max(0, at + move[e.key]));
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = rows - 1;
    else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onSelect?.(at);
      return;
    } else return;
    e.preventDefault();
    moveTo(next);
  };

  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    cv.width = size * dpr;
    cv.height = size * dpr;
    const ctx = cv.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const css = getComputedStyle(document.documentElement);
    const v = (n: string) => css.getPropertyValue(n).trim();
    const [rule, cobalt, ink, sheet, slate] = [v('--rule'), v('--cobalt'), v('--ink'), v('--sheet'), v('--slate')];
    ctx.clearRect(0, 0, size, size);

    const pad = 6;
    const R = size / 2 - pad;
    const cx = size / 2;
    const cy = size / 2;
    // Wafer outline with its flat.
    const flat = g > 6 ? Math.asin(Math.min(1, (R - (2 * R) / g) / R)) : Math.PI / 2;
    ctx.beginPath();
    ctx.arc(cx, cy, R, Math.PI / 2 + (Math.PI / 2 - flat), Math.PI / 2 - (Math.PI / 2 - flat) + 2 * Math.PI);
    ctx.closePath();
    ctx.fillStyle = sheet;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = rule;
    ctx.stroke();

    const cell = (2 * R) / g;
    const gap = cell > 10 ? 1.6 : cell > 5 ? 0.8 : 0.4;
    const ox = cx - R;
    const oy = cy - R;
    cells.forEach((c, i) => {
      const x = ox + c.x * cell + gap / 2;
      const y = oy + c.y * cell + gap / 2;
      const s = cell - gap;
      if (i >= rows) {
        ctx.fillStyle = rule;
        ctx.globalAlpha = 0.35;
        ctx.fillRect(x, y, s, s);
        ctx.globalAlpha = 1;
        return;
      }
      const st = states[i] ?? 0;
      if (st === ROW.equal) {
        ctx.fillStyle = cobalt;
        ctx.fillRect(x, y, s, s);
      } else if (st === ROW.differs) {
        ctx.fillStyle = sheet;
        ctx.fillRect(x, y, s, s);
        ctx.save();
        ctx.beginPath();
        ctx.rect(x, y, s, s);
        ctx.clip();
        ctx.strokeStyle = ink;
        ctx.lineWidth = Math.max(1, s / 9);
        const step = Math.max(3, s / 3.5);
        for (let k = -s; k < s * 2; k += step) {
          ctx.beginPath();
          ctx.moveTo(x + k, y + s);
          ctx.lineTo(x + k + s, y);
          ctx.stroke();
        }
        ctx.restore();
        ctx.strokeStyle = ink;
        ctx.lineWidth = Math.max(1, s / 12);
        ctx.strokeRect(x + 0.5, y + 0.5, s - 1, s - 1);
      } else {
        ctx.strokeStyle = st === ROW.asking ? ink : st === ROW.failed ? slate : rule;
        ctx.lineWidth = st === ROW.asking ? 1.5 : 1;
        if (st === ROW.failed) ctx.setLineDash([2, 2]);
        ctx.strokeRect(x + 0.5, y + 0.5, s - 1, s - 1);
        ctx.setLineDash([]);
      }
      if (i === selected || i === hover || i === cursor) {
        ctx.strokeStyle = i === selected ? ink : slate;
        ctx.lineWidth = 2;
        ctx.strokeRect(x - 1.5, y - 1.5, s + 3, s + 3);
      }
      if (cell >= 26) {
        ctx.fillStyle = st === ROW.equal ? sheet : slate;
        ctx.font = `600 ${Math.min(13, cell / 2.6)}px "JetBrains Mono Variable", monospace`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        if (st !== ROW.differs) ctx.fillText(String(i), x + s / 2, y + s / 2 + 0.5);
      }
    });
  }, [rows, states, selected, hover, cursor, size, g, cells, theme]);

  const rowAt = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const scale = size / r.width;
    const px = (e.clientX - r.left) * scale;
    const py = (e.clientY - r.top) * scale;
    const R = size / 2 - 6;
    const cell = (2 * R) / g;
    const x = Math.floor((px - (size / 2 - R)) / cell);
    const y = Math.floor((py - (size / 2 - R)) / cell);
    const i = cells.findIndex((c) => c.x === x && c.y === y);
    return i >= 0 && i < rows ? i : null;
  };

  const counts = useMemo(() => {
    let eq = 0;
    let ne = 0;
    for (let i = 0; i < rows; i++) {
      if (states[i] === ROW.equal) eq++;
      else if (states[i] === ROW.differs) ne++;
    }
    return { eq, ne };
  }, [rows, states]);

  return (
    <div className="flex flex-col items-center gap-2">
      <canvas
        ref={ref}
        style={{ width: '100%', maxWidth: size, aspectRatio: '1 / 1', cursor: onSelect ? 'pointer' : 'default' }}
        {...(onSelect
          ? {
              role: 'slider',
              tabIndex: 0,
              'aria-valuemin': 0,
              'aria-valuemax': rows - 1,
              'aria-valuenow': cursor ?? selected ?? 0,
              'aria-valuetext': describe(cursor ?? selected ?? 0),
              onKeyDown: onKey,
              onFocus: () => moveTo(selected ?? 0),
              onBlur: () => moveTo(null),
            }
          : { role: 'img' })}
        aria-label={`${label.replace(/[.:]\s*$/, '')}: ${rows} rows, ${counts.eq} equal, ${counts.ne} different, ${rows - counts.eq - counts.ne} not checked yet.${onSelect ? ' Arrow keys move between rows; Enter picks one.' : ''}`}
        onMouseMove={(e) => setHover(rowAt(e))}
        onMouseLeave={() => setHover(null)}
        onClick={(e) => {
          const r = rowAt(e);
          if (r !== null) onSelect?.(r);
        }}
      />
      <div className="caption flex flex-wrap justify-center gap-x-4 gap-y-1" aria-hidden>
        <span className="inline-flex items-center gap-1.5">
          <i className="inline-block size-3 rounded-[2px] verdict-eq" />
          {counts.eq.toLocaleString()} equal
        </span>
        <span className="inline-flex items-center gap-1.5">
          <i className="inline-block size-3 rounded-[2px] verdict-ne" />
          {counts.ne.toLocaleString()} differ
        </span>
        <span className="inline-flex items-center gap-1.5">
          <i className="inline-block size-3 rounded-[2px] border border-rule" />
          {(rows - counts.eq - counts.ne).toLocaleString()} not checked
        </span>
        {(cursor ?? hover) !== null && <span className="nums">row {cursor ?? hover}</span>}
      </div>
    </div>
  );
}
