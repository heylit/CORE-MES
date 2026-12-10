import { describe, expect, it, vi } from 'vitest';
import { ocrMaskesi, sayfaYorumlari, yorumOgeleri, type PdfYorumu } from './yorum.ts';

// PDF yorum katmanı (4346). Sayfa 100 pt yüksek, 2 piksel/pt, y aşağı döner.
const VT = [2, 0, 0, -2, 0, 200];
const serbest = (str: string, rect = [10, 50, 90, 80], ek: Partial<PdfYorumu> = {}): PdfYorumu =>
  ({ subtype: 'FreeText', rect, contentsObj: { str }, defaultAppearanceData: { fontSize: 10 }, rotation: 0, ...ek });

describe('yorum katmanı yazıları', () => {
  it('serbest metin yorumu satır satır metin öğesi olur: kutunun sol üstünden, sayfa pikselinde, yazı boyu ölçekli', () => {
    const l = yorumOgeleri([serbest('38 ±0.2\nORN NOT')], VT);
    expect(l.map((o) => [o.s, o.x, o.y, o.h, o.a, o.font])).toEqual([['38 ±0.2', 24, 60, 20, 0, 'yorum'], ['ORN NOT', 24, 84, 20, 0, 'yorum']]);
    expect(l[0]!.w).toBeCloseTo(7 * 10 * 0.55 * 2);
  });
  it('açılır not, döndürülmüş, boş ve kutusuz yorum okunmaz; boş satır atlanır; kutudan taşan satır okunmaz', () => {
    expect(yorumOgeleri([serbest('1', undefined, { subtype: 'Text' }), serbest('2', undefined, { rotation: 90 }), serbest('  '),
      serbest('3', undefined, { rect: null }), { subtype: 'FreeText' }], VT)).toEqual([]);
    expect(yorumOgeleri([serbest('A\n\nB')], VT).map((o) => o.s)).toEqual(['A', 'B']);
    expect(yorumOgeleri([serbest('A\nB\nC\nD', [10, 50, 90, 70])], VT).map((o) => o.s)).toEqual(['A', 'B']);
  });
  it('yazı boyu verilmemişse 10 pt; ters verilen kutu köşeleri de olur', () => {
    const l = yorumOgeleri([{ ...serbest('5', [90, 80, 10, 50]), defaultAppearanceData: null }], VT);
    expect([l[0]!.x, l[0]!.y, l[0]!.h]).toEqual([24, 60, 20]);
  });
});

describe('görüntüden okumanın maskesi', () => {
  const o = (s: string) => ({ s, x: 0, y: 0, h: 10, a: 0, w: 10 });
  it('yorum yazısı her zaman, metin katmanı yalnız karışık PDF\'te ve çöp değilse silinir; silinecek yoksa maske yok', () => {
    const P = { items: [o('a')], yorumlar: [o('y')], junk: false };
    expect(ocrMaskesi(P, true)?.map((q) => q.s)).toEqual(['a', 'y']);
    expect(ocrMaskesi(P, false)?.map((q) => q.s)).toEqual(['y']);
    expect(ocrMaskesi({ ...P, junk: true }, true)?.map((q) => q.s)).toEqual(['y']);
    expect(ocrMaskesi({ ...P, yorumlar: [] }, false)).toBeNull();
  });
});

describe('sayfa yorumları', () => {
  it('yorumlar okunur; okunamazsa uyarı, yorumsuz devam (Test danışması)', async () => {
    expect((await sayfaYorumlari({ getAnnotations: async () => [serbest('38 ±0.2')] }, VT)).map((o) => o.s)).toEqual(['38 ±0.2']);
    const uyari = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(await sayfaYorumlari({ getAnnotations: async () => { throw new Error('bozuk yorum'); } }, VT)).toEqual([]);
    expect(uyari).toHaveBeenCalled();
    uyari.mockRestore();
  });
});
