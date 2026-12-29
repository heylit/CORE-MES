import type { Db } from '#cekirdek/db.ts';
import { malzemeNoKoddan } from '../malzemeler/disari.ts';
import { lotlardanIsleyenEmirler, partileriBul, uretimdekiAdaylar } from '../stok/disari.ts';
import type { UretimdekiAday } from '../stok/disari.ts';
import { emirlerinBirlesmisKollari, emirMalzemeleri } from '../uretim-emirleri/disari.ts';
import { kendiUretimLotlari, urununParcalari } from './etkilenen-parca-kurallar.ts';

// 5385: kaydın iş emriyle ya da ürünün parça nosuyla aradığı, hammadde lotunda duran işlenmiş parça. Yalnız parça ayırırken bakılır; sevk engelinin ve
// kapanışın lot eşlemesi değildir. Salt okur.

// lotlar: parçanın durduğu ve kaydın bu aramayla parça ayırdığı ya da saydığı lotlar; parçası sonradan çıkmış olabilir.
// emirler: kaydın aradığı emirler ve onlara birleşmiş kollar; kolun parçası ana emrindir.
export interface UretimParcalari { lotlar: number[]; emirler: number[]; satirlar: UretimdekiAday[] }
const HIC: UretimParcalari = { lotlar: [], emirler: [], satirlar: [] };

// lotun: kaydın zaten bütünüyle uyan lotları. kendi: kaydın ayırdığı ve saydığı. doganlar: yazılı lottan doğmuş üretim lotları.
export async function uretimParcalari(
  db: Db, a: { lotNo: string | null; emirNo: string | null; parcaNo: string | null }, uretimEmriId: number | null, lotun: readonly number[],
  kendi: readonly { partiId: number; uretimEmriId?: number | null }[], doganlar: readonly number[] = [],
): Promise<UretimParcalari> {
  if (a.emirNo !== null && uretimEmriId === null) return HIC;
  const malzemeNo = a.parcaNo === null ? null : await malzemeNoKoddan(db, a.parcaNo);
  if (uretimEmriId === null && (a.lotNo === null || malzemeNo === null)) return HIC;
  const lotlar = a.lotNo === null ? null : [...new Set([...await partileriBul(db, { lotNo: a.lotNo }), ...doganlar])].filter((p) => !lotun.includes(p));
  if (lotlar?.length === 0) return HIC;
  const emirler = uretimEmriId === null ? await lotlardanIsleyenEmirler(db, lotlar ?? []) : [uretimEmriId];
  if (emirler.length === 0) return HIC;
  const urunler = malzemeNo === null ? new Map<number, { malzemeNo: number | null }>() : await emirMalzemeleri(db, emirler);
  const urunun = emirler.filter((e) => malzemeNo === null || urunler.get(e)?.malzemeNo === malzemeNo);
  const aranan = uretimEmriId === null ? urunun : emirler, onun = [...new Set([...aranan, ...[...(await emirlerinBirlesmisKollari(db, aranan)).values()].flat()])];
  const satirlar = urununParcalari(await uretimdekiAdaylar(db, aranan), { lotun, lotlar, malzemeNo: urunun.length > 0 ? null : malzemeNo });
  return { lotlar: [...new Set([...satirlar.map((s) => s.partiId), ...kendiUretimLotlari(kendi, { lotun, lotlar, emirler: onun })])], emirler: onun, satirlar };
}
