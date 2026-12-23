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
