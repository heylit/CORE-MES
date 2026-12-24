import { describe, expect, it } from 'vitest';
import type { YerlesimCevabi } from '#paylasilan/sozlesme/atolye.ts';
import type { IzlemeEmri } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { isAra as isAraTam } from './is-aramasi.ts';

const isAra = (...a: Parameters<typeof isAraTam>) => isAraTam(...a).sonuclar;

const bolum = (id: number, istasyonlar: [number, string][], makineler: [number, string, number | null][] = []) => ({
  salon: { id, kod: `S${id}`, ad: `Bölüm ${id}` },
  istasyonYerleri: istasyonlar.map(([istasyonId, ad]) => ({ istasyonId, kod: `IST-${istasyonId}`, ad, x: '1.00', z: '2.00', hucre: 'A1', makineler: [] })),
  makineYerleri: makineler.map(([makineId, kod, ist]) => ({
    makineId, kod, ad: `Makine ${makineId}`, aktif: makineId !== 99, x: '3.00', z: '4.00', hucre: 'B2', istasyon: ist === null ? null : { id: ist, kod: `IST-${ist}`, ad: `Tezgah ${ist}` },
  })),
}) as unknown as YerlesimCevabi;
const emir = (id: number, ek: Partial<IzlemeEmri> = {}): IzlemeEmri => ({
  id, emirNo: `ORN-E-${id}`, parcaNo: `ORN-P-${id}`, parcaAd: 'Örnek mil', adet: 1, istasyon: { id: 5, ad: 'Torna' }, durum: 'basladi', acan: { id: 1, ad: 'Deneme' },
  acilma: '2026-12-01T08:00:00Z', baslama: null, bitis: null, iptal: null, saglamAdet: null, ...ek,
});
const adim = (istasyonId: number | null, durum: 'calisiyor' | 'bekliyor') => ({ isEmriId: istasyonId ?? 90, opNo: 10, ad: 'x', istasyon: istasyonId === null ? null : { id: istasyonId, ad: `Tezgah ${istasyonId}` }, durum, calisma: null, makineId: null, eksik: null });

describe('haritada iş araması', () => {
  const bolumler = [bolum(1, [[5, 'Torna']]), bolum(2, [[6, 'Freze']], [[70, 'ORN-M-70', 6], [71, 'ORN-M-71', 6], [72, 'ORN-M-72', null], [99, 'ORN-M-99', 6]])];

  it('4963: emir, parça numarası ve ürün adıyla bulunur; Türkçe harf ve büyük harf ayrımı aramayı bozmaz', () => {
    for (const m of ['orn-e-1', 'ORN-P-1', 'MIL', 'örnek MİL', 'ornek']) expect(isAra(m, [emir(1)], bolumler).map((s) => s.anahtar), m).toEqual(['emir:1:5']);
    expect(isAra('m', [emir(1)], bolumler)).toEqual([]);
  });

  it('4963: iş, çalışan adımının istasyonunda görünür; akışlı işte her istasyon ayrı satırdır', () => {
    const l = isAra('orn-e-1', [emir(1, { acikAdimlar: [adim(6, 'calisiyor'), adim(5, 'bekliyor')] })], bolumler);
    expect(l.map((s) => [s.anahtar, s.yer?.salon.id, s.alt])).toEqual([['emir:1:6', 2, 'Üretimde · S2 · A1']]);
    expect(isAra('orn-e-1', [emir(1, { acikAdimlar: [adim(6, 'calisiyor'), adim(5, 'calisiyor')] })], bolumler)).toHaveLength(2);
  });

  it('4963: bitmiş, iptal ve partilere dağıtılmış ana emir çıkmaz; üretimdeki, sıradakinden önce gelir', () => {
    const l = isAra('mil', [emir(1, { durum: 'planli' }), emir(2), emir(3, { durum: 'bitti' }), emir(4, { durum: 'iptal' }), emir(5, { ustKayit: true })], bolumler);
    expect(l.map((s) => s.etiket)).toEqual(['ORN-E-2', 'ORN-E-1']);
    expect(l[1]?.alt).toContain('Sırada');
  });

  it('4963: istasyonu haritada olmayan iş yine bulunur ama yeri yok denir', () => {
    expect(isAra('orn-e-1', [emir(1, { istasyon: { id: 44, ad: 'Yeni tezgah' } })], bolumler)).toMatchObject([{ yer: null, alt: 'Üretimde · haritada yeri yok' }]);
  });

  it('4963: istasyonu olmayan açık iş adıyla bulunur ama seçilemez: fasonda ya da kalitede, istasyonu belli değil ya da taslak', () => {
    const l = isAra('mil', [
      emir(1, { istasyon: null, acikAdimlar: [adim(null, 'calisiyor')] }), emir(2, { istasyon: null, durum: 'planli' }), emir(3, { istasyon: null, durum: 'taslak' }),
    ], bolumler);
    expect(l.map((s) => [s.etiket, s.ayrinti, s.alt, s.yer])).toEqual([
      ['ORN-E-1', 'Örnek mil · Fasonda ya da kalitede', 'Haritada gösterilemez', null],
      ['ORN-E-2', 'Örnek mil · İstasyonu belli değil', 'Haritada gösterilemez', null],
      ['ORN-E-3', 'Örnek mil · Taslak', 'Haritada gösterilemez', null],
    ]);
  });

  it('4963: adımlar arasında bekleyen iş başlamış olsa da sıradaki istasyonda "Üretimde" görünmez', () => {
    expect(isAra('orn-e-1', [emir(1, { malzemeNo: 7, acikAdimlar: [] })], bolumler)[0]?.alt).toBe('Sırada · S1 · A1');
    expect(isAra('orn-e-1', [emir(1, { malzemeNo: null, acikAdimlar: [] })], bolumler)[0]?.alt).toBe('Üretimde · S1 · A1');
  });

  it('4963: sekizden fazla sonuçta kalan sayısı söylenir, sessizce kesilmez', () => {
    const on = Array.from({ length: 10 }, (_, i) => emir(i + 1));
    const c = isAraTam('mil', on, bolumler);
    expect([c.sonuclar.length, c.fazla]).toEqual([8, 2]);
    expect(isAraTam('mil', on.slice(0, 8), bolumler).fazla).toBe(0);
  });

  it('4963: makine kodu aranan makinenin kendisini seçer, istasyonun ilk makinesini değil; pasif makine çıkmaz', () => {
    expect(isAra('orn-m-71', [], bolumler)).toMatchObject([{ etiket: 'ORN-M-71', yer: { nesne: 'makine:71', salon: { id: 2 }, hucre: 'B2' } }]);
    expect(isAra('orn-m-72', [], bolumler)).toMatchObject([{ yer: { nesne: 'makine:72' } }]);
    expect(isAra('orn-m-99', [], bolumler)).toEqual([]);
  });
});
