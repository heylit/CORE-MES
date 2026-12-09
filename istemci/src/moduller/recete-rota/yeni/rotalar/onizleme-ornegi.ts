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

// 4309 D2b: üç katlı ağaç. K1 (13) altında K1.1 (14) ve onun altında K1.1.1 (15); K2 (16) altında K2.1 (17). Derinlik 3.
export function ucKatOrnegi(ek: Partial<PatlatmaOnizlemeCevabi> = {}): PatlatmaOnizlemeCevabi {
  const kok = onizlemeOrnegi().dugumler.find((d) => d.dugum === '0')!;
  const d = (dugum: string, dal: string, katman: number, id: number, kod: string, ad: string, kokBasina: string, tuketen: { dugum: string; dal: string | null; emirOpNo: number }, opNo: number) => ({
    dugum, dal, katman, malzeme: urun(id, kod, ad, 'yari'), revizyon: { id: id * 10, harf: 'A' }, kokBasina,
    tuketen: { ...tuketen, kaynakOpNo: 10 }, adimlar: [{ kaynakOpNo: 10, emirOpNo: opNo, ad: `Adım ${dal}`, yer: null, ...sayi(kokBasina) }],
  });
  return {
    ...onizlemeOrnegi(), derinlik: 3,
    dugumler: [
      d('0.1.1.1', 'K1.1.1', 3, 15, 'YM-0015', 'Örnek pim', '12', { dugum: '0.1.1', dal: 'K1.1', emirOpNo: 1110 }, 1111),
      d('0.1.1', 'K1.1', 2, 14, 'YM-0014', 'Örnek burç', '6', { dugum: '0.1', dal: 'K1', emirOpNo: 1020 }, 1110),
      d('0.1', 'K1', 1, 13, 'YM-0013', 'Örnek mil', '2', { dugum: '0', dal: null, emirOpNo: 10 }, 1020),
      d('0.2.1', 'K2.1', 2, 17, 'YM-0017', 'Örnek pul', '4', { dugum: '0.2', dal: 'K2', emirOpNo: 2010 }, 2110),
      d('0.2', 'K2', 1, 16, 'YM-0016', 'Örnek kapak', '1', { dugum: '0', dal: null, emirOpNo: 10 }, 2010),
      kok,
    ],
    ...ek,
  };
}
