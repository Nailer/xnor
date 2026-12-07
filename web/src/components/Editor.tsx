import { useMemo, useRef } from 'react';

const KEYWORDS = new Set(['in', 'out', 'let', 'and', 'or', 'xor', 'not', 'nand', 'nor', 'xnor', 'count', 'any', 'all', 'maj']);

type Tok = { t: string; c?: string };

function tokenize(line: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < line.length) {
    const rest = line.slice(i);
    let m: RegExpMatchArray | null;
    if ((m = rest.match(/^(\/\/|#).*/))) {
      out.push({ t: m[0], c: 'tok-com' });
    } else if ((m = rest.match(/^[A-Za-z_][A-Za-z0-9_]*/))) {
      out.push({ t: m[0], c: KEYWORDS.has(m[0]) ? 'tok-kw' : undefined });
    } else if ((m = rest.match(/^(0x[0-9a-fA-F]+|0b[01]+|\d+)/))) {
      out.push({ t: m[0], c: 'tok-num' });
    } else if ((m = rest.match(/^(==|!=|<=|>=|[&|^!~?:<>+=])/))) {
      out.push({ t: m[0], c: 'tok-op' });
    } else {
      out.push({ t: line[i] });
      m = [line[i]];
    }
    i += m[0].length;
  }
  return out;
}

interface Props {
  value: string;
  onChange: (v: string) => void;
  /** 1-based line of a compile error, to mark. */
  errorLine?: number | null;
  label: string;
  minRows?: number;
}

/** A plain textarea over a highlighted copy of its text: native editing, undo and IME, with colour. */
export function Editor({ value, onChange, errorLine, label, minRows = 8 }: Props) {
  const pre = useRef<HTMLPreElement>(null);
  const gutter = useRef<HTMLDivElement>(null);
  const lines = useMemo(() => value.split('\n'), [value]);
  const height = `${Math.max(minRows, lines.length + 1) * 1.6 + 1.8}em`;
  return (
    <div className="editor sheet overflow-hidden" style={{ height }}>
      <div ref={gutter} className="gutter nums" aria-hidden>
        {lines.map((_, i) => (
          <div key={i} className={errorLine === i + 1 ? 'font-bold text-ink opacity-100' : ''}>
            {i + 1}
          </div>
        ))}
      </div>
      <pre ref={pre} aria-hidden>
        {lines.map((l, i) => (
          <div key={i} className={errorLine === i + 1 ? 'tok-err' : ''}>
            {tokenize(l).map((tk, j) =>
              tk.c ? (
                <span key={j} className={tk.c}>
                  {tk.t}
                </span>
              ) : (
                tk.t
              ),
            )}
            {l === '' ? ' ' : null}
          </div>
        ))}
      </pre>
      <textarea
        aria-label={label}
        value={value}
        spellCheck={false}
        autoCapitalize="off"
        autoComplete="off"
        autoCorrect="off"
        onChange={(e) => onChange(e.target.value)}
        onScroll={(e) => {
          if (pre.current) {
            pre.current.scrollTop = e.currentTarget.scrollTop;
            pre.current.scrollLeft = e.currentTarget.scrollLeft;
          }
          if (gutter.current) gutter.current.style.transform = `translateY(${-e.currentTarget.scrollTop}px)`;
        }}
      />
    </div>
  );
}
