import { describe, expect, it } from 'vitest';
import { sutunEnleri, takimSutunlari, TABLO_SUTUNLARI } from './tabloSutunlari.ts';

const toplam = (l: readonly string[], en: Record<string, number>) => l.reduce((t, a) => t + en[a]!, 0);
const asil = (a: string) => TABLO_SUTUNLARI.find((x) => x.anahtar === a)!.en;

describe('5358 tablo: sütun genişliği', () => {
  const giris = takimSutunlari('giris', false);
  it('artan yer kesilen yazılara dağılır, sayı sütunları genişlemez ve tablo kutudan taşmaz', () => {
    const en = sutunEnleri('giris', giris, 1600, {});
    expect(en.op).toBeGreaterThan(asil('op'));
    expect(en.giren).toBeGreaterThan(asil('giren'));
    expect(en.isl).toBe(asil('isl'));
    expect(toplam(giris, en)).toBeLessThanOrEqual(1600);
  });
  it('kişinin verdiği genişlik ne artan yerle ne dar ekranla değişir', () => {
    expect(sutunEnleri('giris', giris, 1600, { op: 120 }).op).toBe(120);
    expect(sutunEnleri('giris', giris, 660, { op: 300 }).op).toBe(300);
  });
  it('768 genişlikte Gün sütunu kaydırmadan yazılır', () => {
    const en = sutunEnleri('giris', giris, 662, {});
    expect(toplam(giris.slice(0, giris.indexOf('gun') + 1), en) + 46).toBeLessThanOrEqual(662);
  });
  it('ölçü yokken sütunların kendi genişliği kullanılır', () => {
    expect(sutunEnleri('giris', giris, null, {})).toEqual(Object.fromEntries(giris.map((a) => [a, asil(a)])));
  });
});
