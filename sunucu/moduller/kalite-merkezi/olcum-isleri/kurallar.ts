// Açık numunenin kalitedeki işi. `istek` terminaldeki açık isteğidir: yoksa numuneyi ya kalite istemiştir ya da terminal onu kapatmıştır.
export const ILK_PARCA_NEDENI = 'İlk parça';
export const OLCUMLER_DEGISTI = 'Ölçüler siz açtıktan sonra değişti; yeni değerlere bakıp yeniden karar verin.';
export const IS_BITTI = 'Bu iş bitti: kararı verilmiş ya da emri kapanmış.';
export const ILK_PARCA_KAPATTI = 'İlk parça kararıyla kapandı.';
const NOT_UZUNLUGU = 500;

export interface AcikNumune { id: number; uretimEmriId: number; opNo: number; neden: string; istendi: string }

export function ilkParcaNumunesiMi(n: Pick<AcikNumune, 'id' | 'neden'>, istekler: ReadonlyMap<number, boolean>): boolean {
  return istekler.get(n.id) ?? n.neden === ILK_PARCA_NEDENI;
}

// Onaylı kapanışı tamamlanan ya da iptal edilen emre ölçü ve karar yazılmaz; işi listede tutmak onu kapatılamaz yapardı. İlk parça kararı
// numunesini kapatmadan önceki kayıtlarda numune kararsız kalmıştır: terminal isteği kapanmış ve sonrasında ilk parça kararı verilmişse iş bitmiştir.
export function olcumIsiMi(
  n: AcikNumune, g: { emirDurumu: string | undefined; kapanisTamam: boolean; istekler: ReadonlyMap<number, boolean>; sonIlkParcaKarari: string | undefined },
): boolean {
  if (g.emirDurumu === undefined || g.emirDurumu === 'iptal' || g.kapanisTamam) return false;
  if (g.istekler.has(n.id)) return true;
  return g.sonIlkParcaKarari === undefined || Date.parse(g.sonIlkParcaKarari) < Date.parse(n.istendi);
}

// Karar yalnız kendi adımının ilk parça numunesini kapatır; adımsız karar emrin bütün adımlarınındır.
export const kararinKapattiklari = (acik: readonly AcikNumune[], opNo: number | null, istekler: ReadonlyMap<number, boolean>): number[] =>
  acik.filter((n) => (opNo === null || n.opNo === opNo) && ilkParcaNumunesiMi(n, istekler)).map((n) => n.id);

export const kapanisNotu = (gerekce: string | null): string => (gerekce === null ? ILK_PARCA_KAPATTI : `${ILK_PARCA_KAPATTI} ${gerekce}`.slice(0, NOT_UZUNLUGU));

// Eski ekran son ölçüyü göndermez; o karar bugünkü gibi yazılır.
export const goruntuEskiMi = (gorulen: number | null | undefined, guncel: number | null): boolean => gorulen !== undefined && gorulen !== guncel;
