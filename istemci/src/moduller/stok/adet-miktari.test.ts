import { describe, expect, it } from 'vitest';
import { adetMiktari } from './adet-miktari.ts';

describe('4646 D2: adetten miktar', () => {
  it('miktar = adet x bir adetlik, binde bire, ondalık virgülle', () => {
    expect(adetMiktari('12', '0.500')).toBe('6');
    expect(adetMiktari('3', '0.125')).toBe('0,375');
    expect(adetMiktari('7', '1.000')).toBe('7');
    expect(adetMiktari('3', '0.1')).toBe('0,3');
    expect(adetMiktari('1500', '2.250')).toBe('3375');
  });
  it('adet tam sayı değilse ya da bir adetlik bilinmiyorsa null', () => {
    for (const a of ['', '0', '-2', '1,5', 'x']) expect(adetMiktari(a, '1.000'), a).toBeNull();
    expect(adetMiktari('4', '0.000')).toBeNull();
    expect(adetMiktari('4', 'abc')).toBeNull();
  });
});
