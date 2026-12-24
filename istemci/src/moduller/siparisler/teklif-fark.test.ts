import { describe, expect, it } from 'vitest';
import type { TeklifSatiri, TeklifSurumuCevabi as Surum } from '#paylasilan/sozlesme/siparisler.ts';
import { farkVarMi, surumFarki } from './teklif-fark.ts';

// Cevaplar uydurmadır (ORN-).
const S1: Surum = {
  surumNo: 1, iskontoOrani: '0.00', teslimGun: 30, terminTarihi: null, odemeKosulu: '30 gün', gecerlilik: '2026-11-20', aciklama: 'İlk fiyat', olusturma: '2026-11-12T10:20:00+03:00',
  fiyatlar: [{ satirId: 1, birimFiyat: '120.0000', iskontoluFiyat: '120.0000', tutar: '24000.00', birimFiyati: null }, { satirId: 2, birimFiyat: '45.5000', iskontoluFiyat: '45.5000', tutar: '22750.00', birimFiyati: null }],
  toplam: '46750.00', kdvOrani: '20.00', kdvTutari: '9350.00', genelToplam: '56100.00', iskontoOnaylayan: null, iskontoOnayAni: null, onay: { gerekir: false, indirim: null, tutar: null },
};
const S2: Surum = {
  ...S1, surumNo: 2, iskontoOrani: '5.00', teslimGun: 25, odemeKosulu: '45 gün', aciklama: 'Son fiyat',
  fiyatlar: [{ satirId: 1, birimFiyat: '118.0000', iskontoluFiyat: '112.1000', tutar: '22420.00', birimFiyati: null }, { satirId: 2, birimFiyat: '45.5000', iskontoluFiyat: '43.2250', tutar: '21612.50', birimFiyati: null }],
  toplam: '44032.50', kdvTutari: '8806.50', genelToplam: '52839.00',
};

