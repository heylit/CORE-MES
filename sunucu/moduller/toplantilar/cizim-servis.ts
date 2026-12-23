import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama, yetkiYok } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { CizimSeciciCevabi, ToplantiCizimleriCevabi } from '#paylasilan/sozlesme/toplantilar.ts';
import { kisininGuncelRevizyonlari, kisininMalzemeCizimleri, kisininSecebildigiCizimler, kisininYayindakiCizimi } from '../belge-merkezi/disari.ts';
import { kisiAdlari } from '../kisiler/disari.ts';
import { emirMalzemeleri } from '../uretim-emirleri/disari.ts';
import {
  CIZIM_ISARETLI, CIZIM_KAPALI, CIZIM_KAYNAK_YOK, CIZIM_TEKRAR, CIZIM_TURU_DISI, CIZIM_YOK, GUNDEMDE_YOK, cizimYazilirMi, kopyaYazilirMi, gundemSirasiGecerliMi, toplantiCizimTuruMu,
} from './kurallar.ts';
import { gorunurToplanti, kilitli } from './servis.ts';
import * as s from './sorgular.ts';

// 4129-2 (TOP-22): toplantının çizimleri. Çizimi görmek Çizim Merkezi'nin okuma işlemini ister; kişinin işlemi belge-merkezi/disari
// sorusuyla anlaşılır (işlem listesi burada yinelenmez). Bağlamak ve kaldırmak toplantilar.yaz, okuma işlemi ve açık tutanak ister.
const yazarMi = (k: Kullanici): boolean => k.islemler.includes('toplantilar.yaz');
const cizimOkurMu = async (db: Db, k: Kullanici): Promise<boolean> => (await kisininSecebildigiCizimler(db, k, null)) !== null;

export async function toplantiCizimleri(db: Db, k: Kullanici, id: number): Promise<ToplantiCizimleriCevabi> {
  const t = await gorunurToplanti(db, k, id);
  if (!(await cizimOkurMu(db, k))) return { durum: 'yetkisiz', cizimler: [], izinler: { ekle: false, kopyaYaz: false }, kopyaKendiliginden: false };
  const satirlar = await s.cizimler(db, id);
  const adlar = await kisiAdlari(db, satirlar.map((c) => c.ekleyenKisiId));
  const guncel = await kisininGuncelRevizyonlari(db, k, satirlar.map((c) => c.belgeId));
  const kopyalar = new Map((t.durum === 'planlandi' ? [] : await s.cizimKopyalari(db, id)).map((x) => [x.cizimId, x]));
  return {
    durum: 'tamam',
    cizimler: satirlar.flatMap((c) => (toplantiCizimTuruMu(c.dosyaTuru) ? [{
      id: c.id, gundemSira: c.gundemSira, belgeId: c.belgeId, revizyonId: c.revizyonId, ad: c.ad, revKodu: c.revKodu, dosyaTuru: c.dosyaTuru,
      ekleyen: { id: c.ekleyenKisiId, ad: adlar.get(c.ekleyenKisiId) ?? '' }, eklendi: c.eklendi,
      yeniRevKodu: ((g) => (g !== undefined && g.revizyonId !== c.revizyonId ? (g.revKodu ?? '') : null))(guncel.get(c.belgeId)),
      kopya: ((x) => (x === undefined ? null : { klasorId: x.klasorId, dosyaAdi: x.dosyaAdi, yazildi: x.yazildi }))(kopyalar.get(c.id)),
    }] : [])),
    izinler: { ekle: yazarMi(k) && cizimYazilirMi(t.durum), kopyaYaz: yazarMi(k) && kopyaYazilirMi(t.durum) },
    kopyaKendiliginden: t.kopyaKendiliginden,
  };
}

async function yazilabilir(db: Db, k: Kullanici, id: number): Promise<void> {
  const t = await kilitli(db, k, id);
  if (!(await cizimOkurMu(db, k))) throw yetkiYok(CIZIM_KAYNAK_YOK);
  if (!cizimYazilirMi(t.durum)) throw cakisma(CIZIM_KAPALI);
}

// Yalnız şu an yayındaki revizyon bağlanır (kisininYayindakiCizimi kişinin okuma işlemiyle süzer; görmediği belge 404, varlık sızmaz).
export async function cizimBagla(
  db: Db, k: Kullanici, id: number, g: { belgeId: number; revizyonId: number; gundemSira: number | null },
): Promise<ToplantiCizimleriCevabi> {
  await yazilabilir(db, k, id);
  if (!gundemSirasiGecerliMi(g.gundemSira, (await s.gundem(db, id)).length)) throw dogrulama(GUNDEMDE_YOK, 'gundemSira');
  const c = await kisininYayindakiCizimi(db, k, g.belgeId, g.revizyonId);
  if (c === null) throw bulunamadi(CIZIM_KAYNAK_YOK);
  if (!toplantiCizimTuruMu(c.dosyaTuru)) throw dogrulama(CIZIM_TURU_DISI, 'belgeId');
  const eklenen = await s.cizimEkle(db, id, { gundemSira: g.gundemSira, belgeId: c.belgeId, revizyonId: c.revizyonId, ad: c.ad, revKodu: c.revKodu, dosyaTuru: c.dosyaTuru }, k.id);
  if (eklenen === null) throw cakisma(CIZIM_TEKRAR);
  return toplantiCizimleri(db, k, id);
}

export async function cizimKaldir(db: Db, k: Kullanici, id: number, cizimId: number): Promise<ToplantiCizimleriCevabi> {
  await yazilabilir(db, k, id);
  if (await s.cizimIsaretliMi(db, id, cizimId)) throw cakisma(CIZIM_ISARETLI);
  if (!(await s.cizimSil(db, id, cizimId))) throw bulunamadi(CIZIM_YOK);
  return toplantiCizimleri(db, k, id);
}

// Seçici: konu üretim emriyse emrin parçasının çizimleri öneri olarak gelir; arama Çizim Merkezi'nde yayındakiler arasında.
export async function cizimSecicisi(db: Db, k: Kullanici, id: number, ara: string): Promise<CizimSeciciCevabi> {
  const t = await gorunurToplanti(db, k, id);
  const bulunan = await kisininSecebildigiCizimler(db, k, ara);
  if (bulunan === null) throw yetkiYok(CIZIM_KAYNAK_YOK);
  const malzemeNo = t.uretimEmriId === null ? null : ((await emirMalzemeleri(db, [t.uretimEmriId])).get(t.uretimEmriId)?.malzemeNo ?? null);
  const oneriler = await kisininMalzemeCizimleri(db, k, malzemeNo === null ? [] : [malzemeNo]);
  const ozet = (c: { belgeId: number; revizyonId: number; ad: string; revKodu: string | null; dosyaTuru: string | null }) =>
    (toplantiCizimTuruMu(c.dosyaTuru) ? [{ belgeId: c.belgeId, revizyonId: c.revizyonId, ad: c.ad, revKodu: c.revKodu, dosyaTuru: c.dosyaTuru }] : []);
  return {
    oneriler: [...oneriler.values()].flat().flatMap(ozet),
    bulunanlar: bulunan.flatMap((b) => ozet({ belgeId: b.id, revizyonId: b.revizyonId, ad: b.ad, revKodu: b.revKodu, dosyaTuru: b.dosyaTuru })),
  };
}
