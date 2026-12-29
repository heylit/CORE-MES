// 5487: malzemesiz adımın parçası stokta görünmez; kararı, parçanın stokta başladığı adımda sayılana işler (saf hesap, miktarlar binde).
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import type { GirdiKusuru } from './gecen-karar-kurallar.ts';

export interface HamSatiri { konumId: number; partiId: number | null; kaliteDurumu: KaliteDurumu; miktar: bigint; ortulu?: bigint }
export type OndekiKarar = 'red' | 'karar_bekliyor';
const enAz = (a: bigint, b: bigint): bigint => (a < b ? a : b);
const topla = (l: readonly { miktar: bigint }[]): bigint => l.reduce((t, x) => t + x.miktar, 0n);
const ayniSatir = (a: HamSatiri, b: HamSatiri): boolean => a.konumId === b.konumId && a.partiId === b.partiId && a.kaliteDurumu === b.kaliteDurumu;

// Sayılan adetten bekleyen ve reddedilenin ham maddesi. Bütün parçadan az olmasın diye yukarı yuvarlanır; hepsiyse hepsidir.
export const kusurunHammaddesi = (kusur: GirdiKusuru, adet: bigint, miktar: bigint): GirdiKusuru => {
  const payi = (n: bigint): bigint => (n <= 0n || adet <= 0n ? 0n : n >= adet ? miktar : enAz(miktar, (n * miktar + adet - 1n) / adet));
  return { bekleyen: payi(kusur.bekleyen), red: payi(kusur.red) };
};

// İşin, sayımı azaltılınca ham maddede kırmızı bıraktığı parça (birakilan) yeniden sayılınca önce o alınır: aynı ret iki kez kırmızı yazmaz.
// Döner: seçilen satırlar ve içindeki geri bırakılan. Yerine alınan seçilenden düşer, toplam değişmez: önce işin bırakmadığı kırmızıdan, sonra en son seçilen
// sağlam satırdan.
export function birakilanOnce<S extends HamSatiri>(secilen: readonly S[], birakilan: readonly S[], istenen: bigint): { satirlar: S[]; alinan: bigint } {
  const hedef = enAz(istenen, topla(secilen)), ek: S[] = [];
  let alinan = 0n;
  for (const b of birakilan) alinan += enAz(hedef - alinan, enAz(b.miktar, topla(secilen.filter((s) => ayniSatir(s, b)))));
  let dusecek = 0n;
  for (const b of birakilan) {
    const miktar = enAz(hedef - alinan, b.miktar - enAz(b.miktar, topla(secilen.filter((s) => ayniSatir(s, b)))));
    if (miktar <= 0n) continue;
    ek.push({ ...b, miktar });
    alinan += miktar;
    dusecek += miktar;
  }
  const sondan = [...secilen].reverse(), dusen = new Map<S, bigint>();
  for (const s of [...sondan.filter((x) => x.kaliteDurumu === 'red'), ...sondan.filter((x) => x.kaliteDurumu !== 'red')]) {
    const miktar = enAz(dusecek, s.miktar - enAz(s.miktar, topla(birakilan.filter((b) => ayniSatir(s, b)))));
    dusen.set(s, miktar);
    dusecek -= miktar;
  }
  const kalan = secilen.map((s) => {
    const miktar = s.miktar - dusen.get(s)!;
    return { ...s, miktar, ...(s.ortulu === undefined ? {} : { ortulu: enAz(s.ortulu, miktar) }) };
  }).filter((s) => s.miktar > 0n);
  return { satirlar: [...kalan, ...ek], alinan };
}

// Sağlam sayılana düşen, işlerin kırmızı bıraktığı ham madde (birakilan: istasyonda, parti başına, bütün işlerin neti): sağlamı yetmeyince ya da başka işe
// ayrılmışsa kırmızısı seçilir. Reddedilenin yerine alınan (alinan) dışındadır. Yalnız kendi adedi kadar ürünü kırmızı yapar.
export function saglamaDusen(satirlar: readonly HamSatiri[], birakilan: readonly { partiId: number | null; miktar: bigint }[], alinan: bigint): bigint {
  const secilen = birakilan.filter((b) => b.miktar > 0n).reduce((t, b) => t + enAz(b.miktar, topla(satirlar.filter((s) => s.kaliteDurumu === 'red' && s.partiId === b.partiId))), 0n);
  return secilen > alinan ? secilen - alinan : 0n;
}

// Satırlar en iyi kaliteden başlayarak gelir; reddedilen, sonra bekleyen onlardan ayrılır: serbest kalan en az olur. Kırmızı satır zaten kırmızıdır,
// kararı üstlenmez: üstlenirse arkasından eksiyle gelen o kadar fazla serbest olur.
export function kararaAyir(pay: GirdiKusuru): <S extends { miktar: bigint; kaliteDurumu?: KaliteDurumu }>(satir: S) => (S & { karar: OndekiKarar | null })[] {
  const kalan = { red: pay.red, karar_bekliyor: pay.bekleyen };
  return (satir) => {
    if (satir.kaliteDurumu === 'red') return [{ ...satir, karar: null }];
    let duran = satir.miktar;
    const parcalar = (['red', 'karar_bekliyor'] as const).map((karar) => {
      const miktar = enAz(duran, kalan[karar]);
      kalan[karar] -= miktar;
      duran -= miktar;
      return { ...satir, miktar, karar };
    });
    return [{ ...satir, miktar: duran, karar: null }, ...parcalar].filter((x) => x.miktar > 0n);
  };
}