describe('Teklif sürüm farkı (3635)', () => {
  it('koşullar, yalnız fiyatı değişen kalemler ve genel toplam farkı çıkar; değişmeyen kalem ve alan yoktur', () => {
    const f = surumFarki(S1, S2, true);
    expect(f.kosullar.map((k) => k.alan)).toEqual(['iskonto', 'teslim', 'odeme', 'not']);
    expect(f.kosullar[1]).toEqual({ alan: 'teslim', eski: '30', yeni: '25' });
    expect(f.kalemler).toHaveLength(1);
    expect(f.kalemler[0]).toMatchObject({ satirId: 1, eski: '120.0000', yeni: '118.0000' });
    expect(f.kalemler[0]?.yuzde).toBeCloseTo(-1.667, 2);
    expect(f.toplam).toMatchObject({ eski: '56100.00', yeni: '52839.00' });
    expect(farkVarMi(f)).toBe(true);
  });

  it('aynı değer farklı yazımla (5 ve 5.00) fark sayılmaz; aynı sürüm farksızdır', () => {
    expect(farkVarMi(surumFarki(S2, { ...S2, iskontoOrani: '5.0000', fiyatlar: S2.fiyatlar.map((x) => ({ ...x, birimFiyat: Number(x.birimFiyat).toFixed(2) })) }, true))).toBe(false);
  });

  it('KDV girilmemiş eski sürüm: iki tarafta genel toplam yoksa KDV hariç toplam karşılaştırılır; fiyat değişmemişse fark yok (iki yönlü)', () => {
    const kdvsiz = { ...S1, kdvOrani: null, kdvTutari: null, genelToplam: null };
    const ileri = surumFarki(kdvsiz, S1, true);
    expect(ileri.toplam).toBeNull();
    expect(ileri.kosullar.map((k) => k.alan)).toEqual(['kdv']);
    expect(surumFarki(S1, kdvsiz, true).toplam).toBeNull();
    const degisti = surumFarki(kdvsiz, { ...S1, toplam: '50000.00' }, true);
    expect(degisti.toplam).toMatchObject({ eski: '46750.00', yeni: '50000.00', kdvDahil: false });
    expect(surumFarki(S1, S2, true).toplam?.kdvDahil).toBe(true);
  });

  it('sıfırdan değişimde yüzde yoktur', () => {
    expect(surumFarki({ ...S1, fiyatlar: [{ satirId: 1, birimFiyat: '0.0000', iskontoluFiyat: '0', tutar: '0', birimFiyati: null }] }, S2, true).kalemler[0]?.yuzde).toBeNull();
  });

  it('fiyat görmeyene fiyat, iskonto ve toplam farkı hiç hesaplanmaz; KDV oranı dahil koşul farkı kalır', () => {
    const f = surumFarki(S1, { ...S2, kdvOrani: '10.00' }, false);
    expect(f.kosullar.map((k) => k.alan)).toEqual(['kdv', 'teslim', 'odeme', 'not']);
    expect(f.kosullar[0]).toEqual({ alan: 'kdv', eski: '20.00', yeni: '10.00' });
    expect(f.kalemler).toEqual([]);
    expect(f.toplam).toBeNull();
    expect(JSON.stringify(f)).not.toMatch(/118|120|56100|52839|iskonto/);
  });

  it('sunucunun fiyatsız cevabında (alanlar null) fiyat farkı çıkmaz', () => {
    const gizle = (v: Surum): Surum => ({ ...v, iskontoOrani: null, toplam: null, kdvTutari: null, genelToplam: null, fiyatlar: v.fiyatlar.map((x) => ({ ...x, birimFiyat: null, iskontoluFiyat: null, tutar: null, birimFiyati: null })) });
    const f = surumFarki(gizle(S1), gizle(S2), true);
    expect(f.kalemler).toEqual([]);
    expect(f.toplam).toBeNull();
    expect(f.kosullar.map((k) => k.alan)).toEqual(['teslim', 'odeme', 'not']);
  });

  it('yalnız termin değişince de fark sayılır (boştan tarihe ve tarihten tarihe)', () => {
    const f = surumFarki(S1, { ...S1, terminTarihi: '2026-12-01' }, false);
    expect(f.kosullar).toEqual([{ alan: 'termin', eski: null, yeni: '2026-12-01' }]);
    expect(farkVarMi(f)).toBe(true);
    expect(surumFarki({ ...S1, terminTarihi: '2026-12-01' }, { ...S1, terminTarihi: '2026-12-15' }, true).kosullar).toEqual([{ alan: 'termin', eski: '2026-12-01', yeni: '2026-12-15' }]);
    expect(farkVarMi(surumFarki({ ...S1, terminTarihi: '2026-12-01' }, { ...S1, terminTarihi: '2026-12-01' }, true))).toBe(false);
  });

  // 4687: kalemleri farklı iki sürüm ayrı satır numaraları taşır; kalem kartıyla, kartsızda tanımıyla eşleşir.
  it('T37: eklenen, çıkan ve bilgisi değişen kalem ayrı çıkar; eşleşen kalemin fiyatı karşılaştırılır; sıra ayrıca söylenir', () => {
    const satir = (id: number, sira: number, malzemeNo: number | null, tanim: string, miktar: string): TeklifSatiri => ({ id, sira, malzemeNo, malzemeKodu: null, malzemeAdi: null, aciklamalar: [], tanim, birim: 'adet', miktar, yerlilikOrani: null, siparisBirimi: null });
    const fiyat = (satirId: number, f: string) => ({ satirId, birimFiyat: f, iskontoluFiyat: f, tutar: null, birimFiyati: null });
    const eski = [satir(1, 1, 51, 'Mil', '40.000'), satir(2, 2, null, 'Burc', '5'), satir(3, 3, 53, 'Pul', '7')];
    const e = { ...S1, fiyatlar: [fiyat(1, '10'), fiyat(2, '20'), fiyat(3, '30')] };
    const fark = (yeni: TeklifSatiri[], fiyatlar: string[]) =>
      surumFarki(e, { ...S1, surumNo: 2, fiyatlar: yeni.map((s, i) => fiyat(s.id, fiyatlar[i] ?? '1')) }, true, new Map([...eski, ...yeni].map((s) => [s.id, s])));

    const f = fark([satir(11, 1, 51, 'Mil', '60'), satir(12, 2, null, 'Burc', '5.000'), satir(14, 3, 54, 'Kama', '2')], ['10.00', '18', '9']);
    expect(f.degisen.map((k) => [k.eski?.id ?? null, k.yeni?.id ?? null])).toEqual([[1, 11], [null, 14], [3, null]]);
    expect(f.kalemler).toEqual([{ satirId: 12, eski: '20', yeni: '18', yuzde: -10 }]);
    expect(f.siraDegisti).toBe(false);

    const sirali = fark([satir(11, 1, null, 'Burc', '5'), satir(12, 2, 51, 'Mil', '40'), satir(13, 3, 53, 'Pul', '7')], ['20', '10', '30']);
    expect([sirali.degisen, sirali.kalemler, sirali.siraDegisti, farkVarMi(sirali)]).toEqual([[], [], true, true]);
    expect(farkVarMi(fark(eski.map((s) => ({ ...s, id: s.id + 10 })), ['10', '20', '30']))).toBe(false);
    expect(farkVarMi(fark(eski.map((s) => ({ ...s, id: s.id + 10, aciklama: null, musteriKodu: null })), ['10', '20', '30']))).toBe(false);
    // Yalnız tanımı, birimi, yerlilik oranı, açıklaması ya da müşteri kodu değişen kalem de "aynı" sayılmaz; hiç gelmeyen alan ile null aynıdır.
    for (const yama of [{ tanim: 'Mil h7' }, { birim: 'kg' }, { yerlilikOrani: '60.00' }, { aciklama: 'ORN eloksal' }, { musteriKodu: 'ORN-MK' }]) {
      expect(fark(eski.map((s, i) => ({ ...s, id: s.id + 10, ...(i === 0 ? yama : {}) })), ['10', '20', '30']).degisen).toHaveLength(1);
    }
  });
});
