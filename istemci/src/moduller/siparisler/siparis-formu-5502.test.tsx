import { describe, expect, it } from 'vitest';
import { siparisFormuOzeti } from './siparis-formu-ozeti.ts';
import { siparisOzeti } from './siparis-ozeti.ts';

const D = { firma: { ad: 'Örnek Makina Sanayi ve Ticaret Ltd. Şti.' }, musteriSiparisNo: '', termin: '2027-01-15', kdvOrani: '20', gerekce: '' };
const kur = (p: Partial<Parameters<typeof siparisFormuOzeti>[0]> = {}) => siparisFormuOzeti({
  d: D, hatalar: {}, tutar: siparisOzeti([{ miktar: '2', birimFiyat: '10' }, { miktar: '3', birimFiyat: '' }], '20'), paraBirimi: 'TRY', odeme: null, fiyatGorur: true, yeniSurum: false, yeni: true, ...p,
});
const satir = (o: ReturnType<typeof kur>, ad: string) => o.satirlar.find((x) => x.ad.startsWith(ad));

describe('5502 sipariş formunun özeti', () => {
  it('eksik kalem sayılır; aynı kalemin iki hatası bir kalemdir; teslim takvimi satırının hatası da o kalemindir', () => {
    const o = kur({ hatalar: { 'satirlar.1.kart': 'x', 'satirlar.1.teslimTakvimi.0.adet': 'x' } });
    expect(satir(o, 'Kalemler')).toMatchObject({ ad: 'Kalemler (1/2 tamam)', deger: null, zorunlu: true });
    expect(satir(kur(), 'Kalemler')).toMatchObject({ ad: 'Kalemler', deger: '2 kalem' });
  });

  it('tutar yalnız fiyatı görende yazar; fiyatsız kalem söylenir, tutar uydurulmaz', () => {
    expect(kur()).toMatchObject({ baslik: 'Genel toplam', sonuc: '24,00 TRY', not: '1 kalem fiyatsız; onaylanmaz' });
    const fiyatsiz = kur({ tutar: siparisOzeti([{ miktar: '2', birimFiyat: '' }], '20') });
    expect([fiyatsiz.sonuc, satir(fiyatsiz, 'Ara toplam')]).toEqual(['Tutar yok', undefined]);
    const gormeyen = kur({ fiyatGorur: false });
    expect(gormeyen.sonuc).toBe('2 kalem');
    expect(JSON.stringify(gormeyen)).not.toMatch(/TRY|fiyat|KDV/);
  });

  it('boş KDV eksiktir; değişiklik nedeni yalnız yeni sürümde sorulur', () => {
    expect(satir(kur({ d: { ...D, kdvOrani: ' ' } }), 'KDV')).toMatchObject({ deger: null, zorunlu: true, git: 'kdv' });
    expect(satir(kur(), 'Değişiklik')).toBeUndefined();
    expect(satir(kur({ yeniSurum: true, hatalar: { gerekce: 'x' } }), 'Değişiklik')).toMatchObject({ deger: null, zorunlu: true });
    expect(satir(kur({ yeniSurum: true }), 'Değişiklik')).toMatchObject({ deger: 'yazıldı' });
  });
});
