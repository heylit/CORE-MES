// 5345: sayı azaltılırken hangi kalitedeki parçanın geri alınabileceği. Kararı verilmiş ya da başka sayımın parçası, azaltılan sayımın istasyondan
// ayrılmış parçasının yerine geri alınmaz. Miktarlar binde, malzeme biriminde.
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { type AyrilanSiniri, type KaliteTavani, binde, konumdakiPay } from './kurallar.ts';

type Sinif = 'bekleyen' | 'red' | 'oteki';
const sinifi = (k: KaliteDurumu | undefined): Sinif => (k === 'karar_bekliyor' ? 'bekleyen' : k === 'red' ? 'red' : 'oteki');
const topla = <T>(l: readonly T[], f: (x: T) => bigint): bigint => l.reduce((t, x) => t + f(x), 0n);
const sifirdan = (a: bigint): bigint => (a > 0n ? a : 0n);
const enAzi = (a: bigint, b: bigint): bigint => (a < b ? a : b);

// Azaltılan sayımın kalitesinden başka kalitede parça yoksa seçim de sınır da değişmez; hesap okunmaz.
export const kaliteKarisik = (sayim: KaliteDurumu, duran: readonly { kaliteDurumu?: KaliteDurumu; serbest: string }[]): boolean =>
  duran.some((d) => binde(d.serbest) > 0n && (sayim === 'karar_bekliyor' ? sinifi(d.kaliteDurumu) !== 'bekleyen' : sinifi(d.kaliteDurumu) !== 'oteki'));

