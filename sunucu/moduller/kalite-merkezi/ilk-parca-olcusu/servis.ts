import { z } from 'zod';
import type { Db } from '#cekirdek/db.ts';
import { cakisma, dogrulama } from '#cekirdek/hata.ts';
import { kmNumuneKurali } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import { sistemAyariOku } from '../../ayarlar/disari.ts';
import { yururlukteOperasyonlar } from '../../rota/disari.ts';
import { eskiRevizyonlar } from '../kurallar.ts';
import { parcalarinNumunePlanlari, resimBalonlari, resimGruplari } from '../sorgular.ts';
import { ilkParcaOlcuDurumu, onayEngeli, type IlkParcaOlcuGirdisi, type IlkParcaOlcusu, type IlkParcaResmi, type OlcusuzOnayKipi } from './kurallar.ts';
import * as sorgular from './sorgular.ts';

export interface OlculecekAdim { uretimEmriId: number; isEmriId: number | null; opNo: number | null; malzemeNo: number | null }

const kurallarSemasi = z.array(kmNumuneKurali);

// Okunamayan değer kurulum değeridir (Gerekçeyle geç): satır kendiliğinden ne durdurur ne gevşer.
export async function olcusuzOnayKipi(db: Db): Promise<OlcusuzOnayKipi> {
  const deger = await sistemAyariOku(db, 'kalite-merkezi.ilk-parca-olcusuz');
  return deger === 'durdur' || deger === 'gec' ? deger : 'sor';
}

export const emrinSonOlcumu = sorgular.emrinSonOlcumu;

// Adımların ölçü durumu, verilen sırayla; adım sayısından bağımsız sayıda sorgu.
export const ilkParcaOlculeri = async (db: Db, adimlar: readonly OlculecekAdim[]): Promise<IlkParcaOlcusu[]> =>
  (await ilkParcaGirdileri(db, adimlar)).map(ilkParcaOlcuDurumu);

export async function ilkParcaGirdileri(db: Db, adimlar: readonly OlculecekAdim[]): Promise<IlkParcaOlcuGirdisi[]> {
  const olculen = adimlar.flatMap((a) => (a.isEmriId === null || a.malzemeNo === null ? [] : [{ uretimEmriId: a.uretimEmriId, isEmriId: a.isEmriId, malzemeNo: a.malzemeNo }]));
  const nolar = [...new Set(olculen.map((a) => a.malzemeNo))];
  if (nolar.length === 0) return adimlar.map(() => ({ opNo: null, kurallar: [], resimler: [], opNolari: [], olcumler: [], numuneBalonlari: [] }));
  const operasyonlar = await yururlukteOperasyonlar(db, nolar);
  const opNo = new Map(operasyonlar.map((o): [number, number] => [o.operasyonId, o.opNo]));
  const planlar = (await parcalarinNumunePlanlari(db, nolar)).map((p) => ({ ...p, opNo: (p.operasyonId === null ? undefined : opNo.get(p.operasyonId)) ?? p.opNo }));
  const satirlar = await sorgular.etkinResimler(db, nolar);
  const eski = new Set(nolar.flatMap((no) => [...eskiRevizyonlar(satirlar.filter((r) => r.malzemeNo === no))]));
  const guncel = satirlar.filter((r) => !eski.has(r.id));
  const balonlar = await resimBalonlari(db, guncel.map((r) => r.id));
  const gruplar = await resimGruplari(db, guncel.map((r) => r.id));
  const resimler = new Map(nolar.map((no): [number, IlkParcaResmi[]] => [no, guncel.filter((r) => r.malzemeNo === no).map((r) => ({
    balonlar: balonlar.filter((b) => b.resimId === r.id),
    gruplar: gruplar.filter((g) => g.resimId === r.id).map((g) => ({ balonlar: g.balonlar, opNolari: g.operasyonlar.flatMap((o) => opNo.get(o) ?? []) })),
  }))]));
  const olcumler = await sorgular.donemOlcumleri(db, olculen);
  const numuneler = await sorgular.donemNumuneleri(db, olculen);
  return adimlar.map((a) => ({
    opNo: a.isEmriId === null || a.malzemeNo === null ? null : a.opNo,
    kurallar: planlar.filter((p) => p.malzemeNo === a.malzemeNo && p.opNo === a.opNo).flatMap((p) => kurallarSemasi.parse(p.kurallar)),
    resimler: (a.malzemeNo === null ? undefined : resimler.get(a.malzemeNo)) ?? [],
    opNolari: operasyonlar.filter((o) => o.malzemeId === a.malzemeNo).map((o) => o.opNo),
    olcumler: olcumler.filter((o) => o.isEmriId === a.isEmriId),
    numuneBalonlari: numuneler.filter((n) => n.isEmriId === a.isEmriId && n.opNo === a.opNo).flatMap((n) => n.balonlar),
  }));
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
