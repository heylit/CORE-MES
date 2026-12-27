import type { Db } from '#cekirdek/db.ts';
import { kapananAileler } from '../../uretim-emirleri/disari.ts';
import { artanDokumu, type ArtanDevri, type ArtanHareketi, type ArtanDokumu, type ArtanPayi } from '../artan-kurallar.ts';
import { binde } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { emirAilesi, emirleriyle } from './kol-emri.ts';

// 4985: bitmiş işlerden artan işlenmiş parça, satır satır (kurallar: artanPaylari). Lotu bir emrin olan satır burada yoktur: o parça lotun emrinindir.
type Yer = Omit<sorgular.ArtanYeri, 'statuId' | 'kaliteDurumu'> & { statuId: number | null; kaliteDurumu?: sorgular.ArtanYeri['kaliteDurumu'] };
export type ArtanDefteri = (x: Yer) => readonly ArtanPayi[];
const satirNo = (x: Yer): string => [x.malzemeId, x.statuId, x.konumId, x.partiId, x.kaliteDurumu ?? 'serbest'].join(':');
const urunVeHal = (satir: string): string => satir.split(':', 2).join(':');

// Bitmiş işlerden artanı ya da açık eksisi olan satırlar, yeriyle.
export interface DokumSatiri extends ArtanDokumu { yer: sorgular.ArtanYeri }
// Malzemenin bütün hareketleri okunur: bir istekte bir kez okunur, ihtiyacı olana verilir.
export type ArtanDokumleri = ReadonlyMap<string, DokumSatiri>;
// hepsi: ailesinde kapanmış iş kalmamış malzeme de okunur (parça sahibi kaydının açılışı); yoksa artan yoktur, hareketler okunmaz.
export async function artanDokumuOku(db: Db, malzemeler: readonly number[], g: { hepsi?: true } = {}): Promise<ArtanDokumleri> {
  const ham = malzemeler.length === 0 ? [] : await sorgular.artanHareketleri(db, [...new Set(malzemeler)]);
  const emirler = [...new Set(ham.flatMap((h) => [h.uretimEmriId ?? [], h.yeniEmirId ?? []].flat()))];
  if (emirler.length === 0) return new Map();
  // Emre katılmış kolun parçası katıldığı emrindir.
  const ana = new Map((await emirleriyle(db, emirler.map((e) => ({ asil: e, uretimEmriId: e })))).map((x) => [x.asil, x.uretimEmriId]));
  const kapananlar = await kapananAileler(db, [...ana.values()]);
  if (kapananlar.length === 0 && g.hepsi !== true) return new Map();
  const { ustleri } = await emirAilesi(db, [...new Set(ana.values())]);
  const hareketler = ham.map((h): ArtanHareketi | ArtanDevri => {
    const [kaynak, hedef] = [h.kaynak, h.hedef].map((u) => (u === null ? null : satirNo({ malzemeId: h.malzemeId, ...u })));
    const emirId = h.uretimEmriId === null ? null : ana.get(h.uretimEmriId)!;
    return h.yeniEmirId === null ? { emirId, kaynak: kaynak!, hedef: hedef!, miktar: binde(h.miktar), eksi: h.eksi } : { satir: kaynak!, eskiEmirId: emirId!, yeniEmirId: ana.get(h.yeniEmirId)!, miktar: binde(h.miktar) };
  });
  const yerler = new Map(ham.flatMap((h) => [h.kaynak, h.hedef].flatMap((u) => (u === null ? [] : [{ malzemeId: h.malzemeId, ...u }]))).map((y) => [satirNo(y), y]));
  return new Map([...artanDokumu(hareketler, kapananlar, urunVeHal, ustleri)].map(([no, d]) => [no, { ...d, yer: yerler.get(no)! }]));
}
export const dokumunDefteri = (dokum: ArtanDokumleri): ArtanDefteri => (x) => (x.statuId === null ? [] : dokum.get(satirNo(x))?.paylar ?? []);
// Satırda duran parça işe göre; kapanmış işin başka yerdeki eksisi düşülmemiştir.
export const dokumunDuranlari = (dokum: ArtanDokumleri): ArtanDefteri => (x) => (x.statuId === null ? [] : dokum.get(satirNo(x))?.duranlar ?? []);
export const artanDefteri = async (db: Db, malzemeler: readonly number[]): Promise<ArtanDefteri> => dokumunDefteri(await artanDokumuOku(db, malzemeler));
// İşin operasyondaki açık eksisi. İş yazılmadan gelmiş parça lotsuz satırda eksiyi kapatmış görünür; sahibi bitmiş işse eksi açıktır, onu defter bilir.
export function dokumunEksileri(dokum: ArtanDokumleri): (y: { malzemeId: number; statuId: number; uretimEmriId: number }) => bigint {
  const satirlar = [...dokum.values()];
  return (y) => satirlar.filter((d) => d.yer.malzemeId === y.malzemeId && d.yer.statuId === y.statuId).flatMap((d) => d.eksiler)
    .filter((e) => e.emirId === y.uretimEmriId).reduce((t, e) => t + e.miktar, 0n);
}
