// 5386: ana emre katılmış ya da katılacak kolun stoktaki parçası, hesabı birlikte yürüyen o işin payıdır (saf). Harekette emir kolda kalır; pay okunurken
// işin yerine hesabının kökü geçer.
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { binde, bindenMetin, type KararNeti, type KararTasimasi } from './kurallar.ts';
import type { LotYeri } from './red-paylari-kurallar.ts';

// İşin hesabının kökü; hesabı kendininse kendisi. yer: payı sorulan satır.
export type Koku = (is: number, yer?: LotYeri) => number;
export const kokuyle = <T extends { uretimEmriId: number | null }>(l: readonly T[], koku: Koku): T[] => l.map((x) => (x.uretimEmriId === null ? x : { ...x, uretimEmriId: koku(x.uretimEmriId) }));

// Aynı satırda (ve kalitede) bir hesabın netleri toplanır: kolun ürettiğini ana iş kullanmışsa orada payları kalmamıştır.
export function netleriTopla<N extends KararNeti & { kalite?: KaliteDurumu }>(netler: readonly N[], koku: Koku): N[] {
  const topla = (a: string, b: string): string => bindenMetin(binde(a) + binde(b)), sonuc = new Map<string, N>();
  for (const n of netler.map((x) => ({ ...x, uretimEmriId: koku(x.uretimEmriId, x) }))) {
    const anahtar = [n.konumId, n.partiId, n.uretimEmriId, n.kalite].join('/'), x = sonuc.get(anahtar);
    sonuc.set(anahtar, x === undefined ? n : { ...x, net: topla(x.net, n.net), yurutulen: topla(x.yurutulen, n.yurutulen), yolda: topla(x.yolda, n.yolda), yerinde: x.yerinde || n.yerinde });
  }
  return [...sonuc.values()];
}

// Bir hâldeki satırlar, işlerin oradaki neti ve taşımalar (kararPayi).
export interface PayOkumasi<S> { satirlar: S[]; netler: KararNeti[]; tasimalar: KararTasimasi[] }
export const hesaplariyla = <S>(o: PayOkumasi<S>, koku: Koku): PayOkumasi<S> => ({ satirlar: o.satirlar, netler: netleriTopla(o.netler, koku), tasimalar: kokuyle(o.tasimalar, koku) });

// Satırda çevrilen miktarın hareketi, parçası orada duran işlerin adıyla yazılır; sıra uyeler'indir. Hiçbirinin görünmeyen kalan ilkinindir.
export function uyelereBol(netler: readonly KararNeti[], uyeler: readonly [number, ...number[]], miktar: bigint): { uretimEmriId: number; miktar: bigint }[] {
  let kalan = miktar;
  const paylar = uyeler.map((uretimEmriId) => {
    const net = netler.reduce((t, n) => (n.uretimEmriId === uretimEmriId ? t + binde(n.net) : t), 0n), m = net <= 0n ? 0n : net < kalan ? net : kalan;
    kalan -= m;
    return { uretimEmriId, miktar: m };
  });
  paylar[0]!.miktar += kalan;
  return paylar.filter((p) => p.miktar > 0n);
}
// Uygunsuzluktan çekilme sırası: işinki, hesabını paylaşanlarınki, adsız alınmış olan, sonra öteki işlerinki.
export function cekmeSirasi<P extends { uretimEmriId: number | null }>(uyeler: readonly number[], paylar: readonly P[]): P[] {
  const sira = ({ uretimEmriId: e }: P): number => { const i = e === null ? uyeler.length : uyeler.indexOf(e); return i < 0 ? uyeler.length + 1 : i; };
  return [...paylar].sort((a, b) => sira(a) - sira(b));
}
