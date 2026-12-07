import { formatEther, getAddress, isAddress, type Address } from 'viem';

export const ZERO: Address = '0x0000000000000000000000000000000000000000';

/** An address typed or pasted by a person: all lower or upper case is taken as is; mixed case must carry a valid checksum. */
export function toAddress(input: string): Address | null {
  const s = input.trim();
  if (!/^0[xX][0-9a-fA-F]{40}$/.test(s)) return null;
  const body = s.slice(2);
  if (body === body.toLowerCase() || body === body.toUpperCase()) return getAddress(`0x${body.toLowerCase()}`);
  return isAddress(`0x${body}`) ? getAddress(`0x${body}`) : null;
}

export const shortAddr = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

/** 0.000975 OKB → "0.000975"; keeps at most `max` significant decimals and drops trailing zeros. */
export function okb(v: bigint, max = 6): string {
  const s = formatEther(v);
  const [i, f = ''] = s.split('.');
  const frac = f.slice(0, max).replace(/0+$/, '');
  return frac ? `${Number(i).toLocaleString('en-US')}.${frac}` : Number(i).toLocaleString('en-US');
}

/** OKB at the price checked on 6 Dec 2026 (CoinGecko). Shown as a rough guide only, always with its date. */
export const OKB_USD = 71.41;
export const PRICE_DAY = '6 Dec 2026';
export const PRICE_NOTE = `Dollar amounts use OKB at $${OKB_USD}, its price on ${PRICE_DAY}.`;
export function usd(v: bigint): string {
  const n = Number(formatEther(v)) * OKB_USD;
  if (n === 0) return '$0';
  if (n < 0.01) return '< $0.01';
  return `$${n.toFixed(n < 10 ? 2 : 0)}`;
}

export const num = (n: number | bigint) => Number(n).toLocaleString('en-US');

/** "in 3 days", "2 hours ago", "just now". */
export function relTime(unix: number, now = Date.now() / 1000): string {
  const d = unix - now;
  const a = Math.abs(d);
  if (d < 0 && a < 10) return 'just now';
  const [v, u] =
    a < 60 ? [Math.round(a), 'second'] : a < 3600 ? [Math.round(a / 60), 'minute'] : a < 86400 ? [Math.round(a / 3600), 'hour'] : [Math.round(a / 86400), 'day'];
  const unit = `${v} ${u}${v === 1 ? '' : 's'}`;
  return d >= 0 ? `in ${unit}` : `${unit} ago`;
}

export const dateTime = (unix: number) =>
  new Date(unix * 1000).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

/** Input row `row` as the bits of each named input, e.g. "a=1 b=0 c=1" or "age=18". */
export function rowLabel(row: number, inputs: { name: string; width: number }[]): string {
  let shift = 0;
  return inputs
    .map((p) => {
      const v = Math.floor(row / 2 ** shift) % 2 ** p.width;
      shift += p.width;
      return `${p.name}=${v}`;
    })
    .join(' ');
}

/** Binary of `v`, `width` digits, most significant first. */
export const bin = (v: number, width: number) => v.toString(2).padStart(width, '0');
