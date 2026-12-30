// 5405: kararın, işin stoktaki payında bulunamayan kalanı (saf). Stok sayımı işi yazmayan bekleyen parça bırakabilir; işin sayımı azaltılınca o parça işin
// adıyla geri alınır, kararı verilen parça da sahipsiz kalır.
import { binde, type KararNeti, type KararTasimasi } from './kurallar.ts';
import { ayniLot, type KararYeri, type LotYeri } from './red-paylari-kurallar.ts';

const sifirdan = (a: bigint): bigint => (a > 0n ? a : 0n);
const enAz = (a: bigint, b: bigint): bigint => (a < b ? a : b);
const topla = <X>(l: readonly X[], f: (x: X) => bigint): bigint => l.reduce((t, x) => t + f(x), 0n);

// Yalnız işin o hâlde parça ürettiği satırlardan, hiçbir işin payı olmayan kadar alınır. Başka işin adı yazılmadan yerinden taşınmış parçası bu satırlara
// gelmiş olabilir: o kadarı bırakılır. Karantinadaki parça giriş kontrolünü, uygunsuzluktaki kapanışını bekler.
export function sahipsizBekleyen(
  { satirlar, netler, tasimalar }: { satirlar: readonly KararYeri[]; netler: readonly KararNeti[]; tasimalar: readonly KararTasimasi[] },
  { is, karantina, istenen }: { is: number; karantina: ReadonlySet<number>; istenen: bigint },
): (KararYeri & { alinan: bigint })[] {
  const paylari = (y: LotYeri): bigint => topla(netler.filter((n) => ayniLot(n, y)), (n) => sifirdan(binde(n.net)));
  const adaylar = satirlar.filter((s) => !karantina.has(s.konumId) && netler.some((n) => n.uretimEmriId === is && n.yerinde && ayniLot(n, s)))
    .map((s) => ({ ...s, alinan: sifirdan(enAz(binde(s.serbest), s.bekleyen) - paylari(s)) }));
  const varilan = (y: LotYeri): LotYeri[] => {
    const v = [y];
    for (const x of v) for (const t of tasimalar) if (ayniLot(t, x)) { const h = { konumId: t.hedefKonumId, partiId: t.hedefPartiId }; if (!v.some((z) => ayniLot(z, h))) v.push(h); }
    return v;
  };
  // Satırındaki payını yerde bulamayan işlerin eksiği.
  const eksik = (y: LotYeri): bigint => sifirdan(paylari(y) - topla(satirlar.filter((s) => ayniLot(s, y)), (s) => binde(s.serbest)));
  const eksikler = netler.filter((n, i) => netler.findIndex((x) => ayniLot(x, n)) === i && eksik(n) > 0n);
  let kalan = enAz(istenen, topla(adaylar, (a) => a.alinan) - topla(eksikler.filter((y) => varilan(y).some((v) => adaylar.some((a) => ayniLot(a, v)))), eksik));
  return adaylar.flatMap((a) => {
    const alinan = sifirdan(enAz(kalan, a.alinan));
    kalan -= alinan;
    return alinan > 0n ? [{ ...a, alinan }] : [];
  });
}
