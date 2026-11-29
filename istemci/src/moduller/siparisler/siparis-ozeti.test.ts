import { describe, expect, it } from 'vitest';
import { eksikListesi, kalemTutari, siparisOzeti } from './siparis-ozeti.ts';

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
