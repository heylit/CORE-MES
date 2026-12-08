import { emirKapali, kalemAnahtari, type Kalem, type MatrisAdimi, type MatrisEmri } from './adim-matrisi.ts';

// 4292: Hazırlık listesi. Satır açık üretim adımı, sütun hazırlık maddesi. Adım Durumu matrisinin okuduğu uçtan beslenir (sunucu değişmez).
// Bitmiş adım hazırlık sormaz; kapalı emir listede yok.
export const acikAdimMi = (a: MatrisAdimi): boolean => a.durum !== 'tamam';

export interface EmirGrubu { emir: MatrisEmri; kalemler: Kalem[] }
export function listeGruplari(emirler: readonly MatrisEmri[]): EmirGrubu[] {
  return emirler.flatMap((e) => {
    if (emirKapali(e)) return [];
    const kalemler = e.adimlar.filter(acikAdimMi).map((a): Kalem => ({ anahtar: kalemAnahtari(e.emirId, a.isEmriId), emir: e, adim: a }));
    return kalemler.length === 0 ? [] : [{ emir: e, kalemler }];
  });
}
