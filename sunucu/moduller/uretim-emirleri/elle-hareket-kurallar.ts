// 4248 E1: web'den saatle üretim girişinin saf kuralları. Giriş terminal komutlarından geçer; burada yalnız girişe özgü sınırlar.

export const ELLE_ACIK_ADIM = 'Bu adım terminalde açık; üretimi terminalden bitirin ya da adım kapandıktan sonra girin.';
export const ELLE_BITMIS_ADIM = 'Bu adım bitmiş; elle giriş yalnız başlamamış adıma yapılır. Adetler yanlışsa düzeltme yapın.';
export const ELLE_FASON = 'Fason adıma elle üretim girilmez; fason gidiş ve dönüşü Fason ekranından girilir.';
export const ELLE_ISTASYONSUZ = 'İstasyonu atanmamış adıma üretim girilmez; önce adımın kaynağını seçin.';
export const ELLE_ZAMAN_SIRASI = 'Başlangıç bitişten önce olmalı.';
export const ELLE_ZAMAN_ILERI = 'Bitiş şu andan ileri olamaz.';
export const ELLE_ZAMAN_ESKI = 'Elle giriş en çok 31 gün öncesine yapılır; daha eski iş için Geçmiş girişi kullanın.';
export const ELLE_SURE_UZUN = 'Bir giriş en çok 7 gün sürebilir; daha uzun işi parçalara bölün.';
export const ELLE_HURDA_NEDENI = 'Hurda girilen satırda hurda nedeni seçilmelidir.';
export const ELLE_NEDEN_FAZLA = 'Hurda girilmeyen satırda hurda nedeni olmaz.';
export const ELLE_OPERATOR = 'Operatör bulunamadı ya da pasif.';
export const ELLE_BOS = 'Sağlam ya da hurda adedi girin.';

const GUN_MS = 24 * 60 * 60 * 1000;

export function elleZamanIhlali(simdiMs: number, baslangic: string, bitis: string): { ileti: string; alan: 'baslangic' | 'bitis' } | null {
  const b = Date.parse(baslangic);
  const s = Date.parse(bitis);
  if (!(b < s)) return { ileti: ELLE_ZAMAN_SIRASI, alan: 'bitis' };
  // Komut anı şu andan ileri olamaz (kayitAniIhlali); ileti burada girişe özgüdür.
  if (s > simdiMs) return { ileti: ELLE_ZAMAN_ILERI, alan: 'bitis' };
  if (b < simdiMs - 31 * GUN_MS) return { ileti: ELLE_ZAMAN_ESKI, alan: 'baslangic' };
  if (s - b > 7 * GUN_MS) return { ileti: ELLE_SURE_UZUN, alan: 'bitis' };
  return null;
}

export function elleAdetIhlali(g: { saglam: number; hurda: number; hurdaNedeniId: number | null }): { ileti: string; alan: 'saglam' | 'hurdaNedeniId' } | null {
  if (g.saglam === 0 && g.hurda === 0) return { ileti: ELLE_BOS, alan: 'saglam' };
  if (g.hurda > 0 && g.hurdaNedeniId === null) return { ileti: ELLE_HURDA_NEDENI, alan: 'hurdaNedeniId' };
  if (g.hurda === 0 && g.hurdaNedeniId !== null) return { ileti: ELLE_NEDEN_FAZLA, alan: 'hurdaNedeniId' };
  return null;
}

export function elleAdimIhlali(a: { durum: 'bekliyor' | 'calisiyor' | 'tamam'; fason: boolean; istasyonId: number | null }): string | null {
  if (a.fason) return ELLE_FASON;
  if (a.istasyonId === null) return ELLE_ISTASYONSUZ;
  if (a.durum === 'calisiyor') return ELLE_ACIK_ADIM;
  if (a.durum === 'tamam') return ELLE_BITMIS_ADIM;
  return null;
}
