// Müşteri iadesi (4892): belge müşteriye, satır parçanın geldiği sevk çıkışına bağlanır; asıl lot, emir ve sipariş oradan okunur.
import type { Db } from '#cekirdek/db.ts';
import { cakisma, dogrulama, gecersiz } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { IadeBilgisi, IadeSevki, IadeSevkleriCevabi, IadeSikayeti, IadeSikayetleriCevabi, MalKabulKomutu } from '#paylasilan/sozlesme/stok.ts';
import { malzemeOzetleri } from '../../malzemeler/disari.ts';
import { firmaAdlari, firmaOzeti } from '../../musteri-tedarikci/disari.ts';
import { sevkIzleri } from '../../sevkiyat/disari.ts';
import { binde, bindenMetin, partiEtiketi } from '../kurallar.ts';
import {
  IADE_KARARI_KALITENIN, IADE_NEDENI_ADI, IADE_SEVKI_BASKA_MUSTERI, IADE_SEVKI_GERI_ALINMIS, IADE_SEVKI_YOK, iadeBilgisiEngeli, iadeKalani, iadeliSevkEngeli, iadeMusterisiEngeli, iadeSiniriAsimi, sevkinKalemi, uygunsuzlukAcilirMi,
} from '../musteri-iadesi-kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { emirNoDe, emirNoHaritasi } from './ortak.ts';

const SEVK_SINIRI = 500;
interface CozulenSevk { sevk: IadeSevki; malzemeId: number; geriAlindi: boolean; firmaIdler: number[] }
async function sevkleriCoz(db: Db, l: readonly sorgular.IadeSevkiHam[]): Promise<CozulenSevk[]> {
  if (l.length === 0) return [];
  const izler = await sevkIzleri(db, l.map((x) => ({ anahtar: x.hareketId, ...sevkinKalemi(x.aciklama), uretimEmriId: x.uretimEmriId ?? x.partiEmirId })));
  const nolar = await emirNoHaritasi(db, l.flatMap((x) => [x.uretimEmriId, x.partiEmirId]));
  return l.map((x) => {
    const iz = izler.get(x.hareketId);
    const emirId = x.uretimEmriId ?? x.partiEmirId;
    return {
      malzemeId: x.malzemeId, geriAlindi: x.geriAlindi, firmaIdler: iz?.firmaIdler ?? [],
      sevk: {
        hareketId: x.hareketId, zaman: x.zaman, miktar: bindenMetin(binde(x.miktar)), iadeEdilen: bindenMetin(binde(x.iadeEdilen)), kalan: iadeKalani(x.miktar, x.iadeEdilen),
        partiId: x.partiId, partiEtiketi: x.partiId === null ? null : partiEtiketi({ lotNo: x.lotNo, tedarikciPartiNo: x.tedarikciPartiNo, dokumNo: x.dokumNo, uretimEmriId: x.partiEmirId }, emirNoDe(nolar, x.partiEmirId)),
        parcaRevizyonu: x.parcaRevizyonu, sonKullanma: x.sonKullanma, uretimEmriId: emirId, emirNo: emirNoDe(nolar, emirId), siparisNo: iz?.siparisNo ?? null, irsaliyeNo: iz?.belgeNo ?? null,
        musteriBelli: (iz?.firmaIdler.length ?? 0) > 0,
      },
    };
  });
}
// Kişi eliyle yazılan sevkte müşteri kayıtta yoktur; o sevkler her müşteride görünür ve `musteriBelli: false` döner.
export async function iadeSevkleri(db: Db, a: { malzemeId: number; firmaId: number; duzeltilenId: number | null }): Promise<IadeSevkleriCevabi> {
  const l = await sorgular.malzemeninSevkCikislari(db, a.malzemeId, a.duzeltilenId, SEVK_SINIRI);
  const sevkler = (await sevkleriCoz(db, l)).filter((x) => (x.firmaIdler.length === 0 || x.firmaIdler.includes(a.firmaId)) && binde(x.sevk.kalan) > 0n);
  return { satirlar: sevkler.map((x) => x.sevk), sinirda: l.length >= SEVK_SINIRI };
}

