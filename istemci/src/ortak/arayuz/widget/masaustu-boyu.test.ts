import { describe, expect, it, vi } from 'vitest';
import { ogeSayisi, pencereyiBoyutla, sayfalaraBol } from './masaustu-boyu.ts';

describe('masaüstü penceresinin boyu', () => {
  it('küçük biçimde genişliğe sığan sayı kadar öge çıkar, en az bir en çok beş', () => {
    expect([60, 160, 420, 700, 2000].map(ogeSayisi)).toEqual([1, 1, 3, 5, 5]);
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
  it('sayfadan uzun tek widget kendi sayfasını alır, boş sayfa çıkmaz', () => { expect(sayfalaraBol([b(0, 500), b(510, 600)], 200)).toEqual([0, 510]); });
  it('ölçü yokken ve boş içerikte tek sayfadır', () => { expect([sayfalaraBol([b(0, 500), b(510, 900)], 0), sayfalaraBol([], 200)]).toEqual([[0], [0]]); });
});
