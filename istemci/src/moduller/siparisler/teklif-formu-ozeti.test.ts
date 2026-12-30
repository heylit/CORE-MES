import { describe, expect, it } from 'vitest';
import { surumFormuOzeti, teklifFormuOzeti } from './teklif-formu-ozeti.ts';

const D = { firma: { ad: 'Örnek Makina Sanayi ve Ticaret Ltd. Şti.' }, baslik: 'Örnek braket', iskontoOrani: '10' };
const kur = (p: Partial<Parameters<typeof teklifFormuOzeti>[0]> = {}) => teklifFormuOzeti({
  d: D, kalemSayisi: 2, fiyatsiz: 0, hatalar: {}, tutar: { toplam: '100', iskontolu: '90' }, paraBirimi: 'TRY', fiyatli: true, duzenleme: null, ...p,
});
const eksikler = (o: ReturnType<typeof kur>) => o.satirlar.filter((x) => x.zorunlu === true && x.deger === null).map((x) => x.ad);

describe('5502 teklif formunun özeti', () => {
  it('eksik kalem bir kez sayılır, her koşulun hatası kendi adıyla yazar', () => {
    expect(eksikler(kur())).toEqual([]);
    expect(eksikler(kur({ d: { firma: null, baslik: ' ', iskontoOrani: '' }, hatalar: { firma: 'x', baslik: 'x', 'satirlar.1.tanim': 'x', 'satirlar.1.miktar': 'x', kdvOrani: 'x', gecerlilik: 'x' } })))
      .toEqual(['Müşteri', 'Konu', 'Kalemler (1/2 tamam)', 'KDV', 'Geçerlilik']);
  });

  it('tutarın KDV hariç ve iskontolu olduğu yazar; tutar yoksa uydurulmaz', () => {
    expect(kur()).toMatchObject({ sonuc: '90,00 TRY', not: '%10 iskontolu, KDV hariç.' });
    expect(kur().satirlar.at(-1)).toMatchObject({ ad: 'İskontosuz tutar', deger: '100,00 TRY' });
    for (const iskontoOrani of ['', '0', '0,00']) expect(kur({ d: { ...D, iskontoOrani } }).not).toBe('KDV hariç.');
    expect(kur({ tutar: { toplam: '100', iskontolu: '100' } }).satirlar.map((x) => x.ad)).toEqual(['Müşteri', 'Konu', 'Kalemler']);
    expect(kur({ fiyatsiz: 2, tutar: { toplam: null, iskontolu: null } })).toMatchObject({ sonuc: 'Tutar yok', not: '2 kalem fiyatsız: yalnız talep açılır.' });
  });

  it('fiyat yetkisi olmayan tutar, para birimi ya da iskonto görmez', () => {
    const o = kur({ fiyatli: false });
    expect(o.sonuc).toBe('2 kalem');
    expect(JSON.stringify(o)).not.toMatch(/TRY|iskonto|KDV|fiyat|tutar/i);
  });

  it('düzenlemede son sürüme göre değişenler ve fiyatsız kalemin sürümü durdurduğu yazar', () => {
    expect(kur({ duzenleme: { surumNo: '1', degisen: [] } }).not).toContain('Sürüm 1 ile aynı.');
    const o = kur({ fiyatsiz: 1, duzenleme: { surumNo: '1', degisen: ['1 kalem eklendi', 'koşullar değişti'] } });
    expect(o.not).toContain('1 kalem eklendi, koşullar değişti.');
    expect(o.not).toContain('fiyat girilince sürüm verilir');
  });

  it('kayıtlı talep "yeni" diye adlandırılmaz', () => {
    expect([kur({ fiyatli: false }).baslik, kur({ fiyatli: false, kayitli: true }).baslik]).toEqual(['Yeni teklif talebi', 'Teklif talebi']);
  });
});

describe('5502 var olan teklife sürümün özeti', () => {
  const surum = (p: Partial<Parameters<typeof surumFormuOzeti>[0]> = {}) => surumFormuOzeti({
    iskontoOrani: '10', kdvOrani: '20', hatalar: {}, tutar: { toplam: '100', iskontolu: '90', kdvDahil: '108' }, paraBirimi: 'TRY', gecilmez: null, ...p,
  });

  it('iskontolu tutar, iskontosuz ve KDV dahil tutar adıyla yazar', () => {
    const o = surum();
    expect(o).toMatchObject({ sonuc: '90,00 TRY', not: '%10 iskontolu, KDV hariç. KDV dahil 108,00 TRY.' });
    expect(o.satirlar.map((x) => [x.ad, x.deger])).toEqual([['İskontosuz tutar', '100,00 TRY'], ['KDV dahil (%20)', '108,00 TRY']]);
  });

  it('verilememe nedeni önce yazar; olmayan tutar uydurulmaz; eksik koşul kendi adıyla yazar', () => {
    const o = surum({ gecilmez: '1 kalemin birim fiyatı yok.', hatalar: { 'fiyatlar.0.birimFiyat': 'x', kdvOrani: 'x' }, tutar: { toplam: null, iskontolu: null, kdvDahil: null } });
    expect(o).toMatchObject({ sonuc: 'Tutar yok', not: '1 kalemin birim fiyatı yok.' });
    expect(o.satirlar.map((x) => [x.ad, x.deger])).toEqual([['KDV', null]]);
  });
});
