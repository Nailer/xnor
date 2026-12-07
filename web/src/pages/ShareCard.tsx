import { useEffect, useMemo } from 'react';
import { Schematic } from '../components/Schematic.tsx';
import { Logo, Verdict } from '../components/ui.tsx';
import { bitNames, fromMapped } from '../lib/drawing.ts';
import demo from '../lib/specs/demo.json';
import { load, rowBits, signals } from '../lib/tap02.ts';
import { compile } from '../lib/xnorlang/index.ts';

/**
 * The 1200×630 link-preview card, drawn with the app's own parts. Dev server only (#/og): scripts/og.sh
 * photographs it into public/og.png with headless Chrome.
 */
export default function ShareCard() {
  useEffect(() => {
    document.documentElement.dataset.theme = 'dark';
  }, []);
  const c = useMemo(() => compile(demo.specs[0].source), []);
  const circuit = useMemo(() => load(c.nand, c.nIn, c.nOut), [c]);
  const net = useMemo(() => fromMapped(c.mapped, bitNames(c.inputs), bitNames(c.outputs)), [c]);
  const row = 5;
  const values = signals(circuit, rowBits(row, c.nIn));
  return (
    <div className="bg-paper text-ink overflow-hidden grid grid-cols-[1fr_1.05fr] gap-14 items-center px-16" style={{ width: 1200, height: 630 }}>
      <div>
        <Logo className="scale-[1.6] origin-left" />
        <h1 className="display mt-14" style={{ fontSize: 66, lineHeight: 1.02 }}>
          Every answer, checked on X{'\u00a0'}Layer.
        </h1>
        <p className="mt-6 text-slate" style={{ fontSize: 23, lineHeight: 1.4 }}>
          TapeOut circuits held to the answer sheets they promise. A wrong row pays whoever finds it; the smallest circuit still standing wins the bounty.
        </p>
      </div>
      <div className="sheet p-6">
        <Schematic net={net} values={values} label="Majority of three, six NAND gates" />
        <div className="mt-4 border-t border-rule pt-4 flex items-center justify-between" style={{ fontSize: 18 }}>
          <span className="nums">Row {row}: a 1, b 0, c 1</span>
          <Verdict equal>X Layer says 1</Verdict>
        </div>
      </div>
    </div>
  );
}
