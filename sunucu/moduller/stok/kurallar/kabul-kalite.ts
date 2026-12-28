// Mal kabul ve kalite kararı: kararı sonradan verilmiş lot düzeltmede yerini yeni lota bırakmaz; elle yazılan fason dönüşü firmadaki kaliteyle girer.
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { birimli, type KaliteHareketi } from './eksi-kalite.ts';
import { kaliteyeDagit } from './fason.ts';
import { binde } from './ortak.ts';

export interface EskiKabulSatiri {
  malzemeId: number; malzemeAdi: string; birim: string | null; miktar: string; konumId: number | null; partiId: number | null; lotNo: string | null;
  tedarikciPartiNo: string | null; dokumNo: string | null; sertifikaNo: string | null;
  // Lottan girişten sonra karar almış ve serbest bırakılmamış miktar; lota bugüne kadar giren toplam.
  kararAlan: bigint; lotaGiren: bigint;
}
interface PartiBilgisi { tedarikciPartiNo?: string | null | undefined; dokumNo?: string | null | undefined; sertifikaNo?: string | null | undefined }
export interface DogruKabulSatiri { malzemeId: number; miktar: string; konumId: number | null; partiId: number | null; parti: PartiBilgisi | null }

export interface KabulKaliteEngeli { ileti: string; alan: string }
const YENIDEN_GIRIN = "belgeyi iptal edip doğrusuyla yeniden girin; reddi yeni lotta Kalite Merkezi'nde yeniden verin.";
const kararliLot = (e: EskiKabulSatiri): string => `${e.malzemeAdi}: ${e.lotNo ?? 'bu'} lotundan ${birimli(e.kararAlan, e.birim)} reddedildi, karar bekliyor ya da şartlı kabul edildi`;

// Doğru satır (sıra no) → eski satır (sıra no), yalnız kararı olan lotlarda. Gövdede eski satırın kimliği yoktur: aynı kartın satırları sırayla
// eşlenir, bu yüzden kararı olan kartta satır sayısı değişmez.
// Kabulün tamamı kalkıyorsa (iptal, 0, başka kart) lot boşalır: kararı alan parça da o kabulle gelmemiştir.
export function kararliSatirEslemesi(eski: readonly EskiKabulSatiri[], dogru: readonly DogruKabulSatiri[]): { esleme: Map<number, number>; bosalanlar: number[] } | { engel: KabulKaliteEngeli } {
  const esleme = new Map<number, number>();
  const kalan = new Map<number, bigint>();
  const no = <T extends { malzemeId: number }>(l: readonly T[], m: number): number[] => l.flatMap((x, i) => (x.malzemeId === m ? [i] : []));
  for (const m of new Set(eski.filter((e) => e.kararAlan > 0n).map((e) => e.malzemeId))) {
    const eskiler = no(eski, m), dogrular = no(dogru, m);
    const kararli = eski[eskiler.find((i) => eski[i]!.kararAlan > 0n)!]!;
    if (dogrular.length > 0 && dogrular.length !== eskiler.length) return { engel: { ileti: `${kararliLot(kararli)}; bu malzemenin satırı eklenemez ya da silinemez. Gelmeyen satırın miktarını 0 yazın.`, alan: 'satirlar' } };
    for (const [sira, i] of eskiler.entries()) {
      const e = eski[i]!, d = dogrular[sira];
      if (e.kararAlan <= 0n || e.partiId === null) continue;
      kalan.set(e.partiId, (kalan.get(e.partiId) ?? e.lotaGiren) - binde(e.miktar) + binde(d === undefined ? '0' : dogru[d]!.miktar));
      if (d === undefined) continue;
      const y = dogru[d]!, alan = `satirlar.${String(d)}`;
      if (y.partiId !== null && y.partiId !== e.partiId) return { engel: { ileti: `${kararliLot(e)}; satır başka lota yazılamaz.`, alan: `${alan}.partiId` } };
      const farkli = (['tedarikciPartiNo', 'dokumNo', 'sertifikaNo'] as const).find((k) => (y.parti?.[k] ?? '') !== '' && y.parti?.[k] !== e[k]);
      if (farkli !== undefined) return { engel: { ileti: `${kararliLot(e)}; lotun parti, döküm ve sertifika numarası değişmez. Yanlışsa ${YENIDEN_GIRIN}`, alan: `${alan}.parti` } };
      if (y.konumId !== null && y.konumId !== e.konumId && binde(y.miktar) !== 0n) return { engel: { ileti: `${kararliLot(e)}; kabul yeri bu belgede değişmez. Parçayı Stok Merkezi'nden taşıyın.`, alan: `${alan}.konumId` } };
      esleme.set(d, i);
    }
  }
  for (const [partiId, lotta] of kalan) {
    if (lotta <= 0n) continue;
    const i = eski.findIndex((e) => e.partiId === partiId), e = eski[i]!, d = [...esleme].find(([, x]) => x === i)?.[0];
    const belgeden = [...esleme].some(([y, x]) => eski[x]!.partiId === partiId && binde(dogru[y]!.miktar) > 0n);
    const yol = belgeden ? `Doğrusu buysa ${YENIDEN_GIRIN}` : 'Lota giren öbür kabulü önce düzeltin.';
    if (lotta < e.kararAlan) return { engel: { ileti: `${kararliLot(e)}; lotta ${birimli(lotta, e.birim)} kalamaz. ${yol}`, alan: d === undefined ? 'satirlar' : `satirlar.${String(d)}.miktar` } };
  }
  const bosalanlar = [...kalan].flatMap(([partiId, lotta]) => (lotta <= 0n ? [partiId] : []));
  return { esleme: new Map([...esleme].filter(([, i]) => !bosalanlar.includes(eski[i]!.partiId!))), bosalanlar };
}
export const kararliLotUyarisi = (e: EskiKabulSatiri): string => `${kararliLot(e)}. Düzeltme aynı lota yazıldı, karar değişmedi.`;

