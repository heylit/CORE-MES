import type { Db } from '#cekirdek/db.ts';
import { serbestYiginMi, type SayimYigini } from '#paylasilan/sayim-yigini.ts';
import { ACIK_EMIR_DURUMLARI } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { acikAdimKalanlari, emirDurumlari, emirNolari, emirlerinIsEmriIdleri, emirlerinKatildigi, ustleriyleStoktanOnceKilitle } from '../../uretim-emirleri/disari.ts';
import { EKSI_TESLIM_BEKLIYOR, eksiAdimBekliyor, eksiParcaBekliyor } from '../sayim-kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { adimParcasi } from './dis-akis.ts';
import { emirAilesi } from './kol-emri.ts';
import { lotsuzEksiler } from './lotsuz-eksi.ts';
import { adimBilgisi } from './uretim.ts';

// 5013: eksiye düşmüş işlem görmüş satır, kendiliğinden kapanma yolu kalmadıysa sayımla kapanır. Erken sayılırsa parça sonradan ikinci kez
// stoğa girer; bu yüzden eksiyi yazan işlerden biri parçayı hâlâ getirebiliyorsa satır sayılmaz.
export interface EksiSatiri extends SayimYigini { konumId: number }

// Satırda açık eksisi olan işler. Elle hareketle eksiye düşmüş satırda iş yoktur.
async function eksiyiYazanlar(db: Db, y: EksiSatiri): Promise<number[]> {
  if (y.partiId === null && y.statuId !== null && y.kaliteDurumu === 'serbest') {
    return (await lotsuzEksiler(db, [y.malzemeId])).filter((x) => x.konumId === y.konumId && x.statuId === y.statuId).flatMap((x) => [...x.eksiler.keys()]);
  }
  return sorgular.satirdaEksisiOlanlar(db, y);
}
interface Aile { yazanlar: number[]; getirenler: number[]; uyeler: number[] }
// getirenler: eksiyi yazan iş, parçasının geldiği üst işler ve bunların katıldığı işler. Alttaki kollar parçayı buradan alır, buraya getirmez.
async function eksininAilesi(db: Db, y: EksiSatiri): Promise<Aile> {
  const yazanlar = [...new Set(await eksiyiYazanlar(db, y))];
  if (yazanlar.length === 0) return { yazanlar, getirenler: [], uyeler: [] };
  const aile = await emirAilesi(db, yazanlar);
  const yukari = [...new Set(yazanlar.flatMap((e) => [e, ...aile.ustleri(e)]))];
  const getirenler = [...new Set([...yukari, ...[...(await emirlerinKatildigi(db, yukari)).values()].map((x) => x.emirId)])];
  return { yazanlar, getirenler, uyeler: [...new Set([...getirenler, ...aile.uyeler])] };
}

// Satır sayılamıyorsa nedeni, sayılabiliyorsa null. Satırın eksi olduğunu çağıran bilir.
export async function eksiSatiriEngeli(db: Db, y: EksiSatiri): Promise<string | null> {
  const { getirenler, uyeler } = await eksininAilesi(db, y);
  if (await sorgular.parcaninBekleyenTeslimiVarMi(db, { ...y, emirler: uyeler })) return EKSI_TESLIM_BEKLIYOR;
  if (getirenler.length === 0) return null;
  const durumlar = await emirDurumlari(db, getirenler);
  const aciklar = getirenler.filter((e) => (ACIK_EMIR_DURUMLARI as readonly string[]).includes(durumlar.get(e) ?? ''));
  if (aciklar.length === 0) return null;
  const nolar = await emirNolari(db, aciklar);
  const no = (e: number): string => nolar.get(e) ?? `#${String(e)}`;
  const adimlar = await emirlerinIsEmriIdleri(db, aciklar);
  const kalanlar = await acikAdimKalanlari(db, aciklar);
  for (const e of aciklar) {
    for (const isEmriId of adimlar.get(e) ?? []) {
      if ((kalanlar.get(isEmriId)?.kalan ?? 0) <= 0) continue;
      const bilgi = await adimBilgisi(db, isEmriId);
      // Hatalı parçanın kalite ve tekrar adımının sağlam sayımı stok yazmaz.
      if (bilgi === null || bilgi.zincirDisi) continue;
      const parca = await adimParcasi(db, e, isEmriId, 1n);
      if (parca !== null && parca.malzemeId === y.malzemeId && parca.statuId === y.statuId) return eksiAdimBekliyor(no(e), bilgi.opNo);
    }
  }
  const [baska] = await sorgular.parcaninBaskaYeri(db, { ...y, emirler: aciklar });
  return baska === undefined ? null : eksiParcaBekliyor(no(baska.uretimEmriId), baska.konumKod);
}
// Gözün eksiye düşmüş işlem görmüş satırları, sayılamayanın nedeniyle.
export async function eksiSatirEngelleri<T extends EksiSatiri & { miktar: string }>(db: Db, satirlar: readonly T[]): Promise<Map<T, string | null>> {
  const sonuc = new Map<T, string | null>();
  for (const s of satirlar) if (!serbestYiginMi(s) && s.miktar.startsWith('-')) sonuc.set(s, await eksiSatiriEngeli(db, s));
  return sonuc;
}

// Onay, eksiyi yazan işleri üstleriyle bakiyeden önce ve tek sırada kilitler: bitişi geri alma ve sayım aynı emirleri önce kilitler.
export async function eksiSahipleriniKilitle(db: Db, satirlar: readonly EksiSatiri[]): Promise<Set<number>> {
  const emirler = new Set<number>();
  for (const s of satirlar) for (const e of (await eksininAilesi(db, s)).getirenler) emirler.add(e);
  await ustleriyleStoktanOnceKilitle(db, [...emirler]);
  return emirler;
}
export const eksininSahipleri = async (db: Db, y: EksiSatiri): Promise<number[]> => (await eksininAilesi(db, y)).getirenler;
