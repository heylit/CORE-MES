// 5818: müşteriden dönen parçanın siparişteki izi. İadeler stoktadır; stok bu modülü ithal ettiğinden okuma çözücüyle gelir (kablolama).
// Her okuyucu (kalan, sevk adayı, fazla sorusu, ayırma, kapanış) aynı `kalemIadeleri` sonucunu kullanır.
import type { Db } from '#cekirdek/db.ts';
import type { IadeNedeni } from '#paylasilan/sozlesme/stok.ts';
import { kalemleriGetir } from '../sorgular.ts';
import { teslimSevkleriniOku, type TeslimSevki } from '../teslim-sevkleri.ts';
import { grupla, kalemIadesi, yerineAdayi, type IadeKarari, type KalemIadesi } from './kurallar.ts';
import * as sorgular from './sorgular.ts';

export interface SiparisIadesi {
  malKabulSatiriId: number; malKabulId: number; malKabulNo: string; an: string;
  // Düzeltilen belge zincirinin ilk anı: düzeltme eski iadeyi yeni saymaz.
  ilkAn: string;
  lotNo: string | null; neden: IadeNedeni; aciklama: string | null; satirId: number; takvimId: number | null; miktar: number; geriGonderilen: number;
}
export type SiparisIadeCozucusu = (db: Db, malzemeNolari: readonly number[]) => Promise<SiparisIadesi[]>;
let cozucu: SiparisIadeCozucusu | null = null;
export function siparisIadeCozucusuKaydet(c: SiparisIadeCozucusu | null): void { cozucu = c; }

interface IadeKaydi { iade: SiparisIadesi; eski: boolean; kararlar: sorgular.IadeKarariHam[] }
export interface KalemIadeleri extends KalemIadesi { iadeler: IadeKaydi[]; sevkler: TeslimSevki[]; giden: number; emirdenGiden: number }

export const kararHali = (k: sorgular.IadeKarariHam | undefined): IadeKarari | null =>
  (k === undefined ? null : { gonderilecek: Number(k.gonderilecek), gonderilmeyecek: Number(k.gonderilmeyecek), neden: k.neden, baslangic: k.baslangic });
const sayilir = (x: IadeKaydi): boolean => !x.eski || x.kararlar.length > 0;
export function iadeleriHesapla(iadeler: IadeKaydi[], sevkler: TeslimSevki[]): KalemIadeleri {
  const topla = (l: readonly TeslimSevki[]): number => Math.round(l.reduce((t, s) => t + Number(s.adet), 0) * 10_000) / 10_000;
  return {
    ...kalemIadesi(iadeler.filter(sayilir).map((x) => ({ takvimId: x.iade.takvimId, miktar: x.iade.miktar, geriGonderilen: x.iade.geriGonderilen, karar: kararHali(x.kararlar[0]) })),
      sevkler.map((s) => ({ takvimId: s.takvimId, adet: Number(s.adet), zaman: s.zaman }))),
    iadeler, sevkler, giden: topla(sevkler), emirdenGiden: topla(sevkler.filter((s) => s.emirden)),
  };
}
// İadesi olmayan kalem haritada yoktur. Sabit sayıda sorgu; iadesi olmayan kümede yalnız iade okuması yapılır.
export async function kalemIadeleri(db: Db, kalemler: readonly { id: number; malzemeNo: number }[]): Promise<Map<number, KalemIadeleri>> {
  if (cozucu === null || kalemler.length === 0) return new Map();
  const idler = new Set(kalemler.map((k) => k.id));
  const iadeler = (await cozucu(db, [...new Set(kalemler.map((k) => k.malzemeNo))])).filter((x) => idler.has(x.satirId));
  if (iadeler.length === 0) return new Map();
  const esik = Date.parse((await sorgular.iadeEsigi(db)) ?? new Date(0).toISOString());
  const kararlar = grupla(await sorgular.iadeKararlari(db, iadeler.map((x) => x.malKabulSatiriId)), (k) => k.malKabulSatiriId);
  const satirlar = [...new Set(iadeler.map((x) => x.satirId))];
  const sevkler = grupla(await teslimSevkleriniOku(db, satirlar), (s) => s.satirId);
  const kayitlar = grupla(iadeler.map((iade): IadeKaydi => ({ iade, eski: Date.parse(iade.ilkAn) <= esik, kararlar: kararlar.get(iade.malKabulSatiriId) ?? [] })), (x) => x.iade.satirId);
  return new Map([...kayitlar].map(([id, l]) => [id, iadeleriHesapla(l, sevkler.get(id) ?? [])]));
}
export const satirIadeleri = async (db: Db, satirIdleri: readonly number[]): Promise<Map<number, KalemIadeleri>> =>
  (cozucu === null || satirIdleri.length === 0 ? new Map() : kalemIadeleri(db, (await kalemleriGetir(db, [...new Set(satirIdleri)])).map((k) => ({ id: k.id, malzemeNo: k.malzeme_no }))));

// Sevkiyattaki kaleme göre iadenin yerine giden adet: satış faturasında o sevk ikinci kez seçilmesin diye yazılır.
export async function yerineGidenKalemler(db: Db, satirIdleri: readonly number[]): Promise<Map<number, number>> {
  return new Map([...(await satirIadeleri(db, satirIdleri)).values()].flatMap((k) => k.sevkler.flatMap((s, i) => { const pay = k.yerinePaylari[i] ?? 0; return pay > 0 ? [[s.kalemId, pay] as const] : []; })));
}

// Teslim performansı ilk teslimi ölçer: iadenin yerine giden adet düşülür, yoksa sipariş dolmadan dolmuş görünürdü.
export async function yerineGidensizSevkler(db: Db, kalemler: readonly { id: number; malzemeNo: number }[], sevkler: readonly TeslimSevki[]): Promise<TeslimSevki[]> {
  const iadeler = await kalemIadeleri(db, kalemler);
  if (iadeler.size === 0) return [...sevkler];
  return [
    ...sevkler.filter((s) => !iadeler.has(s.satirId)),
    ...[...iadeler.values()].flatMap((k) => k.sevkler.flatMap((s, i) => { const kalan = Number(s.adet) - (k.yerinePaylari[i] ?? 0); return kalan > 1e-9 ? [{ ...s, adet: String(kalan) }] : []; })),
  ];
}
// Üretilen kalemin iade yerine doğrudan siparişten gönderilecek adedi; gönderilecek kararı olmayan kalem haritada yoktur.
export async function yerineAdaylari(db: Db, kalemler: readonly { id: number; malzemeNo: number; miktar: number }[]): Promise<Map<number, { miktar: number; iade: KalemIadeleri }>> {
  const iadeler = await kalemIadeleri(db, kalemler);
  return new Map(kalemler.flatMap((k) => {
    const iade = iadeler.get(k.id);
    return iade === undefined || iade.gonderilecek <= 0 ? [] : [[k.id, { miktar: yerineAdayi(k.miktar, iade, iade.emirdenGiden), iade }] as const];
  }));
}