export async function iadeMusterisiniDenetle(db: Db, tur: string, musteriFirmaId: number | null): Promise<void> {
  const engel = iadeMusterisiEngeli(tur, musteriFirmaId);
  if (engel) throw dogrulama(engel, 'musteriFirmaId');
  if (musteriFirmaId === null) return;
  const f = await firmaOzeti(db, musteriFirmaId);
  if (f === null || f.tur === 'tedarikci') throw dogrulama('İadenin müşterisi, müşteri türünde bir firma olmalı.', 'musteriFirmaId');
}
type KabulSatiri = MalKabulKomutu['satirlar'][number];
export interface IadeYazimi { bilgi: { sevkHareketId: number | null; neden: NonNullable<KabulSatiri['iade']>['neden']; aciklama: string | null } | null; parcaRevizyonu: string | null }
// Belgenin sevkleri baştan ve tek sırayla kilitlenir; aynı sevke yazılan iki iade ve sevkin geri alınması sıraya girer.
export const iadeSevkNolari = (satirlar: readonly KabulSatiri[]): number[] =>
  satirlar.flatMap((s) => (s.iade?.sevkHareketId == null || binde(s.miktar) === 0n ? [] : [Number(s.iade.sevkHareketId)]));
export const iadeSevkleriniKilitle = (db: Db, satirlar: readonly KabulSatiri[]): Promise<void> => sorgular.sevkCikislariniKilitle(db, iadeSevkNolari(satirlar));
export async function iadeSatiriniDenetle(db: Db, tur: string, musteriFirmaId: number | null, s: KabulSatiri, alan: string): Promise<IadeYazimi> {
  const engel = iadeBilgisiEngeli(tur, s.iade === undefined ? null : { ...s.iade, sevkHareketId: s.iade.sevkHareketId === null ? null : Number(s.iade.sevkHareketId) });
  if (engel) throw dogrulama(engel.ileti, `${alan}.${engel.alan}`);
  if (s.iade === undefined) return { bilgi: null, parcaRevizyonu: null };
  const bilgi = { sevkHareketId: s.iade.sevkHareketId === null ? null : Number(s.iade.sevkHareketId), neden: s.iade.neden, aciklama: s.iade.aciklama ?? null };
  if (bilgi.sevkHareketId === null) return { bilgi, parcaRevizyonu: null };
  const [x] = await sevkleriCoz(db, await sorgular.sevkCikislariBul(db, [bilgi.sevkHareketId]));
  if (x === undefined || x.malzemeId !== Number(s.malzemeId)) throw dogrulama(IADE_SEVKI_YOK, `${alan}.iade`);
  if (x.geriAlindi) throw cakisma(IADE_SEVKI_GERI_ALINMIS);
  if (x.firmaIdler.length > 0 && !x.firmaIdler.includes(musteriFirmaId!)) throw dogrulama(IADE_SEVKI_BASKA_MUSTERI, `${alan}.iade`);
  const asim = iadeSiniriAsimi(x.sevk.kalan, s.miktar);
  if (asim) throw cakisma(asim);
  return { bilgi, parcaRevizyonu: x.sevk.parcaRevizyonu };
}

