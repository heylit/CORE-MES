// 5834: üst işin, kararını beklerken aldığı alt parçanın bugünkü kararı (saf). Hangi parçanın alındığı yazılı değildir: yalnız başka türlü olamayacak kadarı
// karar almış sayılır, gerisi bekler.
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';

export interface Kararli { kabul: bigint; sartli: bigint; red: bigint }
export const YOK: Kararli = { kabul: 0n, sartli: 0n, red: 0n };
const enAz = (...l: bigint[]): bigint => l.reduce((a, b) => (b < a ? b : a));
const sifirdan = (x: bigint): bigint => (x < 0n ? 0n : x);

// Taşınmadan sayılmış: parça hâlâ alt işte durur görünür. duran: oradakiler; bilinen: aynı yoldan sağlam, şartlı ve kırmızı alındığı zaten yazılı olan.
// Alt işte şartlısı olmadığı hâlde şartlı yazılan, üst işin kendi kararıyla şart almış sağlamdır.
export function tasinmayaninKarari(bekleyen: bigint, duran: { serbest: bigint; sartli: bigint; bekleyen: bigint; red: bigint }, bilinen: Kararli): Kararli {
  const ustunSarti = sifirdan(bilinen.sartli - duran.sartli), serbest = sifirdan(duran.serbest - bilinen.kabul - ustunSarti), sartli = sifirdan(duran.sartli - bilinen.sartli), red = sifirdan(duran.red - bilinen.red);
  const kesin = (kendisi: bigint, otekiler: bigint): bigint => enAz(sifirdan(bekleyen - otekiler), kendisi);
  return { kabul: kesin(serbest, sartli + red + duran.bekleyen), sartli: kesin(sartli, serbest + red + duran.bekleyen), red: kesin(red, serbest + sartli + duran.bekleyen) };
}
// 5843: alınan, alt işin yaptığından az değilse yapılanın hepsi alınmıştır: kararı verilen de alınandır, duranın hangisi olduğu sorulmaz.
export function hepsiAlinaninKarari(bekleyen: bigint, duran: Readonly<Record<KaliteDurumu, bigint>>, bilinen: Kararli): Kararli {
  const red = enAz(bekleyen, sifirdan(duran.red - bilinen.red)), sartli = enAz(bekleyen - red, sifirdan(duran.sartli - bilinen.sartli));
  return { kabul: enAz(sifirdan(bekleyen - red - sartli - duran.karar_bekliyor), duran.serbest), sartli, red };
}
// Alt iş saymadan alınmış parça sağlam yazılmıştır. Alt iş onu sonradan kararını bekler diye sayarsa karşılığı olmayan kadarı da, alt işte bekleyen ya da
// reddedilmiş duran ve alındığı yazılı olmayan kadar, bekler (beklet); alt işin
// bekleyeni azalırsa fazlası geri verilir (birak). alinan: taşınmadan alınan, yazıldığı kaliteyle; karar: onun bekleyenine verilmiş olan.
export function sonradanBekleyen(alinan: Readonly<Record<KaliteDurumu, bigint>>, karar: Kararli, duran: Readonly<Record<KaliteDurumu, bigint>>): { beklet: bigint; birak: bigint } {
  const bekleyen = alinan.karar_bekliyor - karar.kabul - karar.sartli - karar.red;
  const karsiliksiz = sifirdan(alinan.serbest + alinan.sartli + karar.kabul + karar.sartli - duran.serbest - duran.sartli);
  const isaretsiz = duran.karar_bekliyor + sifirdan(duran.red - alinan.red) - bekleyen - karar.red;
  return { beklet: enAz(karsiliksiz, sifirdan(isaretsiz)), birak: sifirdan(bekleyen - duran.karar_bekliyor) };
}
// Taşınmış: parça alt işten çıkmıştır; karar alt işin hesabından, elinde duran (duran), başka yere çıkan (cikan) ve üst işin sağlam ya da kırmızı aldığı
// (bilinen) düşülerek okunur. enAz ve enCok: iki kararın aynı parçaya mı ayrı parçalara mı düştüğü bilinmez.
export interface AltIsinKarari { toplam: bigint; bekleyen: { enAz: bigint; enCok: bigint }; red: { enAz: bigint; enCok: bigint } }
type Yerdeki = { kullanilabilir: bigint; bekleyen: bigint; red: bigint };
export function tasinaninKarari(bekleyen: bigint, is: AltIsinKarari, duran: Yerdeki, cikan: Yerdeki, bilinen: Yerdeki): Pick<Kararli, 'kabul' | 'red'> {
  const cozulen = sifirdan(bekleyen - sifirdan(is.bekleyen.enCok - duran.bekleyen));
  const dusulen = (ne: 'kullanilabilir' | 'red'): bigint => duran[ne] + cikan[ne] + bilinen[ne];
  const enCokRed = sifirdan(is.red.enCok - dusulen('red')), enCokKabul = sifirdan(is.toplam - is.red.enAz - is.bekleyen.enAz - dusulen('kullanilabilir'));
  return { kabul: enAz(sifirdan(cozulen - enCokRed), enCokKabul), red: enAz(sifirdan(cozulen - enCokKabul), enCokRed) };
}
// Taşınmıştan en az kaçı kararını bekliyor: elde duran ve çıkan içinde hesabın kararıyla açıklanamayan, bekleyenden elle çevrilmiştir.
export function tasinaninKararsizi(bekleyen: bigint, is: AltIsinKarari, duran: Yerdeki, cikan: Yerdeki, bilinen: Yerdeki): bigint {
  const fazla = (ne: 'kullanilabilir' | 'red', kararli: bigint): bigint => sifirdan(duran[ne] + cikan[ne] + bilinen[ne] - kararli);
  const baskaYerde = duran.bekleyen + cikan.bekleyen + fazla('kullanilabilir', is.toplam - is.bekleyen.enAz - is.red.enAz) + fazla('red', is.red.enAz);
  return enAz(bekleyen, sifirdan(is.bekleyen.enAz - baskaYerde));
}
// Reddedilen alt parçayla yapılmış ama üst işin elinde bekler bulunamayan: sevk edilmiş, başka işe verilmiş ya da kalitenin elle çevirdiği.
export const bulunamayanUrunIletisi = (emirNo: string, adet: number): string => `Reddedilen alt parçadan ${emirNo} işinde ${String(adet)} adet yapılmıştı, bekleyenler arasında bulunamadı; bakın.`;
