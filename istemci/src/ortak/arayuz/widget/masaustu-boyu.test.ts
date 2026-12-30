import { describe, expect, it, vi } from 'vitest';
import type { Dizilim } from './dizilim.ts';
import { buyukBoy, ogeSayisi, pencereyiBoyutla, sayfalaraBol } from './masaustu-boyu.ts';

describe('masaüstü penceresinin boyu', () => {
  it('küçük biçimde genişliğe sığan sayı kadar öge çıkar, en az bir en çok beş', () => {
    expect([60, 160, 420, 700, 2000].map(ogeSayisi)).toEqual([1, 1, 3, 5, 5]);
  });

  it('canlı akışla açılan pencere sayıların çokluğundan boylanmaz; ekrana sığar (5699 D2)', () => {
    const dizilim = (n: number) => ({ cizilen: Array.from({ length: n }, (_, i) => ({ anahtar: `w${String(i)}`, kaynaklar: [{ masaustu: 'evet' }] })), genisler: new Set(), tuslar: [], tusSecenekleri: [], akislar: [] }) as unknown as Dizilim;
    expect(buyukBoy(dizilim(8), true, 2000)).toEqual(buyukBoy(dizilim(1), true, 2000));
    expect(buyukBoy(dizilim(8), false, 2000).boy).toBeGreaterThan(buyukBoy(dizilim(1), false, 2000).boy);
    expect(buyukBoy(dizilim(1), true, 500).boy).toBeLessThanOrEqual(500);
  });

  it('iç ölçü istenir: pencerenin çerçevesi eklenir; tarayıcı reddederse hata çıkmaz', () => {
    const resizeTo = vi.fn();
    const p = { outerWidth: 430, innerWidth: 420, outerHeight: 540, innerHeight: 500, resizeTo } as unknown as Window;
    pencereyiBoyutla(p, { en: 420, boy: 76 });
    expect(resizeTo).toHaveBeenCalledWith(430, 116);
    resizeTo.mockImplementation(() => { throw new DOMException('basış yok', 'NotAllowedError'); });
    expect(() => { pencereyiBoyutla(p, { en: 420, boy: 76 }); }).not.toThrow();
  });
});

describe('sayfalara bölme', () => {
  const b = (ust: number, alt: number) => ({ ust, alt });
  it('sığan içerik tek sayfadır', () => { expect(sayfalaraBol([b(0, 100), b(110, 200)], 200)).toEqual([0]); });
  it('sığmayan widget ortasından bölünmez, sonraki sayfaya geçer', () => { expect(sayfalaraBol([b(0, 100), b(110, 210), b(220, 320)], 215)).toEqual([0, 220]); });
  it('yan yana duranlar birlikte geçer', () => { expect(sayfalaraBol([b(0, 100), b(110, 180), b(110, 230)], 200)).toEqual([0, 110]); });
  it('sayfadan uzun widget satır arasından bölünür, kalanı ulaşılır (T3)', () => {
    expect(sayfalaraBol([{ ...b(0, 276), satirlar: [28, 88, 150, 212] }], 240)).toEqual([0, 212]);
    expect(sayfalaraBol([b(0, 60), { ...b(70, 570), satirlar: [100, 200, 300, 400, 500] }, b(580, 640)], 240)).toEqual([0, 70, 300, 500]);
  });
  it('akan liste kalan yerde başlar, iki satırı sığmıyorsa bütün geçer (5699 D2)', () => {
    const liste = (ust: number) => ({ ...b(ust, ust + 420), satirlar: [20, 60, 100, 140, 180, 220, 260, 300, 340, 380].map((y) => ust + y), akar: true });
    expect(sayfalaraBol([b(0, 100), liste(110)], 300)).toEqual([0, 290]);
    expect(sayfalaraBol([b(0, 200), liste(210)], 300)).toEqual([0, 210, 510]);
  });
  it('satırı da sığmayan widget olduğu yerden bölünür, boş sayfa çıkmaz', () => { expect(sayfalaraBol([b(0, 500), b(510, 600)], 200)).toEqual([0, 200, 400]); });
  it('ölçü yokken ve boş içerikte tek sayfadır', () => { expect([sayfalaraBol([b(0, 500), b(510, 900)], 0), sayfalaraBol([], 200)]).toEqual([[0], [0]]); });
});
