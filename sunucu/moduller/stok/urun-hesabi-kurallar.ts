import { enAzi, type GirdiKusuru, yansiyanKusurlu } from './gecen-karar-kurallar.ts';

// 5494, 5493: ürünün kaçının reddedilmiş ve bekleyen olması gerektiğini işin sayım geçmişi söyler (saf). Adetler binde.

type Sayilanlar = Parameters<typeof yansiyanKusurlu>[0];
export interface UrunHedefi extends GirdiKusuru { hepsi: bigint }

const arti = (n: bigint): bigint => (n > 0n ? n : 0n);

// yansiyan: "Stoğa girişi sınırlar"da son operasyonun stoğa yansıyanı; yoksa sayılanın hepsi.
export function urunHedefi(sayilan: Sayilanlar, yansiyan: bigint | null): UrunHedefi {
  const adet = Math.round(sayilan.reduce((t, x) => t + x.adet, 0)), hepsi = yansiyan ?? BigInt(adet) * 1000n;
  const { bekleyen, red } = yansiyanKusurlu(sayilan, Number(hepsi) / 1000);
  return { hepsi, bekleyen: BigInt(bekleyen) * 1000n, red: BigInt(red) * 1000n };
}

// Yeni sayılanın kaçı kırmızı, kaçı bekler girer. yazilmisRed: işin ürüne daha önce yazdığı; bekleyenDuran: üründe kararını bekleyen. Kalitenin elle
// değiştirdiği yazılmış sayılır: kabul ettiği yeniden kırmızı olmaz, kırmızıya aldığı reddin yerine geçmez.
export function girisinKusuru(fark: bigint, hedef: UrunHedefi, { yazilmisRed, bekleyenDuran }: { yazilmisRed: bigint; bekleyenDuran: bigint }): GirdiKusuru {
  const red = enAzi(fark, arti(hedef.red - yazilmisRed));
  return { red, bekleyen: enAzi(fark - red, arti(hedef.bekleyen - bekleyenDuran)) };
}

// Kalitenin elle sonuca bağladığı (red: kırmızıya aldığı) bekleyen ürünün hesaptaki yeri. Hesap onu hâlâ bekler görüyorsa beklemenin, kararı verilmişse beklenen
// reddin yerine geçer; ikisine birden sayılırsa başka partinin reddi serbest girer.
export function elleninYeri(elle: GirdiKusuru, hedef: UrunHedefi, bekleyenDuran: bigint): GirdiKusuru {
  const bekleyen = enAzi(elle.bekleyen, arti(hedef.bekleyen - bekleyenDuran));
  return { bekleyen, red: elle.red - enAzi(arti(elle.red), bekleyen) };
}

// Ürün serbest girdikten sonra ortaya çıkan red: serbestten çevrilecek ve yolda olduğu için çevrilemeyen.
export function yetisilecekRed(hedef: UrunHedefi, { yazilmisRed, serbest, yolda }: { yazilmisRed: bigint; serbest: bigint; yolda: bigint }): { cevrilecek: bigint; yolda: bigint } {
  const eksik = arti(hedef.red - yazilmisRed), cevrilecek = enAzi(eksik, arti(serbest));
  return { cevrilecek, yolda: enAzi(eksik - cevrilecek, yolda) };
}
