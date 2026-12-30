import type { Db } from '#cekirdek/db.ts';
import { cakisma, dogrulama } from '#cekirdek/hata.ts';
import { sistemAyariOku } from '../../ayarlar/disari.ts';
import { bekleyenOncesi, isEmriOperasyonKimlikleri } from '../../uretim-emirleri/disari.ts';
import { adimTerminalHalleri } from '../adim-terminali.ts';
import { eskiRevizyonlar } from '../kurallar.ts';
import { adiminPlani } from '../numune-plani/kurallar.ts';
import { parcaPlanlari } from '../numune-plani/servis.ts';
import { resimBalonlari, resimGruplari } from '../sorgular.ts';
import { ilkParcaOlcuDurumu, kararliAdetler, onayEngeli, type IlkParcaOlcuGirdisi, type IlkParcaOlcusu, type IlkParcaResmi, type OlcusuzOnayKipi } from './kurallar.ts';
import * as sorgular from './sorgular.ts';

export interface OlculecekAdim { uretimEmriId: number; isEmriId: number | null; opNo: number | null; malzemeNo: number | null }

// Okunamayan değer kurulum değeridir (Gerekçeyle geç): satır kendiliğinden ne durdurur ne gevşer.
export async function olcusuzOnayKipi(db: Db): Promise<OlcusuzOnayKipi> {
  const deger = await sistemAyariOku(db, 'kalite-merkezi.ilk-parca-olcusuz');
  return deger === 'durdur' || deger === 'gec' ? deger : 'sor';
}

export const emrinSonOlcumu = sorgular.emrinSonOlcumu;

// Adımların ölçü durumu, verilen sırayla; adım sayısından bağımsız sayıda sorgu.
export const ilkParcaOlculeri = async (db: Db, adimlar: readonly OlculecekAdim[]): Promise<IlkParcaOlcusu[]> =>
  (await ilkParcaGirdileri(db, adimlar)).map(ilkParcaOlcuDurumu);

// Parçaların geçerli resimleri (eski revizyon dışında) balon ve gruplarıyla: ölçülecek ölçünün kaynağı.
export async function ilkParcaResimleri(db: Db, nolar: readonly number[]): Promise<Map<number, (IlkParcaResmi & { id: number })[]>> {
  if (nolar.length === 0) return new Map();
  const satirlar = await sorgular.etkinResimler(db, nolar);
  const eski = new Set(nolar.flatMap((no) => [...eskiRevizyonlar(satirlar.filter((r) => r.malzemeNo === no))]));
  const guncel = satirlar.filter((r) => !eski.has(r.id));
  const balonlar = await resimBalonlari(db, guncel.map((r) => r.id));
  const gruplar = await resimGruplari(db, guncel.map((r) => r.id));
  return new Map(nolar.map((no) => [no, guncel.filter((r) => r.malzemeNo === no).map((r) => ({
    id: r.id, balonlar: balonlar.filter((b) => b.resimId === r.id),
    gruplar: gruplar.filter((g) => g.resimId === r.id).map((g) => ({ balonlar: g.balonlar, operasyonlar: g.operasyonlar })),
  }))]));
}

