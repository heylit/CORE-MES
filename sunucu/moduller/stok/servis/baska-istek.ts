import type { Db } from '#cekirdek/db.ts';
import { islemKilidiAl } from '#cekirdek/kilit.ts';
import { emirlerinAdimIstasyonlari, emirMalzemeIhtiyaci } from '../../uretim-emirleri/disari.ts';
import { istegiAdiminMi, istegeKalan, ISTEK_GECIS_KAYNAKLARI } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';

// 5250: işin adımı için açılmış, kapanmamış istekler. Kim açtıysa (malzeme hazırla, istek ekranı) malzeme aynı işe gelir; terminalin kendi açık
// isteği yoksa sorulur, aynı parça ikinci kez istenmez. Birden çok adım aynı malzemeyi istiyorsa istek "Malzeme hazırla"daki kuralla tek
// adımındır. kalan: henüz yola çıkmamış; yoldaki, isteği olsun olmasın ayrıca sayılır.
type Adimlar = readonly { opNo: number; istasyonId: number | null; malzemeler: readonly number[] }[];
// İşlev verilirse adımlar yalnız açık istek varken okunur: olağan başlatmada istek yoktur.
export interface IsAdimlari { id: number; adimlar: Adimlar | (() => Promise<Adimlar>) }
export async function isinAdimlari(db: Db, uretimEmriId: number): Promise<Adimlar> {
  const ihtiyac = (await emirMalzemeIhtiyaci(db, uretimEmriId)) ?? [];
  const adimlar = (await emirlerinAdimIstasyonlari(db, [uretimEmriId])).get(uretimEmriId)?.adimlar ?? [];
  return adimlar.map((a) => ({ opNo: a.opNo, istasyonId: a.istasyon?.id ?? null, malzemeler: [...new Set(ihtiyac.filter((x) => x.opNo === a.opNo).map((x) => x.malzemeNo))] }));
}
export interface BaskaIstek { id: number; no: string; durum: sorgular.IstekHam['durum']; kalan: bigint }
export type BaskaIstekler = (uretimEmriId: number, opNo: number, malzemeId: number) => BaskaIstek[];
export async function baskaIstekler(db: Db, isler: readonly IsAdimlari[]): Promise<BaskaIstekler> {
  const acik = (await sorgular.emirIstekleri(db, [...new Set(isler.map((x) => x.id))])).filter((i) => ISTEK_GECIS_KAYNAKLARI.teslim.includes(i.durum));
  if (acik.length === 0) return () => [];
  const teslimler = new Map((await sorgular.istegeTeslimlerToplu(db, acik.map((i) => i.istekId))).map((t) => [t.istekId, t]));
  const adimlari = new Map<number, { opNo: number; istasyonId: number | null; ihtiyac: Map<number, bigint> }[]>();
  for (const x of isler) {
    const adimlar = typeof x.adimlar === 'function' ? await x.adimlar() : x.adimlar;
    adimlari.set(x.id, adimlar.map((a) => ({ opNo: a.opNo, istasyonId: a.istasyonId, ihtiyac: new Map(a.malzemeler.map((m) => [m, 0n])) })));
  }
  // Başka istasyona istenen malzeme bu adıma gelmez.
  const yeriTutar = (uretimEmriId: number, opNo: number, istasyonId: number | null): boolean => {
    const adimin = adimlari.get(uretimEmriId)?.find((a) => a.opNo === opNo)?.istasyonId ?? null;
    return istasyonId === null || adimin === null || adimin === istasyonId;
  };
  return (uretimEmriId, opNo, malzemeId) => acik
    .filter((i) => i.uretimEmriId === uretimEmriId && i.malzemeId === malzemeId && yeriTutar(uretimEmriId, opNo, i.istasyonId)
      && istegiAdiminMi(i, adimlari.get(uretimEmriId) ?? [], opNo))
    .map((i) => {
      const t = teslimler.get(i.istekId) ?? { yolda: '0', alinan: '0' };
      const kalan = istegeKalan(i.miktar, t);
      return { id: i.istekId, no: i.no, durum: i.durum, kalan: kalan > 0n ? kalan : 0n };
    });
}
// Depo (malzeme hazırla) ile operatör aynı işe aynı anda isterse biri ötekinin isteğini görmeden açmasın: işin kilidinden önce alınır.
// İşi yazma kilidiyle tutan yol (başlatma) bunu çağırmaz: ortak kilidi tutan depo işi beklerken karşılıklı kilitlenirler.
export const istekSirasiAl = (db: Db, uretimEmriId: number): Promise<void> => islemKilidiAl(db, 'stok.emir-malzeme-hazirla', uretimEmriId);
