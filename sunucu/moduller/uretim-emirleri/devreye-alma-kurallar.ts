import { fasonMu, kontrolAdimiMi } from './kurallar.ts';
import { type TabanAdimi, tabanOnculu } from './smartes-tabani-kurallar.ts';

// 4760: SmartES'te ilerlemiş emrin stoğa yansımamış geçmişi. Canlı sayım kendi girdisini düşer ve çıktısını yazar; hesap yalnız kaynağı
// 'gecmis' olan (stoğa yazılmamış) adetten kurulur.
export interface GecmisNeti { saglam: number; hurda: number }
// giren: adımın tükettiği parça (sağlam ve hurda); cikan: adımdan sağlam çıkan.
export interface AdimGecmisi { giren: number; cikan: number }

// Kendi sayımı olmayan adımdan (fason, kontrol) geçen parça, sonrasında sayılandan bilinir: geçen = sonraki adımların en büyük gireni
// (4679 kuralı). Sonrasında sayılan adım yoksa parça onun önünde durur, geçen 0'dır.
export function adimGecmisleri(adimlar: readonly TabanAdimi[], netler: ReadonlyMap<number, GecmisNeti>): Map<number, AdimGecmisi> {
  const sayilan = new Map(adimlar.filter((a) => !fasonMu(a) && !kontrolAdimiMi(a)).map((a) => {
    const n = netler.get(a.id) ?? { saglam: 0, hurda: 0 };
    return [a.id, { giren: n.saglam + n.hurda, cikan: n.saglam }];
  }));
  return new Map(adimlar.map((a, i) => {
    const kendi = sayilan.get(a.id);
    if (kendi !== undefined) return [a.id, kendi];
    const gecen = Math.max(0, ...adimlar.slice(i + 1).map((x) => sayilan.get(x.id)?.giren ?? 0));
    return [a.id, { giren: gecen, cikan: gecen }];
  }));
}

// Adımın önünde, geçmişten kalan parça: öncülden çıkan eksi bu adımın tükettiği. Artı: önünde beklemeli; eksi: bu adımda sayılmış ama
// öncülünde geçmiş karşılığı yok (öncülün canlı sayımla yazılmış parçasını tüketmiş), önündeki stok o kadar fazladır.
export interface OnFark<T> { adim: T; oncul: T; fark: number }
export function onFarklari<T extends TabanAdimi>(adimlar: readonly T[], gecmis: ReadonlyMap<number, AdimGecmisi>): OnFark<T>[] {
  return adimlar.flatMap((adim, i) => {
    const oncul = tabanOnculu(adimlar, i);
    if (oncul === undefined || kontrolAdimiMi(adim)) return [];
    return [{ adim, oncul, fark: (gecmis.get(oncul.id)?.cikan ?? 0) - (gecmis.get(adim.id)?.giren ?? 0) }];
  });
}

// Parça sırasının son sayılan adımı: çıktısı emrin ürünüdür.
export const sonSayilanAdim = <T extends TabanAdimi>(adimlar: readonly T[]): T | undefined => adimlar.filter((a) => !kontrolAdimiMi(a)).at(-1);
export const SON_ADIM_BELIRSIZ = 'Son sayılan adımın ardında adım var; bitmiş parça elle bakılmalı, bu ekrandan girilmez.';

// Sayım farkının geri alınması. saglam: adımın bugünkü net sağlamı; kapanis: bitmiş adımın kapanış adedi; islenen: adımın öncülünden aldığı
// parça (sayılan ya da fasona giden).
export interface GeriAlinacakAdim extends TabanAdimi { opNo: number; saglam: number; kapanis: number | null; islenen: number }
export function farkGeriAlmaDenetimi(adimlar: readonly GeriAlinacakAdim[], farklar: ReadonlyMap<number, number>): { engeller: string[]; uyarilar: string[] } {
  const op = (a: { opNo: number }): string => `OP ${String(a.opNo)}`;
  const engeller = adimlar.flatMap((a) => {
    const fark = farklar.get(a.id) ?? 0;
    const olan = Math.min(a.saglam, a.kapanis ?? a.saglam);
    return fark <= olan ? [] : [`${op(a)} adedi ${String(olan)}; devreye almanın eklediği ${String(fark)} geri alınamaz. Adet arada düzeltilmiş.`];
  });
  const kalan = (a: GeriAlinacakAdim): number => a.saglam - (farklar.get(a.id) ?? 0);
  const uyarilar = adimlar.flatMap((a, i) => {
    const oncul = tabanOnculu(adimlar, i);
    if (oncul === undefined || !farklar.has(oncul.id) || kontrolAdimiMi(a)) return [];
    const islenen = a.islenen - (farklar.get(a.id) ?? 0);
    return islenen <= kalan(oncul) ? [] : [`${op(oncul)} adedi ${String(kalan(oncul))} olur; ${op(a)} ise ${String(islenen)} parça almış görünür.`];
  });
  return { engeller, uyarilar };
}
