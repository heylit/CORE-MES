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

interface PartiStatu { partiId: number; statuId: number | null }
// Reddedilirken hâlâ açık uygunsuzluktan çekilmiş parçanın bugün duranı, uygunsuzluk ve iş başına. Kalkan ret parçayı buna geri verir. duran: payların
// toplamını aşamayacağı adet; çıkan parça önce eski paydan düşer.
export interface CekilmisPay extends PartiStatu { sahip: string; uretimEmriId: number | null; miktar: bigint }
export function geriVerilecekPaylar(cekilen: readonly CekilmisPay[], donen: readonly CekilmisPay[], yer: PartiStatu, duran: bigint): CekilmisPay[] {
  const paylar = new Map<string, CekilmisPay>();
  for (const [liste, yon] of [[cekilen, 1n], [donen, -1n]] as const) {
    for (const x of liste.filter((y) => y.partiId === yer.partiId && y.statuId === yer.statuId)) {
      const anahtar = `${x.sahip}:${String(x.uretimEmriId)}`, once = paylar.get(anahtar)?.miktar ?? 0n;
      paylar.set(anahtar, { sahip: x.sahip, uretimEmriId: x.uretimEmriId, ...yer, miktar: once + yon * x.miktar });
    }
  }
  let kalan = duran;
  return [...paylar.values()].reverse().flatMap((p) => {
    const miktar = p.miktar < kalan ? p.miktar : kalan;
    if (miktar <= 0n) return [];
    kalan -= miktar;
    return [{ ...p, miktar }];
  });
}

// Bırakmayan kararla (Hurda gibi) kapanmış uygunsuzluğun, lot reddiyle kırmızı olmuş parçadan ayırdığı. hareketId: ayrıldığı andaki son stok hareketi;
// parti ve statü başına bugün duranı. Kırmızı satırdan sonra çıkan, önce hurdaya ayrılandan çıkmış sayılır.
export interface HurdayaAyrilan extends PartiStatu { hareketId: number; miktar: bigint }
export function duranHurda(ayrilanlar: readonly HurdayaAyrilan[], cikanlar: readonly HurdayaAyrilan[], yer: PartiStatu): bigint {
  const buYerin = (l: readonly HurdayaAyrilan[], yon: bigint): { hareketId: number; miktar: bigint }[] =>
    l.filter((x) => x.partiId === yer.partiId && x.statuId === yer.statuId).map((x) => ({ hareketId: x.hareketId, miktar: x.miktar * yon }));
  return [...buYerin(cikanlar, -1n), ...buYerin(ayrilanlar, 1n)].sort((a, b) => a.hareketId - b.hareketId).reduce((t, x) => (t + x.miktar > 0n ? t + x.miktar : 0n), 0n);
}

// Bırakmayan kararla kapanmış kayıt, parçayı başka uygunsuzluk tutarken saymıştır; lot reddi parçayı sonra o uygunsuzluktan çekmiş, o da bırakan
// kararla kapanmıştır. Çekilenden çok tutulmaz; aynı parçayı sayan iki kayıttan büyüğü geçer. duran: o uygunsuzluğun kapanışta bırakılmayıp hâlâ
// kırmızı duran payı; sayılan önce odur, çekilenden ayrıca tutulmaz.
export interface OtekininSaydigi extends HurdayaAyrilan { sahip: string | null }
export function oteKaydinSaydigi(sayilan: readonly OtekininSaydigi[], cekilen: readonly CekilmisPay[], donen: readonly CekilmisPay[], duran: readonly CekilmisPay[]): HurdayaAyrilan[] {
  const enCok = new Map<string, OtekininSaydigi>();
  const anahtar = (x: PartiStatu & { sahip: string | null }): string => `${String(x.sahip)}:${String(x.partiId)}:${String(x.statuId)}`;
  for (const x of sayilan) if (x.sahip !== null && x.miktar > (enCok.get(anahtar(x))?.miktar ?? 0n)) enCok.set(anahtar(x), x);
  const topla = (l: readonly CekilmisPay[], a: string): bigint => l.filter((x) => anahtar(x) === a).reduce((t, x) => t + x.miktar, 0n);
  return [...enCok].flatMap(([a, x]) => {
    const net = topla(cekilen, a) - topla(donen, a), kalan = x.miktar - topla(duran, a), miktar = net < kalan ? net : kalan;
    return miktar > 0n ? [{ hareketId: x.hareketId, partiId: x.partiId, statuId: x.statuId, miktar }] : [];
  });
}

// 5571: satırın lot reddinden kalkabilecek parçası. baska: başka nedenle kırmızı; içindeki kapanmış hurda (ayrilan) çıkarılır, onun ve redden sayılanın bugün
// duranı (hurda) bir kez düşülür. baskaSiniri: başka nedenle kırmızının bugün en çok ne kadarının durabileceği; içinde kapanmış hurda varsa bakılmaz.
export const buYerin = (l: readonly (PartiStatu & { miktar: bigint })[], yer: PartiStatu): bigint =>
  l.filter((x) => x.partiId === yer.partiId && x.statuId === yer.statuId).reduce((t, x) => t + x.miktar, 0n);
export function kalkabilen(s: { reddin: string; duran: string; baska: string; baskaSiniri?: string | null }, ayrilan: bigint, hurda: bigint): bigint {
  const net = binde(s.baska) - ayrilan, sinir = ayrilan === 0n && s.baskaSiniri != null ? binde(s.baskaSiniri) : net, oteki = sinir < net ? sinir : net, artan = binde(s.duran) - (oteki > 0n ? oteki : 0n) - hurda, reddin = binde(s.reddin);
  return artan <= 0n ? 0n : reddin < artan ? reddin : artan;
}