export async function ilkParcaGirdileri(db: Db, adimlar: readonly OlculecekAdim[]): Promise<IlkParcaOlcuGirdisi[]> {
  const olculen = adimlar.flatMap((a) => (a.isEmriId === null || a.malzemeNo === null ? [] : [{ uretimEmriId: a.uretimEmriId, isEmriId: a.isEmriId, malzemeNo: a.malzemeNo }]));
  const nolar = [...new Set(olculen.map((a) => a.malzemeNo))];
  if (nolar.length === 0) return adimlar.map(() => ({ opNo: null, operasyon: null, kurallar: [], resimler: [], operasyonlar: [], olcumler: [], numuneBalonlari: [], kararli: new Map() }));
  const { planlar, rota } = await parcaPlanlari(db, nolar);
  const kimlikler = await isEmriOperasyonKimlikleri(db, olculen.map((a) => a.isEmriId));
  const resimler = await ilkParcaResimleri(db, nolar);
  const olcumler = await sorgular.donemOlcumleri(db, olculen);
  const numuneler = await sorgular.donemNumuneleri(db, olculen);
  const oncesi = await bekleyenOncesi(db, olculen.map((a) => a.isEmriId));
  const terminal = await adimTerminalHalleri(db, [...new Set(oncesi.map((s) => s.isEmriId))]);
  return adimlar.map((a) => {
    const parcaRotasi = (a.malzemeNo === null ? undefined : rota.get(a.malzemeNo)) ?? [];
    const kimlik = a.isEmriId === null ? null : kimlikler.get(a.isEmriId) ?? null;
    return {
      opNo: a.isEmriId === null || a.malzemeNo === null ? null : a.opNo,
      // Kimliksiz adımın (rotasız emir) operasyonu, bugün o numarayı taşıyan operasyondur.
      operasyon: kimlik ?? parcaRotasi.find((o) => o.opNo === a.opNo)?.operasyonId ?? null,
      kurallar: a.malzemeNo === null || a.opNo === null ? [] : adiminPlani(planlar.get(a.malzemeNo) ?? [], parcaRotasi, { operasyonId: kimlik, opNo: a.opNo })?.kurallar ?? [],
      resimler: (a.malzemeNo === null ? undefined : resimler.get(a.malzemeNo)) ?? [],
      operasyonlar: parcaRotasi.map((o) => o.operasyonId),
      olcumler: olcumler.filter((o) => o.isEmriId === a.isEmriId),
      numuneBalonlari: numuneler.filter((n) => n.isEmriId === a.isEmriId && n.opNo === a.opNo).flatMap((n) => n.balonlar),
      kararli: kararliAdetler(oncesi.filter((s) => s.isEmriId === a.isEmriId), (a.isEmriId === null ? undefined : terminal.get(a.isEmriId))?.partiler ?? []),
    };
  });
}

export async function onayaIzin(db: Db, olcu: IlkParcaOlcusu, gerekce: string | null): Promise<void> {
  const engel = onayEngeli(olcu, await olcusuzOnayKipi(db), gerekce);
  if (engel === null) return;
  throw engel.tur === 'durdur' ? cakisma(engel.ileti) : dogrulama(engel.ileti, 'gerekce');
}

// Periyodik numune kapısı terminal modülündedir ve o modül kalite-merkezi'ni ithal eder; okuyucu kablolamada bağlanır. Bağ yoksa kapı kapalıdır.
// Her adım için, verilen sırayla: son periyodik karar ret mi ve ilk parça kapısı da açık mı.
export interface AdimKapilari { periyodikRet: boolean; ilkParca: boolean }
export type AdimKapilariCozucusu = (db: Db, adimlar: readonly { uretimEmriId: number; isEmriId: number | null }[]) => Promise<AdimKapilari[]>;
let kapiCozucusu: AdimKapilariCozucusu | null = null;
export const adimKapilariCozucusuKaydet = (c: AdimKapilariCozucusu | null): void => { kapiCozucusu = c; };

export async function adimKapilari(db: Db, adimlar: readonly { uretimEmriId: number; isEmriId: number | null }[]): Promise<AdimKapilari[]> {
  const retli = kapiCozucusu === null || adimlar.length === 0 ? new Set<number>() : await sorgular.numunesiReddedilenEmirler(db, adimlar.map((a) => a.uretimEmriId));
  const sorulan = adimlar.filter((a) => retli.has(a.uretimEmriId));
  const kapilar = kapiCozucusu === null || sorulan.length === 0 ? [] : await kapiCozucusu(db, sorulan);
  return adimlar.map((a) => kapilar[sorulan.indexOf(a)] ?? { periyodikRet: false, ilkParca: true });
}
