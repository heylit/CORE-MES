import { describe, expect, it } from 'vitest';
import { aktarmaGovdesi, aktarmaHatalari, aktarmaOzeti, kaynakKurusu, type AktarmaFormu } from './aktarma-formu.ts';
import { GENEL, type Hucre } from './yil-butcesi.ts';

const F: AktarmaFormu = { kaynakBirim: GENEL, kaynakKalem: 'personel', hedefBirim: '4', hedefKalem: 'personel', bas: '7', bit: '9', tutar: '0,30' };
const H = [7, 8, 9].map((ay) => ({ birimNo: null, kalem: 'personel', ay, tutar: '0.10' })) as unknown as Hucre[];
const ad = (b: string) => (b === GENEL ? 'Şirket geneli' : 'ORN Birim');

describe('Bütçe aktar formu (5502)', () => {
  it('üç aya bölünmüş 0,30 TL bütünüyle aktarılır: kalan sıfırdır, eksi ya da kuruş artığı yazmaz', () => {
    const k = kaynakKurusu(H, F);
    expect(k).toBe(30);
    expect(aktarmaHatalari(F, k)).toEqual({});
    expect(aktarmaOzeti(F, {}, k, ad).sonuc).toBe('₺0,30, kaynakta ₺0 kalır');
    expect(aktarmaHatalari({ ...F, tutar: '0,31' }, k)).toEqual({ tutar: 'Bu aylarda ₺0,30 bütçe var.' });
  });

  it('bakiye o anki birime, kaleme ve aylara göredir; bütçesi olmayan kalemde aşan tutar yine durur', () => {
    expect(kaynakKurusu(H, { ...F, bit: '7' })).toBe(10);
    expect(kaynakKurusu(H, { ...F, kaynakBirim: '4' })).toBe(0);
    expect(kaynakKurusu(H, { ...F, kaynakKalem: '' })).toBeNull();
    expect(aktarmaHatalari(F, 0)).toEqual({ tutar: 'Bu aylarda bütçe yok.' });
  });

  it('eksikler birlikte çıkar; sıfır eksik değil geçersizdir', () => {
    expect(Object.keys(aktarmaHatalari({ ...F, kaynakKalem: '', hedefKalem: '', tutar: '' }, null))).toEqual(['kaynakKalem', 'hedefKalem', 'tutar']);
    expect(aktarmaHatalari({ ...F, tutar: '0' }, 30)).toEqual({ tutar: 'Tutar sıfırdan büyük olmalı.' });
    expect(aktarmaHatalari({ ...F, hedefBirim: GENEL }, 30)).toEqual({ hedefKalem: 'Aynı birim ve kaleme aktarılmaz.' });
  });

  it('gövde ve özet aynı tarafları ve ayları yazar', () => {
    expect(aktarmaGovdesi({ ...F, tutar: '1.250,50' })).toEqual({ kaynak: { birimNo: null, kalem: 'personel' }, hedef: { birimNo: 4, kalem: 'personel' }, tutar: 1250.5, aylar: [7, 8, 9] });
    const o = aktarmaOzeti(F, {}, 30, ad).satirlar.map((x) => x.deger);
    expect(o[0]).toMatch(/^Şirket geneli, /);
    expect(o[1]).toMatch(/^ORN Birim, /);
    expect(o.slice(2)).toEqual(['Temmuz - Eylül', '₺0,30']);
    expect(aktarmaOzeti({ ...F, bit: '7' }, {}, 30, ad).satirlar[2]!.deger).toBe('Temmuz');
  });
});
