import { describe, expect, it } from 'vitest';
import { tapeLabel, tapeName, XLAYER_AREA } from '../chain/names.ts';

// TAP-10 §3.1: on chains other than BNB Smart Chain a name carries the area code; X Layer's is 2 (§2.1).
describe('TapeOut names on X Layer', () => {
  it('uses X Layer’s area code', () => {
    expect(XLAYER_AREA).toBe(2);
  });
  it('writes the display label and the on-chain name', () => {
    expect(tapeLabel(124n, 0)).toBe('#124@2.0');
    expect(tapeName(124n, 0)).toBe('124.2.0.tape');
    expect(tapeLabel(105, 0)).toBe('#105@2.0');
    expect(tapeName(1, 31)).toBe('1.2.31.tape');
  });
});
