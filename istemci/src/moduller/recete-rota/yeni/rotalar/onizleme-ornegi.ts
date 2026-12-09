import type { PatlatmaOnizlemeCevabi } from '#paylasilan/sozlesme/rota.ts';

// Patlamış rota önizlemesinin uydurma cevabı (1476-F testleri): kök 11 (Rev A, 71), alt parça 13 (K1, kök başına 2), onun altı 14 (K1.1, 6).
// 2557 malzeme alanları: kayıpsız adet (fire payı yok), giren ve yan ürün yok.
const sayi = (adet: string) => ({ hedef: { kokBasina: adet, siparis: adet }, adet: { kokBasina: adet, siparis: adet }, cikanAdet: { kokBasina: adet, siparis: adet }, cikti: 'urun' as const, araHal: null, girenler: [], yanUrunler: [], ayrinti: null });
// 3960: kökün adımında rotada girilen ayrıntı (süre, talimat, şartname); alt parçalarda ayrıntı yok (null).
export const ORNEK_AYRINTI = {
  operasyonTipi: { id: 3, kod: 'TOR', ad: 'Tornalama', kisaltma: 'TOR', aktif: true }, hazirlikDk: '15', ayarSuresiDk: '25', birimSureDk: '6.5',
  islemSuresiDk: '5.9', degisimSuresiDk: '0.6', teorikSureDk: '46.5', terminGun: null, firePayiYuzde: '2', cevrimdeParca: 1, kontrolTuru: 'gkk' as const, kontrolDisi: false,
  ilkParca: 'her_kurulum' as const,
  ekipman: [{ tur: 'olcu_aleti' as const, malzeme: null, aletTuru: { id: 4, ad: 'Kumpas' }, aciklama: null, adet: 1, asama: 'isleme' as const }],
  talimat: { surum: 2, metin: 'Aynayı sıfırla\nİlk parçayı ölç' }, sartnameler: [{ id: 7, kod: 'SRT-0007', ad: 'Genel tolerans' }],
};
const urun = (id: number, kod: string, ad: string, tur: string) => ({ id, stokKodu: kod, ad, tur, stokBirimi: 'adet', onayDurumu: 'onayli' });
export function onizlemeOrnegi(ek: Partial<PatlatmaOnizlemeCevabi> = {}): PatlatmaOnizlemeCevabi {
  return {
    kokRevizyon: { id: 71, harf: 'A' }, miktar: '1', ileti: null, engel: null, derinlik: 2, seviye: null, hammaddeToplami: [],
    dugumler: [
      { dugum: '0.1.1', dal: 'K1.1', katman: 2, malzeme: urun(14, 'YM-0014', 'Örnek burç', 'yari'), revizyon: { id: 91, harf: 'A' }, kokBasina: '6',
        tuketen: { dugum: '0.1', dal: 'K1', kaynakOpNo: 10, emirOpNo: 1020 }, adimlar: [{ kaynakOpNo: 10, emirOpNo: 1010, ad: 'Torna', yer: 'Torna hücresi', ...sayi('6') }] },
      { dugum: '0.1', dal: 'K1', katman: 1, malzeme: urun(13, 'YM-0013', 'Örnek mil', 'yari'), revizyon: { id: 81, harf: 'B' }, kokBasina: '2',
        tuketen: { dugum: '0', dal: null, kaynakOpNo: 10, emirOpNo: 10 }, adimlar: [{ kaynakOpNo: 10, emirOpNo: 1020, ad: 'Freze', yer: null, ...sayi('2') }] },
      { dugum: '0', dal: null, katman: 0, malzeme: urun(11, 'MM-0011', 'Örnek gövde', 'mamul'), revizyon: { id: 71, harf: 'A' }, kokBasina: '1',
        tuketen: null, adimlar: [{ kaynakOpNo: 10, emirOpNo: 10, ad: 'Tornalama', yer: 'Montaj', ...sayi('1'), ayrinti: ORNEK_AYRINTI }] },
    ],
    ...ek,
  };
}
