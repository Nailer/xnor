import { useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Page } from '../components/Layout.tsx';
import { ROW, RowMap } from '../components/RowMap.tsx';
import { Schematic } from '../components/Schematic.tsx';
import { Bit, Verdict } from '../components/ui.tsx';
import { rowOutputs } from '../lib/audit.ts';
import { evalRow } from '../lib/chain/circuits.ts';
import { deployment, TAPEOUT } from '../lib/chain/config.ts';
import { bitNames, fromMapped, type Drawable } from '../lib/drawing.ts';
import demo from '../lib/specs/demo.json';
import { load, rowBits, signals } from '../lib/tap02.ts';
import { compile } from '../lib/xnorlang/index.ts';

const MAJORITY = demo.specs[0].source;
// The same promise with one part missing: it forgets "b and c".
const WRONG_MAJORITY = '// Yes when at least two of three friends say yes?\nin a, b, c\nout yes = (a and b) or (a and c)';

function Chapter({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <section className="grid md:grid-cols-[4.5rem_minmax(0,1fr)] gap-x-6 gap-y-2 py-12 border-t border-rule first:border-t-0" aria-labelledby={`ch${n}`}>
      <span className="display text-[2.6rem] leading-none text-cobalt nums" aria-hidden>
        {n}
      </span>
      <div className="min-w-0">
        <h2 id={`ch${n}`} className="display text-[1.6rem]">
          {title}
        </h2>
        <div className="mt-3 grid gap-5 text-[1.02rem] leading-relaxed [&>p]:max-w-[68ch]">{children}</div>
      </div>
    </section>
  );
}

/** One wire and a switch. */
function Switch() {
  const [on, setOn] = useState(false);
  return (
    <div className="sheet p-5 flex flex-wrap items-center gap-5">
      <button type="button" role="switch" aria-checked={on} className="btn btn-quiet h-11 px-4 gap-3" onClick={() => setOn(!on)}>
        <Bit v={on} />
        {on ? 'Switch it off' : 'Switch it on'}
      </button>
      <svg viewBox="0 0 260 24" className="flex-1 min-w-[10rem] h-6" aria-hidden>
        <path d="M4 12H244" className={`wire ${on ? 'on' : ''}`} style={{ strokeWidth: 4 }} />
        <circle cx="250" cy="12" r="7" className={`pin-dot ${on ? 'on' : ''}`} />
      </svg>
      <span className="text-sm text-slate" aria-live="polite">
        The wire is {on ? 'on: 1' : 'off: 0'}.
      </span>
    </div>
  );
}

const ONE_NAND: Drawable = { nIn: 2, nOut: 1, nodes: [{ kind: 'nand', ins: [2, 3], nOut: 1 }], inNames: ['a', 'b'], outNames: ['out'] };

