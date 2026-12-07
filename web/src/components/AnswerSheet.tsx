import { useEffect, useMemo, useState } from 'react';
import { rowOutputs } from '../lib/audit.ts';
import { ROW, RowMap } from './RowMap.tsx';
import { Bit } from './ui.tsx';

export interface Port {
  name: string;
  width: number;
}

/** Splits row `row` into the value of each input port (input bit i is bit i of the row). */
export function portValues(row: number, ports: Port[]): number[] {
  let shift = 0;
  return ports.map((p) => {
    const v = Math.floor(row / 2 ** shift) % 2 ** p.width;
    shift += p.width;
    return v;
  });
}

export function outValues(bits: number[], ports: Port[]): number[] {
  let shift = 0;
  return ports.map((p) => {
    let v = 0;
    for (let i = 0; i < p.width; i++) v += (bits[shift + i] ?? 0) * 2 ** i;
    shift += p.width;
    return v;
  });
}

/** Generic ports when the source is unknown: one bit each. */
export const plainPorts = (n: number, prefix: string): Port[] => Array.from({ length: n }, (_, i) => ({ name: `${prefix}${i}`, width: 1 }));

function PortValue({ value, width }: { value: number; width: number }) {
  if (width === 1) return <Bit v={value} />;
  return (
    <span className="nums mono text-[0.8rem]" title={value.toString(2).padStart(width, '0')}>
      {value}
    </span>
  );
}

interface Props {
  nIn: number;
  nOut: number;
  inputs: Port[];
  outputs: Port[];
  /** The spec's answers. */
  expected: Uint8Array;
  /** A circuit's answers, to compare (computed in the browser). */
  actual?: Uint8Array | null;
  /** Per-row verdicts from X Layer, when asked (overrides the browser's comparison in the map). */
  chain?: Uint8Array | null;
  selected: number;
  onSelect: (row: number) => void;
  mapLabel: string;
}

const PAGE = 32;

/** The answer sheet: a wafer map of verdicts, the selected row in detail, and the rows as a table. */
export function AnswerSheet({ nIn, nOut, inputs, outputs, expected, actual, chain, selected, onSelect, mapLabel }: Props) {
  const rows = 2 ** nIn;
  const [page, setPage] = useState(() => Math.floor(selected / PAGE));
  // Follow a row chosen anywhere (the wafer, the page's first wrong row), so the table shows it.
  useEffect(() => setPage(Math.floor(selected / PAGE)), [selected]);
  const states = useMemo(() => {
    const s = new Uint8Array(rows);
    if (chain) return chain;
    if (!actual) return s;
    const rb = (nOut + 7) >> 3;
    for (let r = 0; r < rows; r++) {
      let eq = true;
      for (let k = 0; k < rb; k++) if (expected[r * rb + k] !== actual[r * rb + k]) eq = false;
      s[r] = eq ? ROW.equal : ROW.differs;
    }
    return s;
  }, [rows, chain, actual, expected, nOut]);

  const want = rowOutputs(expected, selected, nOut);
  const got = actual ? rowOutputs(actual, selected, nOut) : null;
  const inVals = portValues(selected, inputs);
  const wantVals = outValues(want, outputs);
  const gotVals = got ? outValues(got, outputs) : null;
  const pages = Math.ceil(rows / PAGE);
  const shown = Array.from({ length: Math.min(PAGE, rows - page * PAGE) }, (_, i) => page * PAGE + i);
  const select = (r: number) => {
    onSelect(r);
    setPage(Math.floor(r / PAGE));
  };

  return (
    <div className="grid gap-6">
      {(actual || chain) && <RowMap rows={rows} states={states} selected={selected} onSelect={select} label={mapLabel} />}

      <div className="well p-4" aria-live="polite">
        <div className="flex items-center justify-between gap-2">
          <span className="font-semibold nums">Row {selected}</span>
          <span className="flex gap-1">
            <button type="button" className="btn btn-quiet btn-sm" onClick={() => select((selected - 1 + rows) % rows)} aria-label="Previous row">
              ‹
            </button>
            <button type="button" className="btn btn-quiet btn-sm" onClick={() => select((selected + 1) % rows)} aria-label="Next row">
              ›
            </button>
          </span>
        </div>
        <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm items-center">
          {inputs.map((p, i) => (
            <div key={p.name} className="contents">
              <dt className="text-slate">{p.name}</dt>
              <dd>
                <PortValue value={inVals[i]} width={p.width} />
              </dd>
            </div>
          ))}
          {outputs.map((p, i) => (
            <div key={p.name} className="contents">
              <dt className="text-slate">{p.name}, wanted</dt>
              <dd>
                <PortValue value={wantVals[i]} width={p.width} />
              </dd>
              {gotVals && (
                <>
                  <dt className="text-slate">{p.name}, circuit</dt>
                  <dd className="flex items-center gap-2">
                    <PortValue value={gotVals[i]} width={p.width} />
                    {gotVals[i] !== wantVals[i] && <span className="verdict-ne rounded px-1.5 text-xs font-semibold">≠ differs</span>}
                  </dd>
                </>
              )}
            </div>
          ))}
        </dl>
      </div>

      <div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm nums">
            <caption className="sr-only">Answer sheet rows {shown[0]} to {shown[shown.length - 1]}</caption>
            <thead>
              <tr className="text-left text-slate border-b border-rule">
                <th className="py-1.5 pr-3 font-medium">Row</th>
                {inputs.map((p) => (
                  <th key={p.name} className="py-1.5 pr-3 font-medium">
                    {p.name}
                  </th>
                ))}
                {outputs.map((p) => (
                  <th key={p.name} className="py-1.5 pr-3 font-medium">
                    {p.name}
                  </th>
                ))}
                {actual && <th className="py-1.5 font-medium">Circuit</th>}
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => {
                const iv = portValues(r, inputs);
                const ov = outValues(rowOutputs(expected, r, nOut), outputs);
                const diff = states[r] === ROW.differs;
                return (
                  <tr
                    key={r}
                    className={`border-b border-rule cursor-pointer ${r === selected ? 'bg-cobalt-soft' : 'hover:bg-sheet-2'} ${diff ? 'hatch' : ''}`}
                    onClick={() => select(r)}
                  >
                    <td className="py-1 pr-3">
                      <button type="button" className="link nums" onClick={(e) => (e.stopPropagation(), select(r))} aria-label={`Show row ${r}`} aria-current={r === selected ? 'true' : undefined}>
                        {r}
                      </button>
                    </td>
                    {inputs.map((p, i) => (
                      <td key={p.name} className="py-1 pr-3">
                        <PortValue value={iv[i]} width={p.width} />
                      </td>
                    ))}
                    {outputs.map((p, i) => (
                      <td key={p.name} className="py-1 pr-3">
                        <PortValue value={ov[i]} width={p.width} />
                      </td>
                    ))}
                    {actual && <td className="py-1">{diff ? <span className="bg-sheet px-1 rounded font-semibold">≠</span> : <span className="text-cobalt font-semibold">=</span>}</td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {pages > 1 && (
          <div className="mt-2 flex items-center justify-between text-sm">
            <button type="button" className="btn btn-quiet btn-sm" disabled={page === 0} onClick={() => setPage(page - 1)}>
              Earlier rows
            </button>
            <span className="caption nums">
              rows {page * PAGE} to {Math.min(rows, (page + 1) * PAGE) - 1} of {rows}
            </span>
            <button type="button" className="btn btn-quiet btn-sm" disabled={page >= pages - 1} onClick={() => setPage(page + 1)}>
              Later rows
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
