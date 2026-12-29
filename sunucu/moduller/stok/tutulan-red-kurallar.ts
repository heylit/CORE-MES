import { binde, bindenMetin } from './kurallar.ts';
import type { LotPayi } from './red-paylari-kurallar.ts';

// 5383: lot reddinin uygunsuzluğun tuttuğu parçadan alabileceği. Emrin kendi lotundaki payın hepsi, ortak lotta emrin payı kadarı: uygunsuzluk
// lotu iş adı yazmadan ayırdığından emrin konumdaki serbest neti parça kırmızıyken de durur. Emri yazılı pay o emrindir.
export interface Kirmizi { malzemeId: number; partiId: number; statuId: number | null; emrinLotu: boolean; net: string }
interface Serbest { malzemeId: number; partiId: number | null; statuId: number | null; miktar: string }
export function tutulanSatirlar(kirmizilar: readonly Kirmizi[], paylar: readonly LotPayi[], emirler: readonly number[], serbestler: readonly Serbest[]): (Serbest & { pay: LotPayi })[] {
  return kirmizilar.flatMap((k) => {
    const emrin = (p: LotPayi): boolean => p.uretimEmriId !== null && emirler.includes(p.uretimEmriId);
    const lotun = paylar.filter((p) => p.partiId === k.partiId && p.statuId === k.statuId && (k.emrinLotu || p.uretimEmriId === null || emrin(p)));
    const topla = (l: readonly LotPayi[]): bigint => l.reduce((t, p) => t + p.miktar, 0n);
    const serbest = serbestler.filter((s) => s.malzemeId === k.malzemeId && s.partiId === k.partiId && s.statuId === k.statuId).reduce((t, s) => t + binde(s.miktar), 0n);
    let kalan = k.emrinLotu ? topla(lotun) : binde(k.net) + topla(lotun.filter(emrin)) - serbest;
    return [...lotun].sort((a, b) => Number(emrin(b)) - Number(emrin(a))).flatMap((pay) => {
      const miktar = pay.miktar < kalan ? pay.miktar : kalan;
      if (miktar <= 0n) return [];
      kalan -= miktar;
      return [{ malzemeId: k.malzemeId, partiId: k.partiId, statuId: k.statuId, miktar: bindenMetin(miktar), pay }];
    });
  });
}

// Bırakmayan kararla (Hurda gibi) kapanmış uygunsuzluğun, lot reddiyle kırmızı olmuş parçadan ayırdığı. hareketId: ayrıldığı andaki son stok hareketi;
// parti ve statü başına bugün duranı. Kırmızı satırdan sonra çıkan, önce hurdaya ayrılandan çıkmış sayılır.
interface PartiStatu { partiId: number; statuId: number | null }
export interface HurdayaAyrilan extends PartiStatu { hareketId: number; miktar: bigint }
export function duranHurda(ayrilanlar: readonly HurdayaAyrilan[], cikanlar: readonly HurdayaAyrilan[], yer: PartiStatu): bigint {
  const buYerin = (l: readonly HurdayaAyrilan[], yon: bigint): { hareketId: number; miktar: bigint }[] =>
    l.filter((x) => x.partiId === yer.partiId && x.statuId === yer.statuId).map((x) => ({ hareketId: x.hareketId, miktar: x.miktar * yon }));
  return [...buYerin(cikanlar, -1n), ...buYerin(ayrilanlar, 1n)].sort((a, b) => a.hareketId - b.hareketId).reduce((t, x) => (t + x.miktar > 0n ? t + x.miktar : 0n), 0n);
}