/** A single NAND gate, its answer sheet, and the same question put to X Layer's processor 0. */
function NandGate() {
  const [row, setRow] = useState(3);
  const a = row & 1;
  const b = (row >> 1) & 1;
  const out = 1 - (a & b);
  const [asked, setAsked] = useState<{ row: number; out: number | null } | null>(null);
  const [asking, setAsking] = useState(false);
  const ask = async () => {
    setAsking(true);
    try {
      const r = await evalRow(TAPEOUT.cpu0, TAPEOUT.nandCell, 2, row);
      setAsked({ row, out: r[0] & 1 });
    } catch {
      setAsked({ row, out: null });
    } finally {
      setAsking(false);
    }
  };
  const fresh = asked && asked.row === row ? asked : null;
  return (
    <div className="grid lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)] gap-6 items-start">
      <div className="sheet p-4">
        <Schematic net={ONE_NAND} values={[0, 1, a, b, out]} onToggle={(i) => setRow((r) => r ^ (1 << i))} label={`A NAND gate. a is ${a}, b is ${b}, so it answers ${out}.`} />
        <p className="caption mt-2">Click a or b to flip it.</p>
      </div>
      <div className="grid gap-4">
        <table className="text-sm nums w-full">
          <caption className="text-left caption mb-1">The NAND gate’s answer sheet</caption>
          <thead>
            <tr className="text-left text-slate border-b border-rule">
              <th className="py-1.5 font-medium">a</th>
              <th className="py-1.5 font-medium">b</th>
              <th className="py-1.5 font-medium">out</th>
            </tr>
          </thead>
          <tbody>
            {[0, 1, 2, 3].map((r) => (
              <tr key={r} className={`border-b border-rule cursor-pointer ${r === row ? 'bg-cobalt-soft' : 'hover:bg-sheet-2'}`} onClick={() => setRow(r)}>
                <td className="py-1.5">
                  <Bit v={r & 1} />
                </td>
                <td className="py-1.5">
                  <Bit v={(r >> 1) & 1} />
                </td>
                <td className="py-1.5">
                  <Bit v={1 - ((r & 1) & ((r >> 1) & 1))} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="well p-3.5 grid gap-2">
          <span className="text-sm">X Layer keeps this exact gate as circuit #105 on TapeOut processor 0. Ask it the same question:</span>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className="btn btn-primary btn-sm" onClick={ask} disabled={asking}>
              {asking ? 'Asking…' : `Ask X Layer: a ${a}, b ${b}`}
            </button>
            {fresh && (
              <span aria-live="polite">
                {fresh.out === null ? (
                  <span className="caption">X Layer did not answer. Try again.</span>
                ) : (
                  <Verdict equal={fresh.out === out} size="sm">
                    X Layer says {fresh.out}
                  </Verdict>
                )}
              </span>
            )}
          </div>
          <span className="caption">Free and instant: asking only reads. No wallet needed.</span>
        </div>
      </div>
    </div>
  );
}

const BUILT = [
  { key: 'NOT', source: 'in a\nout y = not a', says: 'flips its wire: 0 becomes 1, 1 becomes 0.' },
  { key: 'AND', source: 'in a, b\nout y = a and b', says: 'answers 1 only when both wires are 1.' },
  { key: 'OR', source: 'in a, b\nout y = a or b', says: 'answers 1 when at least one wire is 1.' },
  { key: 'XOR', source: 'in a, b\nout y = a xor b', says: 'answers 1 when the two wires are different.' },
];

/** NOT, AND, OR and XOR, each built from NANDs by Xnor's own compiler. */
function BuiltFromNands() {
  const [pick, setPick] = useState(1);
  const [row, setRow] = useState(0);
  const g = BUILT[pick];
  const c = useMemo(() => compile(g.source), [g.source]);
  const circuit = useMemo(() => load(c.nand, c.nIn, c.nOut), [c]);
  const net = useMemo(() => fromMapped(c.mapped, bitNames(c.inputs), bitNames(c.outputs)), [c]);
  const r = row % 2 ** c.nIn;
  const values = signals(circuit, rowBits(r, c.nIn));
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap gap-1" role="tablist" aria-label="Gate">
        {BUILT.map((b, i) => (
          <button
            key={b.key}
            type="button"
            role="tab"
            aria-selected={i === pick}
            className={`btn btn-sm ${i === pick ? 'btn-quiet font-semibold' : 'btn-ghost text-slate'}`}
            onClick={() => {
              setPick(i);
              setRow(0);
            }}
          >
            {b.key}
          </button>
        ))}
      </div>
      <div className="sheet p-4" role="tabpanel">
        <Schematic key={g.key} net={net} values={values} wave onToggle={(i) => setRow((x) => x ^ (1 << i))} label={`${g.key} built from ${c.gates} NAND gates.`} />
        <p className="mt-3 border-t border-rule pt-3 text-sm">
          <b className="font-semibold">{g.key}</b> {g.says} Built from{' '}
          <b className="font-semibold nums">
            {c.gates} NAND{c.gates === 1 ? '' : 's'}
          </b>
          . Right now it answers <Bit v={values[values.length - 1]} />.
        </p>
      </div>
    </div>
  );
}

function MajoritySheet() {
  const c = useMemo(() => compile(MAJORITY), []);
  return (
    <table className="text-sm nums">
      <caption className="text-left caption mb-1">“Yes when at least two of three friends say yes”</caption>
      <thead>
        <tr className="text-left text-slate border-b border-rule">
          <th className="py-1.5 pr-6 font-medium">Row</th>
          <th className="py-1.5 pr-3 font-medium">a</th>
          <th className="py-1.5 pr-3 font-medium">b</th>
          <th className="py-1.5 pr-6 font-medium">c</th>
          <th className="py-1.5 font-medium">yes</th>
        </tr>
      </thead>
      <tbody>
        {Array.from({ length: 8 }, (_, r) => (
          <tr key={r} className="border-b border-rule">
            <td className="py-1 pr-6">{r}</td>
            {rowBits(r, 3).map((b, i) => (
              <td key={i} className={`py-1 ${i === 2 ? 'pr-6' : 'pr-3'}`}>
                <Bit v={b} />
              </td>
            ))}
            <td className="py-1">
              <Bit v={rowOutputs(c.table!, r, 1)[0]} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** The game: a claim says this circuit matches the majority sheet. Test rows until one differs. */
function CatchIt() {
  const right = useMemo(() => compile(MAJORITY), []);
  const wrong = useMemo(() => compile(WRONG_MAJORITY), []);
  const [tested, setTested] = useState<number[]>([]);
  const [row, setRow] = useState<number | null>(null);
  const states = useMemo(() => {
    const s = new Uint8Array(8);
    for (const r of tested) s[r] = rowOutputs(right.table!, r, 1)[0] === rowOutputs(wrong.table!, r, 1)[0] ? ROW.equal : ROW.differs;
    return s;
  }, [tested, right, wrong]);
  const caught = tested.find((r) => states[r] === ROW.differs);
  const test = (r: number) => {
    setRow(r);
    if (!tested.includes(r)) setTested([...tested, r]);
  };
  const bits = row === null ? null : rowBits(row, 3);
  const want = row === null ? null : rowOutputs(right.table!, row, 1)[0];
  const got = row === null ? null : rowOutputs(wrong.table!, row, 1)[0];
  return (
    <div className="grid md:grid-cols-[auto_minmax(0,1fr)] gap-8 items-start">
      <div className="grid justify-items-center gap-2">
        <RowMap rows={8} states={states} selected={row} onSelect={test} label="The eight rows of the claimed circuit. Pick one to test it" size={220} />
        <span className="caption">Click a square, or use the arrow keys and Enter, to test that row.</span>
      </div>
      <div className="grid gap-4" aria-live="polite">
        <p className="sheet p-4 text-sm">
          <b className="font-semibold">The claim:</b> “My circuit gives every answer on the majority sheet. It only needs {wrong.gates} gates, not {right.gates}, so pay me the
          bounty.” A deposit backs it.
        </p>
        {row === null ? (
          <p className="text-sm text-slate">Pick any row. Each test is free.</p>
        ) : (
          <div className="well p-4 grid gap-2 text-sm">
            <span className="font-semibold nums">
              Row {row}: a {bits![0]}, b {bits![1]}, c {bits![2]}
            </span>
            <span>
              The sheet says <Bit v={want!} />. The circuit says <Bit v={got!} />.{' '}
              <Verdict equal={want === got} size="sm">
                {want === got ? 'Equal' : 'Different!'}
              </Verdict>
            </span>
          </div>
        )}
        {caught !== undefined && (
          <div className="sheet p-5 grid gap-2">
            <p className="display text-[1.3rem]">You caught it{tested.length > 1 ? ` in ${tested.length} tries` : ' first time'}.</p>
            <p className="text-sm">
              Row {caught} is wrong: when only b and c say yes, the circuit says no. It forgot that pair. On X Layer, Xnor would now run row {caught} through the
              circuit’s own processor. The answer differs, so the claim breaks and the deposit is paid to you, in the same transaction.
            </p>
            <button type="button" className="btn btn-quiet btn-sm justify-self-start mt-1" onClick={() => (setTested([]), setRow(null))}>
              Play again
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export default function Learn() {
  return (
    <Page>
      <h1 className="display">Learn, from zero</h1>
      <p className="lede mt-3">Ten minutes and no maths. Start with one switch, and finish by catching a wrong claim, the way Xnor’s checkers do.</p>

      <div className="mt-6">
        <Chapter n={1} title="A wire is on or off">
          <p>Computers think with wires. A wire is either off or on. We write off as 0 and on as 1. In Xnor’s drawings, a wire that is on glows yellow.</p>
          <Switch />
        </Chapter>

        <Chapter n={2} title="One gate: NAND">
          <p>
            A gate looks at two wires and answers with one. A <b className="font-semibold">NAND</b> gate answers 0 only when both of its wires are on. Any other time it
            answers 1.
          </p>
          <NandGate />
          <p>
            The little table is the gate’s <b className="font-semibold">answer sheet</b>: one row for every way to set its wires. Two wires can be set four ways, so it has four
            rows.
          </p>
        </Chapter>

        <Chapter n={3} title="Everything is made of NANDs">
          <p>Here is the surprise: you can build every other gate out of NANDs alone. TapeOut builds everything that way. These were built by Xnor’s compiler just now:</p>
          <BuiltFromNands />
          <p className="text-slate text-[0.95rem]">Fewer gates is better: a smaller circuit is cheaper for everyone to run on X Layer.</p>
        </Chapter>

        <Chapter n={4} title="An answer sheet is a promise">
          <p>Bigger logic has a bigger answer sheet. Three friends vote, and the answer is yes when at least two say yes. Three wires can be set eight ways, so eight rows:</p>
          <MajoritySheet />
          <p>
            On Xnor, an answer sheet stored on X Layer is called a <b className="font-semibold">spec</b>. Once it is there, nobody can change it.
            {deployment && (
              <>
                {' '}
                <Link className="link" to={`/spec/${deployment.seed?.specs[0] ?? 1}`}>
                  This one is on X Layer.
                </Link>
              </>
            )}
          </p>
        </Chapter>

        <Chapter n={5} title="Circuits live on X Layer">
          <p>
            X Layer is a blockchain: a computer that many people run together, so nobody can secretly change what it says. TapeOut lets anyone put a circuit on it. That is
            called a <b className="font-semibold">tape-out</b>, like sending a chip design to a factory.
          </p>
          <p>
            Each circuit lives in a <b className="font-semibold">processor</b>. The processor will run the circuit for anyone who asks, for free. You already asked one in
            chapter 2.
          </p>
          <p>
            Every circuit has a name, like an address on an envelope. <span className="mono">#105@2.0</span> means circuit number 105, on X Layer (its area code is 2), in
            processor number 0. It is the NAND gate from chapter 2. Another processor can have its own circuit 105, so the whole name matters.
          </p>
        </Chapter>

        <Chapter n={6} title="A claim, with a deposit">
          <p>
            A builder says: “My circuit gives every answer on this spec.” That is a <b className="font-semibold">claim</b>. To show they mean it, they lock a small{' '}
            <b className="font-semibold">deposit</b> of OKB, X Layer’s money.
          </p>
          <p>If anyone finds a single wrong row, the claim breaks and the deposit goes to whoever found it. If nobody does, the builder may take the deposit back after three days. Taking it back ends the claim.</p>
        </Chapter>

        <Chapter n={7} title="Catch a mistake">
          <p>This claim says its circuit matches the friends’ vote. Test rows until you find one where the circuit and the sheet disagree.</p>
          <CatchIt />
        </Chapter>

        <Chapter n={8} title="The smallest circuit wins">
          <p>
            Someone who needs a circuit puts up a <b className="font-semibold">bounty</b>. When its time is up, and one more day has passed for catching mistakes, the
            smallest circuit nobody caught gets the bounty.
          </p>
          <p>So builders race to make circuits small, and checkers keep them honest. That is all of Xnor.</p>
          <div className="flex flex-wrap gap-3">
            <Link to="/lab" className="btn btn-primary h-11 px-5">
              Build one in the Lab
            </Link>
            <Link to="/specs" className="btn btn-quiet h-11 px-5">
              See the bounties
            </Link>
          </div>
        </Chapter>
      </div>
    </Page>
  );
}