export const bosalanLotUyarisi = (e: EskiKabulSatiri): string => `${kararliLot(e)}. Kabul kalkınca bu parça da stoktan çıktı; yeniden girilen kabulde Kalite Merkezi'nde yeniden karar verin.`;
// Üretimin yazdığı kararı sayım ve ayırma kaydı da taşır; belge onu geri alsaydı parça stokta sağlam kalır, kaydı ayrılmış derdi.
export const uretiminKarariMi = (hareketler: readonly KaliteHareketi[]): boolean => hareketler.some((h) => (h.uretimEmriId ?? null) !== null);
export const uretimdekiLotUyarisi = (e: EskiKabulSatiri): string => `${kararliLot(e)}. Lot üretime girdiği için bu parça kabulle birlikte stoktan çıkmadı; kararı değişmedi.`;
export const REDDIN_CIKISI_VAR = (e: EskiKabulSatiri): string => `${kararliLot(e)} ve bir bölümü stoktan çıktı; kabulü kaldırılamaz. Önce bu parçanın çıkışını Stok Merkezi'nde geri alın.`;

// Gönderimi kayıtlı olmayan fason dönüşü. null: firmadakinin hepsi serbest, satır bugünkü yoldan yazılır. Kapıya gelen mal geri çevrilmez:
// firmadakinden fazlası serbest sayılır ve eksi onayı ister.
export function elleDonusPaylari(satirlar: readonly { kaliteDurumu: KaliteDurumu; miktar: string }[], miktar: bigint): { kaliteDurumu: KaliteDurumu; miktar: bigint }[] | null {
  if (satirlar.every((s) => s.kaliteDurumu === 'serbest' || binde(s.miktar) <= 0n)) return null;
  const tam = kaliteyeDagit(satirlar, miktar);
  if (tam !== null) return tam;
  const kusurlu = satirlar.filter((s) => s.kaliteDurumu !== 'serbest' && binde(s.miktar) > 0n);
  const toplam = kusurlu.reduce((t, s) => t + binde(s.miktar), 0n);
  return [...kaliteyeDagit(kusurlu, toplam)!, { kaliteDurumu: 'serbest', miktar: miktar - toplam }];
}
export const ELLE_DONUS_ETIKETE_BAKIN = 'Dönen parçanın etiketine bakın; sağlamsa Kalite Merkezi\'nde serbest bırakılır.';
