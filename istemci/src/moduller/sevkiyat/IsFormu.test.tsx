import { describe, expect, it } from 'vitest';
import type { Arac, Bekleyen, Nokta } from '#paylasilan/sozlesme/sevkiyat.ts';
import { bekleyenTaslagi, sabitAracUyarisi } from './IsFormu.tsx';

const ARAC: Arac = {
  id: 7, ad: 'Deneme Kamyonet', tur: 'kamyonet', plaka: null, kapasiteKilogram: '1500.00', kapasitePalet: 4, musaitBaslangic: '08:00', musaitBitis: '18:00',
  kilometreMaliyeti: null, saatMaliyeti: null, gunlukMaliyet: null, varsayilanMaliyet: null, aktif: true, surum: 1,
};
const taslak = (agirlikKilogram: string, paletSayisi: string, sabitAracId = '7') => ({ sabitAracId, agirlikKilogram, paletSayisi });

describe('sabitAracUyarisi (sabit aracın kapasitesini aşan yük formda uyarılır)', () => {
  it('sığan yükte ve sabit araç yokken uyarı yok', () => {
    expect(sabitAracUyarisi(taslak('1500', '4'), [ARAC])).toBeUndefined();
    expect(sabitAracUyarisi(taslak('3000', '6', ''), [ARAC])).toBeUndefined();
  });
  it('kg ya da palet aşınca aşılan sınırı yazar', () => {
    expect(sabitAracUyarisi(taslak('3000', '1'), [ARAC])).toBe('Deneme Kamyonet kapasitesini aşıyor (1.500 kg); bu araçla dağıtılamaz, iş havuzda kalır.');
    expect(sabitAracUyarisi(taslak('3000', '6'), [ARAC])).toBe('Deneme Kamyonet kapasitesini aşıyor (1.500 kg, 4 palet); bu araçla dağıtılamaz, iş havuzda kalır.');
  });
});

describe('İşe çevir ilk hâli (3925)', () => {
  const b: Bekleyen = {
    id: 8, kaynak: 'siparis', yon: 'gidis', uretimEmriId: null, emirNo: null, talepId: null, talepNo: null, malzemeNo: 5, malzemeAd: 'Deneme hizmet',
    firmaId: 9, firmaAd: 'Örnek Firma B', noktaId: null, adet: '30.0000', birim: 'kg', istenenTarih: null, hazirZamani: '2026-10-08T09:00:00+03:00', aciklama: null,
  };
  const nokta = (id: number, k: Partial<Nokta> = {}): Nokta => ({
    id, ad: `Örnek nokta ${String(id)}`, tur: 'musteri', enlem: 39.9, boylam: 32.7, adres: null, durakSuresiDakika: 15, aktif: true, firmaId: 9, surum: 1, ...k,
  }) as Nokta;

  it('kaydın noktası boşsa firmaya sonradan açılan aktif nokta seçili gelir; pasif ve fabrika seçilmez; açıklama birimle yazılır', () => {
    expect(bekleyenTaslagi(b, '2026-10-08', [nokta(4, { aktif: false }), nokta(1, { tur: 'fabrika' }), nokta(6)]).birakisNoktasiId).toBe('6');
    expect(bekleyenTaslagi(b, '2026-10-08', [nokta(6, { firmaId: 10 })]).birakisNoktasiId).toBe('');
    expect(bekleyenTaslagi({ ...b, noktaId: 3 }, '2026-10-08', [nokta(6)]).birakisNoktasiId).toBe('3');
    expect(bekleyenTaslagi(b, '2026-10-08', []).aciklama).toBe('Deneme hizmet · 30 kg');
  });
});