// Mal kabul satırının iade bilgisi; iade bilgisi olmayan satır haritada yoktur.
export interface IadeSatiri extends IadeBilgisi {
  malKabulSatirId: number; malKabulId: number; malKabulNo: string; malzemeId: number; miktar: string; lotNo: string | null; musteriFirmaId: number | null; musteriAdi: string | null; asilLotEldeki: string | null;
}
export async function iadeSatirlari(db: Db, satirIdler: readonly number[]): Promise<Map<number, IadeSatiri>> {
  const l = await sorgular.iadeSatirlari(db, satirIdler);
  if (l.length === 0) return new Map();
  const sevkler = new Map((await sevkleriCoz(db, await sorgular.sevkCikislariBul(db, l.flatMap((x) => (x.sevkHareketId === null ? [] : [x.sevkHareketId]))))).map((x) => [x.sevk.hareketId, x.sevk]));
  const musteriler = await firmaAdlari(db, l.flatMap((x) => (x.musteriFirmaId === null ? [] : [x.musteriFirmaId])));
  const eldeki = await sorgular.lotEldekileri(db, [...sevkler.values()].flatMap((x) => (x.partiId === null ? [] : [x.partiId])));
  return new Map(l.map((x) => {
    const sevk = x.sevkHareketId === null ? null : sevkler.get(x.sevkHareketId) ?? null;
    return [x.satirId, {
      malKabulSatirId: x.satirId, malKabulId: x.malKabulId, malKabulNo: x.malKabulNo, malzemeId: x.malzemeId, miktar: bindenMetin(binde(x.miktar)), lotNo: x.lotNo, musteriFirmaId: x.musteriFirmaId,
      musteriAdi: x.musteriFirmaId === null ? null : musteriler.get(x.musteriFirmaId) ?? null, neden: x.neden, aciklama: x.aciklama, sevk,
      asilLotEldeki: sevk === null || sevk.partiId === null ? null : bindenMetin(binde(eldeki.get(sevk.partiId) ?? '0')),
    }];
  }));
}

// Uygunsuzluk Kalite Merkezi'nindir; stok onu ithal edemez, bağı sunucu/kablolama/stok.ts kurar. Olay kabulle aynı işlemde gelir.
export interface IadeUygunsuzlugu extends IadeSatiri { sikayetKimligi: string | null; nedenAdi: string; malzemeKod: string | null; malzemeAd: string | null; birim: string | null }
export type MusteriIadesiOlayi =
  | { tur: 'acildi'; satirlar: IadeUygunsuzlugu[] }
  | { tur: 'duzeltildi'; satirIdler: number[]; eskiNo: string; yeniNo: string };
export type MusteriIadesiDinleyicisi = (db: Db, k: Kullanici, olay: MusteriIadesiOlayi) => Promise<void>;
let dinleyici: MusteriIadesiDinleyicisi | null = null;
export function musteriIadesiDinleyicisiKaydet(d: MusteriIadesiDinleyicisi | null): void { dinleyici = d; }
// Şikâyet seçildiyse neden ne olursa olsun iade ona bağlanır; seçilmediyse kayıt yalnız kusurlu dönende açılır.
export async function iadeUygunsuzluklariniAc(db: Db, k: Kullanici, girenler: readonly { satirId: number; sikayetKimligi: string | null }[]): Promise<void> {
  if (dinleyici === null || girenler.length === 0) return;
  const sikayetler = new Map(girenler.map((x) => [x.satirId, x.sikayetKimligi]));
  const satirlar = [...(await iadeSatirlari(db, girenler.map((x) => x.satirId))).values()].filter((x) => sikayetler.get(x.malKabulSatirId) != null || uygunsuzlukAcilirMi(x.neden));
  if (satirlar.length === 0) return;
  const kartlar = await malzemeOzetleri(db, satirlar.map((x) => x.malzemeId));
  await dinleyici(db, k, { tur: 'acildi', satirlar: satirlar.map((x) => {
    const m = kartlar.get(x.malzemeId);
    return { ...x, sikayetKimligi: sikayetler.get(x.malKabulSatirId) ?? null, nedenAdi: IADE_NEDENI_ADI[x.neden], malzemeKod: m?.kod ?? null, malzemeAd: m?.ad ?? null, birim: m?.birim ?? null };
  }) });
}
export async function iadeDuzeltmesiniBildir(db: Db, k: Kullanici, a: { satirIdler: number[]; eskiNo: string; yeniNo: string }): Promise<void> {
  if (dinleyici !== null && a.satirIdler.length > 0) await dinleyici(db, k, { tur: 'duzeltildi', ...a });
}

