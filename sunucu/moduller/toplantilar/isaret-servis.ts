import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama, yetkiYok } from '#cekirdek/hata.ts';
import { surumluGuncelle } from '#cekirdek/surum.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import {
  isaretSemasi, ucBoyutSemasi, type ToplantiIsaretleriCevabi, type ToplantiIsareti, type UcBoyutluRaptiye,
} from '#paylasilan/sozlesme/toplantilar.ts';
import { kisininSecebildigiCizimler } from '../belge-merkezi/disari.ts';
import { kisiAdlari } from '../kisiler/disari.ts';
import {
  CIZIM_KAYNAK_YOK, CIZIM_YOK, ISARET_3B_DEGIL, ISARET_KAPALI, ISARET_PDF_DEGIL, ISARET_TURU_DEGISMEZ, ISARET_YAZANIN, ISARET_YOK, isaretDegistirirMi,
  isaretYazilirMi,
} from './kurallar.ts';
import { gorunurToplanti, kilitli } from './servis.ts';
import * as s from './sorgular.ts';

// 4129-3 (TOP-23): toplantı çizimi üzerine işaret ve not. Görmek çizimi görmekle aynıdır (toplantıyı görmek + Çizim Merkezi okuma
// işlemi); işlem belge-merkezi/disari sorusuyla anlaşılır. İşaret gövdesi sözleşme şemasından geçmiştir; kayıttan okunan da aynı
// şemadan geçer (bozuk satır listeyi düşürmez, atlanır).
const yazarMi = (k: Kullanici): boolean => k.islemler.includes('toplantilar.yaz');
const cizimOkurMu = async (db: Db, k: Kullanici): Promise<boolean> => (await kisininSecebildigiCizimler(db, k, null)) !== null;

async function cizimBul(db: Db, toplantiId: number, cizimId: number): Promise<s.CizimSatiri> {
  const c = (await s.cizimler(db, toplantiId)).find((x) => x.id === cizimId);
  if (c === undefined) throw bulunamadi(CIZIM_YOK);
  return c;
}

export async function toplantiIsaretleri(db: Db, k: Kullanici, id: number, cizimId: number): Promise<ToplantiIsaretleriCevabi> {
  const t = await gorunurToplanti(db, k, id);
  if (!(await cizimOkurMu(db, k))) return { durum: 'yetkisiz', isaretler: [], raptiyeler3B: [], izinler: { yaz: false } };
  await cizimBul(db, id, cizimId);
  const satirlar = await s.isaretler(db, id, cizimId);
  const ucler = await s.raptiyeler3B(db, id, cizimId);
  const adlar = await kisiAdlari(db, [...satirlar, ...ucler].map((i) => i.yazanKisiId));
  const degistirir = (yazan: number): boolean => yazarMi(k) && isaretDegistirirMi(t.durum, yazan, k.id);
  return {
    durum: 'tamam',
    isaretler: satirlar.flatMap((i) => {
      const okunan = isaretSemasi.safeParse(i.isaret);
      if (!okunan.success || i.sayfa === null) return [];
      return [{
        id: i.id, cizimId: i.cizimId, sayfa: i.sayfa, isaret: okunan.data, not: i.notMetni, yazan: { id: i.yazanKisiId, ad: adlar.get(i.yazanKisiId) ?? '' },
        yazildi: i.yazildi, surum: i.surum, degistirebilir: degistirir(i.yazanKisiId),
      }];
    }),
    raptiyeler3B: ucler.flatMap((i) => {
      const okunan = ucBoyutSemasi.safeParse(i.ucBoyut);
      if (!okunan.success) return [];
      return [{
        id: i.id, cizimId: i.cizimId, ucBoyut: okunan.data, not: i.notMetni, yazan: { id: i.yazanKisiId, ad: adlar.get(i.yazanKisiId) ?? '' },
        yazildi: i.yazildi, surum: i.surum, degistirebilir: degistirir(i.yazanKisiId),
      }];
    }),
    // PDF'e işaret, 3B modele raptiye konur; ikisi de aynı izinle (4129-4).
    izinler: { yaz: yazarMi(k) && isaretYazilirMi(t.durum) },
  };
}

