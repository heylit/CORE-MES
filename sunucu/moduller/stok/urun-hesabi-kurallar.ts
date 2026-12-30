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

// Üründe elle çevrilen (cikan: bekler hâlinden çıkan, kirmizi: kırmızıya alınan; geri çevrilen eksi) ya da işin onayının hareketi, zamanıyla.
export interface ElleCevirme { zaman: bigint; cikan: bigint; kirmizi: bigint; onay: boolean }
export interface VerilenKarar { zaman: bigint; ret: bigint; onay: number; bitti: boolean }
const kirmiziPayi = (cikan: bigint, kirmizi: bigint): bigint => (cikan < 0n && kirmizi < 0n ? (cikan > kirmizi ? cikan : kirmizi) : arti(enAzi(cikan, kirmizi)));

// 5610: elle kırmızıya alınanın yerini sonraki kararlar söyler. Ret, reddettiği kadarını yazılmış ret yapar; sonraki kararlar onu değiştirmez. Onaydan sonra kalan
// hiçbir reddin yerine geçmez. Bekleyenin hepsi elle çevrilmişse onay hareket yazmaz: işte başka bekleyen varsa hangisinin çevrildiği bilinmez, sınır sayılmaz.
// Dönen: henüz karara bağlanmamış (bekleyen) ve ret yerine geçen (red); eksi red, kırmızıdan yeniden beklere alınandır.
export function elleCevrilen(cevrilenler: readonly ElleCevirme[], kararlar: readonly VerilenKarar[]): GirdiKusuru {
  let cikan = 0n, kirmizi = 0n, red = 0n, i = 0, onaylandi = false;
  const ilerle = (sinir: bigint | null): void => {
    for (; i < cevrilenler.length && (sinir === null || cevrilenler[i]!.zaman <= sinir); i += 1) {
      const c = cevrilenler[i]!;
      if (c.onay) onaylandi = true;
      cikan += c.cikan;
      // Onaydan sonra kabul edilen eski kırmızı, sonraki partinin kırmızısını eksiltmez: beklerden çıkmamıştır (cikan 0).
      kirmizi = c.cikan === 0n && !c.onay ? arti(kirmizi + c.kirmizi) : kirmizi + c.kirmizi;
    }
  };
  for (const k of kararlar) {
    onaylandi = false;
    ilerle(k.zaman);
    if (k.ret > 0n) {
      const acik = kirmiziPayi(cikan, kirmizi), pay = enAzi(acik, k.ret);
      red += pay;
      cikan = kirmizi = arti(acik - pay);
    }
    if (k.bitti || (k.onay > 0 && onaylandi)) cikan = kirmizi = 0n;
  }
  ilerle(null);
  return { bekleyen: arti(cikan), red: red + kirmiziPayi(cikan, kirmizi) };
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