// Parçadan önce açılmış şikâyetler; kaydı Kalite Merkezi verir (bağ kablolamada). haricSatirIdler: düzeltilen belgenin satırları, onların
// kendi açtığı kayıt düzeltmeyle kapanacağından seçilemez.
export type AcikSikayetCozucusu = (db: Db, a: { malzemeKod: string | null; musteriFirmaId: number; haricSatirIdler: readonly number[] }) => Promise<IadeSikayeti[]>;
export type IadeSikayetBagiCozucusu = (db: Db, satirIdler: readonly number[]) => Promise<ReadonlyMap<number, { kimlik: string; no: string }>>;
let acikSikayetCozucu: AcikSikayetCozucusu | null = null;
let sikayetBagiCozucu: IadeSikayetBagiCozucusu | null = null;
export function acikSikayetCozucusuKaydet(c: AcikSikayetCozucusu | null): void { acikSikayetCozucu = c; }
export function iadeSikayetBagiCozucusuKaydet(c: IadeSikayetBagiCozucusu | null): void { sikayetBagiCozucu = c; }
export async function iadeSikayetleri(db: Db, a: { malzemeId: number; firmaId: number; duzeltilenId: number | null }): Promise<IadeSikayetleriCevabi> {
  if (acikSikayetCozucu === null) return { satirlar: [] };
  const kod = (await malzemeOzetleri(db, [a.malzemeId])).get(a.malzemeId)?.kod ?? null;
  const haricSatirIdler = a.duzeltilenId === null ? [] : (await sorgular.malKabulSatirlari(db, a.duzeltilenId)).map((s) => s.id);
  return { satirlar: await acikSikayetCozucu(db, { malzemeKod: kod, musteriFirmaId: a.firmaId, haricSatirIdler }) };
}
export const iadeSikayetBaglari = async (db: Db, satirIdler: readonly number[]): Promise<ReadonlyMap<number, { kimlik: string; no: string }>> =>
  (sikayetBagiCozucu === null || satirIdler.length === 0 ? new Map() : sikayetBagiCozucu(db, satirIdler));

// Sevk çıkışı geri alınırken: iadesi duran sevk geri alınmaz, yoksa parça hem müşteride hem depoda sayılır.
export async function iadeliSevkDenetle(db: Db, h: { id: number; tur: string; cikisNedeni: string | null }): Promise<void> {
  if (h.tur !== 'cikis' || h.cikisNedeni !== 'sevk') return;
  await sorgular.sevkCikislariniKilitle(db, [h.id]);
  const engel = iadeliSevkEngeli(await sorgular.sevkinIadeNolari(db, h.id));
  if (engel) throw cakisma(engel);
}

// Kararı kalitenindir (Kalite Merkezi verir, bağı kablolama kurar): kararı bitmemiş iade karantinadan depocunun eliyle çıkmaz.
export type IadeKarariBekleyenCozucusu = (db: Db, partiIdler: readonly number[]) => Promise<ReadonlySet<number>>;
let bekleyenCozucu: IadeKarariBekleyenCozucusu | null = null;
export function iadeKarariBekleyenCozucusuKaydet(c: IadeKarariBekleyenCozucusu | null): void { bekleyenCozucu = c; }
export async function karantinadakiIadeDenetle(db: Db, konumTuru: string, partiId: number | null): Promise<void> {
  if (konumTuru !== 'karantina' || partiId === null || bekleyenCozucu === null) return;
  if ((await bekleyenCozucu(db, [partiId])).has(partiId)) throw gecersiz(IADE_KARARI_KALITENIN);
}
export const partilerinIadeSatirlari = (db: Db, partiIdler: readonly number[]): Promise<Map<number, number>> => sorgular.partilerinIadeSatirlari(db, partiIdler);
