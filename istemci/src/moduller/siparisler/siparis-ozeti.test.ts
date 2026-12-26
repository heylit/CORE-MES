import { describe, expect, it } from 'vitest';
import { eksikListesi, kalemTutari, siparisOzeti, teklifOzeti } from './siparis-ozeti.ts';

describe('sipariş özeti ön hesabı (3903)', () => {
  it('virgüllü ve noktalı girdiyi kayma olmadan çarpar, iki haneye yuvarlar', () => {
    expect(kalemTutari({ miktar: '3', birimFiyat: '0,1' })).toBe('0.30');
    expect(kalemTutari({ miktar: '1,5', birimFiyat: '12,5' })).toBe('18.75');
    expect(kalemTutari({ miktar: '1.000,5', birimFiyat: '2' })).toBe('2001.00');
    expect(kalemTutari({ miktar: '0,333', birimFiyat: '0,015' })).toBe('0.00');
    expect(kalemTutari({ miktar: '7', birimFiyat: '0,005' })).toBe('0.04');
  });

  it('boş, belirsiz ya da sayı olmayan girdi tutar vermez', () => {
    expect(kalemTutari({ miktar: '', birimFiyat: '5' })).toBeNull();
    expect(kalemTutari({ miktar: '10', birimFiyat: '' })).toBeNull();
    expect(kalemTutari({ miktar: '1.000', birimFiyat: '5' })).toBeNull();
    expect(kalemTutari({ miktar: 'on', birimFiyat: '5' })).toBeNull();
  });

  it('ara toplam, KDV ve genel toplam; fiyatsız kalem sayılır, toplama girmez', () => {
    const o = siparisOzeti([{ miktar: '120', birimFiyat: '18,40' }, { miktar: '40', birimFiyat: '' }], '20');
    expect(o).toEqual({ kalemSayisi: 2, fiyatsiz: 1, araToplam: '2208.00', kdvTutari: '441.60', genelToplam: '2649.60' });
  });

  // 5254: kâğıttaki satırlar kuruşa yuvarlı basılır; toplam onların toplamıdır, sunucununkiyle aynı.
  it('toplam, kuruşa yuvarlanmış satırların toplamıdır; KDV toplamdan', () => {
    const kilo = { miktar: '1,5', birimFiyat: '3,33' };
    expect(siparisOzeti([kilo, kilo], '20')).toMatchObject({ araToplam: '10.00', kdvTutari: '2.00', genelToplam: '12.00' });
    const adet = { miktar: '3', birimFiyat: '1,2350' };
    expect(siparisOzeti([adet, adet, adet], '20')).toMatchObject({ araToplam: '11.13', kdvTutari: '2.23', genelToplam: '13.36' });
  });

  it('teklif: iskonto birim fiyattan düşer, dört ondalığa yuvarlanır; satır kuruşa', () => {
    const kilo = { miktar: '1,5', birimFiyat: '3,33' };
    // 3,33 x 0,93 = 3,0969; x 1,5 = 4,64535 -> 4,65; iki satır 9,30 (yuvarlamadan toplansa 9,29).
    expect(teklifOzeti([kilo, kilo], '7', '20')).toEqual({ toplam: '10.00', iskontolu: '9.30', kdvDahil: '11.16' });
    // 1,2345 x 0,93 = 1,148085 -> 1,1481; dört ondalığa yuvarlanmasa 1148,09 çıkardı.
    expect(teklifOzeti([{ miktar: '1000', birimFiyat: '1,2345' }], '7', '20').iskontolu).toBe('1148.10');
    expect(teklifOzeti([kilo], '', '')).toEqual({ toplam: '5.00', iskontolu: '5.00', kdvDahil: null });
    expect(teklifOzeti([kilo], '1.234', '20')).toEqual({ toplam: '5.00', iskontolu: null, kdvDahil: null });
    expect(teklifOzeti([kilo, { miktar: '2', birimFiyat: '' }], '0', '20')).toEqual({ toplam: null, iskontolu: null, kdvDahil: null });
  });

  it('teklif: satış birimiyle girilen kalemde iskonto kalemin birimindeki fiyattan düşer', () => {
    // 100'lük koli 12,34: adedi 0,1234, %7 iskontoyla 0,1148; 100.000 adet 11.480,00 (koli fiyatından düşülse 11.476,20).
    const koli = { miktar: '1000', birimFiyat: '12,34' };
    for (const katsayi of ['100', '100.000']) {
      expect(teklifOzeti([{ ...koli, katsayi }], '7', '20')).toEqual({ toplam: '12340.00', iskontolu: '11480.00', kdvDahil: '13776.00' });
    }
    expect(teklifOzeti([koli], '7', '20').iskontolu).toBe('11476.20');
  });

  it('fiyatlı kalem yoksa tutar null; KDV okunamazsa yalnız ara toplam', () => {
    expect(siparisOzeti([{ miktar: '5', birimFiyat: '' }], '20')).toEqual({ kalemSayisi: 1, fiyatsiz: 1, araToplam: null, kdvTutari: null, genelToplam: null });
    expect(siparisOzeti([{ miktar: '2', birimFiyat: '10' }], '')).toEqual({ kalemSayisi: 1, fiyatsiz: 0, araToplam: '20.00', kdvTutari: null, genelToplam: null });
  });

  it('eksik listesi alan adıyla, kalem hatası kalem numarasıyla ve tekrarsız', () => {
    const l = eksikListesi(
      { firma: 'Firma seçin.', 'satirlar.1.kart': 'Malzeme kartı seçin.', 'satirlar.1.miktar': 'Miktar zorunlu.', bilinmeyen: 'Bir şey eksik.' },
      (a) => (a === 'firma' ? 'Müşteri' : null),
    );
    expect(l).toEqual(['Müşteri: Firma seçin.', 'Kalem 2: Malzeme kartı seçin.', 'Kalem 2: Miktar zorunlu.', 'Bir şey eksik.']);
  });
});