// PDF'e (sayfa ve işaret) yalnız teknik resimde, 3B raptiye (ucBoyut) yalnız 3B modelde yazılır. `uc` gövdenin türüdür; silmede
// kaydın kendi türü verilir; kayıt yoksa (null) tür denetlenmez, çağıran 404 verir.
async function yazilabilir(db: Db, k: Kullanici, id: number, cizimId: number, uc: boolean | null): Promise<{ durum: Parameters<typeof isaretYazilirMi>[0] }> {
  const t = await kilitli(db, k, id);
  if (!(await cizimOkurMu(db, k))) throw yetkiYok(CIZIM_KAYNAK_YOK);
  const c = await cizimBul(db, id, cizimId);
  if (!isaretYazilirMi(t.durum)) throw cakisma(ISARET_KAPALI);
  if (uc === false && c.dosyaTuru !== 'pdf') throw dogrulama(ISARET_PDF_DEGIL, 'isaret');
  if (uc === true && c.dosyaTuru === 'pdf') throw dogrulama(ISARET_3B_DEGIL, 'ucBoyut');
  return t;
}

type IsaretGovdesi = { sayfa: number; isaret: ToplantiIsareti; not: string | null } | { ucBoyut: UcBoyutluRaptiye; not: string | null };

export async function isaretKoy(db: Db, k: Kullanici, id: number, cizimId: number, g: IsaretGovdesi): Promise<ToplantiIsaretleriCevabi> {
  if ('ucBoyut' in g) {
    await yazilabilir(db, k, id, cizimId, true);
    await s.raptiye3BEkle(db, id, cizimId, { ucBoyut: g.ucBoyut, not: g.not }, k.id);
  } else {
    await yazilabilir(db, k, id, cizimId, false);
    await s.isaretEkle(db, id, cizimId, { sayfa: g.sayfa, tur: g.isaret.tur, isaret: g.isaret, not: g.not }, k.id);
  }
  return toplantiIsaretleri(db, k, id, cizimId);
}

// Kayıt bulunur, türü (PDF ya da 3B) gövdeyle aynı olmalı; değiştirmek ve silmek yalnız yazanın kendisine açıktır.
async function degisirIsaret(db: Db, k: Kullanici, id: number, cizimId: number, isaretId: number, uc: boolean | null): Promise<void> {
  const i = await s.isaret(db, id, cizimId, isaretId);
  const kayitUc = i !== null && i.ucBoyut !== null;
  // Çizim türü denetimi kaydın kendi türüyle yapılır; gövde başka türdeyse ayrıca türü değişmez denir.
  const t = await yazilabilir(db, k, id, cizimId, i === null ? null : kayitUc);
  if (i === null) throw bulunamadi(ISARET_YOK);
  if (uc !== null && uc !== kayitUc) throw dogrulama(ISARET_TURU_DEGISMEZ, uc ? 'ucBoyut' : 'isaret');
  if (!isaretDegistirirMi(t.durum, i.yazanKisiId, k.id)) throw yetkiYok(ISARET_YAZANIN);
}

type DegistirGovdesi = { isaret: ToplantiIsareti; not: string | null; surum: number } | { ucBoyut: UcBoyutluRaptiye; not: string | null; surum: number };

export async function isaretiDegistir(
  db: Db, k: Kullanici, id: number, cizimId: number, isaretId: number, g: DegistirGovdesi,
): Promise<ToplantiIsaretleriCevabi> {
  await degisirIsaret(db, k, id, cizimId, isaretId, 'ucBoyut' in g);
  await surumluGuncelle({
    guncelle: () => ('ucBoyut' in g
      ? s.raptiye3BDegistir(db, isaretId, { ucBoyut: g.ucBoyut, not: g.not }, g.surum)
      : s.isaretDegistir(db, isaretId, { tur: g.isaret.tur, isaret: g.isaret, not: g.not }, g.surum)),
    varMi: async () => (await s.isaret(db, id, cizimId, isaretId)) !== null, bulunamadiIletisi: ISARET_YOK,
  });
  return toplantiIsaretleri(db, k, id, cizimId);
}

export async function isaretiSil(db: Db, k: Kullanici, id: number, cizimId: number, isaretId: number, g: { surum: number }): Promise<ToplantiIsaretleriCevabi> {
  await degisirIsaret(db, k, id, cizimId, isaretId, null);
  await surumluGuncelle({
    guncelle: () => s.isaretSil(db, isaretId, g.surum),
    varMi: async () => (await s.isaret(db, id, cizimId, isaretId)) !== null, bulunamadiIletisi: ISARET_YOK,
  });
  return toplantiIsaretleri(db, k, id, cizimId);
}