export interface AzalisNeti { konumId: number; uretimEmriId: number; net: string; yolda: string; yerinde: boolean }
export interface AzalisHali {
  sayim: KaliteDurumu; konumId: number; emirler: readonly number[];
  duran: readonly { kaliteDurumu?: KaliteDurumu; serbest: string }[];
  netler: Record<'bekleyen' | 'red', readonly AzalisNeti[]>;
  // Adımın azaltmadan önceki bekleyen ve redde kalan sayısının malzeme karşılığı.
  sayilan: Record<'bekleyen' | 'red', bigint>;
  // Emrin istasyonda duran payı ve stoğa yansımamış sayımı.
  pay: bigint; yansimayan: bigint;
  // İstasyonda duran parçanın iş başına bütün kalitelerdeki payı; yoksa öteki işin netine olduğu gibi güvenilir.
  paylar?: readonly { uretimEmriId: number; miktar: bigint }[];
  // Azaltılan miktar; yoksa bilinmiyor.
  istenen?: bigint;
  // Parça başı miktar. Sayıdan hesaplanan ile stoktaki arasında bunun yarısından az fark yuvarlamadır.
  parca: bigint;
}
export interface AzalisPayi { alinabilen: bigint; kirinti: bigint; tavanlar: KaliteTavani[]; yolda: bigint; bekleyenAyrilan: bigint }
// Bir sınıfta sayılandan çok parça duruyorsa artanı o kalitede sayılmamıştır (kalitesi sonradan elle değişmiş ya da girdisinden gelmiştir); onu
// başka kalitenin sayımı geri alabilir.
export function azalisPayi(h: AzalisHali): AzalisPayi {
  const kirinti = enAzi(5n, h.parca / 2n);
  // Kalite başka işin adıyla değişmişse o işin bekleyen ya da red neti istasyondaki bütün payını aşar; yalnız aşan kısım kesin onun değildir.
  const butunPay = h.paylar && new Map(h.paylar.map((p) => [p.uretimEmriId, sifirdan(p.miktar)]));
  const otekininNeti = (n: AzalisNeti): bigint => {
    const net = binde(n.net);
    return butunPay === undefined || h.emirler.includes(n.uretimEmriId) ? net : enAzi(net, butunPay.get(n.uretimEmriId) ?? 0n);
  };
  const olc = (s: 'bekleyen' | 'red') => {
    const benim = h.netler[s].filter((n) => h.emirler.includes(n.uretimEmriId));
    const burada = konumdakiPay({
      emirler: h.emirler, duran: topla(h.duran.filter((d) => sinifi(d.kaliteDurumu) === s), (d) => sifirdan(binde(d.serbest))),
      paylar: h.netler[s].filter((n) => n.konumId === h.konumId).map((n) => ({ uretimEmriId: n.uretimEmriId, miktar: otekininNeti(n) })),
    });
    const yolda = topla(benim.filter((n) => n.konumId === h.konumId), (n) => binde(n.yolda));
    const baska = (yerinde: boolean): bigint => sifirdan(topla(benim.filter((n) => n.konumId !== h.konumId && n.yerinde === yerinde), (n) => binde(n.net) + binde(n.yolda)));
    const giden = yolda + baska(false);
    const artan = burada + giden + baska(true) - h.sayilan[s];
    // İşin adı yazılmadan çıkan parça işin netinde durur, satırda yoktur.
    const adsiz = sifirdan(topla(benim.filter((n) => n.konumId === h.konumId), (n) => binde(n.net)) - burada);
    return { burada, yolda, giden: giden + adsiz, artan: artan * 2n >= h.parca ? artan : 0n, eksik: -artan * 2n >= h.parca ? -artan : 0n };
  };
  const bekleyen = olc('bekleyen'), red = olc('red');
  const redden = enAzi(red.burada, red.artan);
  // Payın o kalitede duran karşılığı yoksa parça istasyonda değildir; alınabilir sayılırsa azaltma eksik kalır.
  const oteki = enAzi(sifirdan(h.pay - bekleyen.burada - red.burada), topla(h.duran.filter((d) => sinifi(d.kaliteDurumu) === 'oteki'), (d) => sifirdan(binde(d.serbest))));
  const redTavani: KaliteTavani = { kapsar: (k) => sinifi(k) === 'red', enCok: redden };
  const ortak = { kirinti, yolda: h.sayim === 'karar_bekliyor' ? bekleyen.yolda : 0n, bekleyenAyrilan: bekleyen.giden };
  if (h.sayim === 'karar_bekliyor') {
    const otekinden = enAzi(oteki + redden, sifirdan(bekleyen.eksik - h.yansimayan));
    // Eksik görünen, bekler hâlde sonraki adımda sayılmış da olabilir (5401): yerinde bekleyen dururken başka kalitedeki parça dönmez.
    const once = h.istenen === undefined ? otekinden : enAzi(otekinden, sifirdan(h.istenen - bekleyen.burada));
    return { ...ortak, alinabilen: enAzi(h.pay, bekleyen.burada + otekinden), tavanlar: [redTavani, { kapsar: (k) => sinifi(k) !== 'bekleyen', enCok: once }] };
  }
  const bekleyenden = enAzi(bekleyen.burada, bekleyen.artan);
  return { ...ortak, alinabilen: enAzi(h.pay, oteki + redden + bekleyenden), tavanlar: [redTavani, { kapsar: (k) => sinifi(k) === 'bekleyen', enCok: bekleyenden }] };
}
// Kalite yüzünden geri alınamayanın nedeni. gereken: azaltmanın stokta karşılığı olan kısmı; ayrilan: emrin istasyondan çıkmış bütün parçası.
// Yoldaki parça geri çekilince azaltma geçecekse önce o söylenir.
export function azalisEngeli(p: AzalisPayi, g: { sayim: KaliteDurumu; gereken: bigint; ayrilan: bigint; parca: bigint }): AyrilanSiniri | null {
  if (g.gereken <= p.alinabilen + p.kirinti) return null;
  const adede = (m: bigint): bigint => { const n = (m * 2n + g.parca) / (g.parca * 2n); return n > 0n ? n : 1n; };
  if (p.yolda > 0n && p.alinabilen + p.yolda + p.kirinti >= g.gereken) return { yolda: adede(p.yolda) };
  const giden = g.sayim === 'karar_bekliyor' ? p.bekleyenAyrilan : g.ayrilan - p.bekleyenAyrilan;
  return giden > p.kirinti ? { ayrilan: adede(giden) } : { buradan: p.alinabilen / g.parca };
}
