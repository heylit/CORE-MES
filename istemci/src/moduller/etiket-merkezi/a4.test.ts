import { describe, expect, it } from 'vitest';
import { A4, a4Duzeni, a4OlurMu } from './a4.ts';

const o = (genislik: number, yukseklik: number) => ({ genislik, yukseklik });

describe('A4 dizilişi', () => {
  it.each([[100, 100, 4], [100, 75, 6], [100, 50, 10], [50, 25, 44], [100, 98, 4], [110, 60, 4]])('%dx%d mm etiketten sayfaya %d sığar', (en, boy, sayi) => {
    const d = a4Duzeni(o(en, boy))!;
    expect(d.sayi).toBe(sayi);
    expect(d.sutun * en).toBeLessThanOrEqual(A4.en - 2 * A4.pay);
    expect(d.satir * boy).toBeLessThanOrEqual(A4.boy - 2 * A4.pay);
  });

  it('kenar payıyla sığmayan etiket küçültülmez, dizilmez', () => {
    expect(a4Duzeni(o(100, 289))?.sayi).toBe(2);
    expect(a4Duzeni(o(100, 290))).toBeNull();
    expect(a4Duzeni(o(203, 50))).toBeNull();
  });

  it('refakat kartı ölçüsü A4 kâğıda dizilmez', () => {
    expect(a4OlurMu('100x150')).toBe(false);
    expect(a4OlurMu('100x100')).toBe(true);
  });
});
