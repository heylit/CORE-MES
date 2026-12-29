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
// Döner: seçilen satırlar ve içindeki geri bırakılan. Yerine alınan, en son seçilen sağlam satırdan düşer.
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
  const kalan = [...secilen].reverse().map((s) => {
    const dusen = s.kaliteDurumu === 'red' ? 0n : enAz(dusecek, s.miktar), miktar = s.miktar - dusen;
    dusecek -= dusen;
    return { ...s, miktar, ...(s.ortulu === undefined ? {} : { ortulu: enAz(s.ortulu, miktar) }) };
  }).reverse().filter((s) => s.miktar > 0n);
  return { satirlar: [...kalan, ...ek], alinan };
}

// Satırlar en iyi kaliteden başlayarak gelir; reddedilen, sonra bekleyen onlardan ayrılır: serbest kalan en az olur.
export function kararaAyir(pay: GirdiKusuru): <S extends { miktar: bigint }>(satir: S) => (S & { karar: OndekiKarar | null })[] {
  const kalan = { red: pay.red, karar_bekliyor: pay.bekleyen };
  return (satir) => {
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
