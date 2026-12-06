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

// E1b: satırdaki Düzelt. Yalnız terminal ya da elle yazılmış sağlam/hurda sayımı düzeltilir; başka yolun kendi geri alması vardır
// (SmartES kendi kaydında, Kalite Merkezi kararında, Geçmiş giriş Geri al'da: düzeltmeden sonra Geri al eski adedi ters yazardı).
export const DUZELT_SAYIM_YOK = 'Düzeltilecek sayım bulunamadı.';
export const DUZELT_TUR = 'Yalnız sağlam ve hurda sayımı düzeltilir.';
export const DUZELT_DUZELTME = 'Düzeltme ve kalite kararı satırı düzeltilmez; asıl sayım satırını düzeltin.';
export const DUZELT_KALITE = 'Hatalı parça kararıyla yazılan sayım Kalite Merkezi\'nde düzeltilir.';
export const DUZELT_SMARTES = 'SmartES sayımı SmartES üzerinden düzeltilir.';
export const DUZELT_GECMIS = 'Geçmiş girişle yazılan sayım, Geçmiş girişin Geri al\'ıyla düzeltilir.';
export const DUZELT_KAYNAKSIZ = 'Kaynağı ya da adımı bilinmeyen eski sayım burada düzeltilmez.';
export const DUZELT_EMIR = 'İptal edilmiş ya da arşivdeki emrin sayımı düzeltilmez.';
export const DUZELT_YETKI = 'Terminal sayımını düzeltmek için sayım düzeltme yetkisi gerekir.';
export const DUZELT_DEGISIKLIK_YOK = 'Adet ve hurda nedeni aynı; değişiklik yok.';
export const DUZELT_SONRAKI = 'Sonraki adım bu adetten fazlasını işledi; önce onu düzeltin.';
export const DUZELT_EKSI = 'Adımın toplamı eksiye inemez.';

export interface DuzeltilecekSayimOzeti {
  tur: string; duzeltme: boolean; kaynak: string | null; kaliteAdimi: boolean; isEmriId: number | null;
}

export function elleDuzeltmeIhlali(s: DuzeltilecekSayimOzeti, emir: { durum: string; arsiv: boolean }): string | null {
  if (s.tur !== 'saglam' && s.tur !== 'hurda') return DUZELT_TUR;
  if (s.duzeltme) return DUZELT_DUZELTME;
  if (s.kaliteAdimi) return DUZELT_KALITE;
  if (s.kaynak === 'smartes') return DUZELT_SMARTES;
  if (s.kaynak === 'gecmis') return DUZELT_GECMIS;
  if ((s.kaynak !== 'terminal' && s.kaynak !== 'elle') || s.isEmriId === null) return DUZELT_KAYNAKSIZ;
  if (emir.durum === 'iptal' || emir.arsiv) return DUZELT_EMIR;
  return null;
}

// Elle yazılan sayımı üretim ekleyen düzeltir; terminal sayımı bugün olduğu gibi sayım düzeltme yetkisi ister (yetki genişlemez).
export function elleDuzeltmeYetkiIhlali(kaynak: string | null, sayimDuzeltebilir: boolean): string | null {
  return kaynak === 'terminal' && !sayimDuzeltebilir ? DUZELT_YETKI : null;
}

// Sonraki adımın işlediği girenini aşmamalı: düzeltmeden önce de aşan adım (eski veri) düzeltmeyle daha çok aşmadıkça engel değildir.
export function sonrakiAsimIhlali(once: ReadonlyMap<number, number>, sonra: ReadonlyMap<number, number>): string | null {
  for (const [id, asim] of sonra) if (asim > (once.get(id) ?? 0)) return DUZELT_SONRAKI;
  return null;
}
