import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama, yetkiYok } from '#cekirdek/hata.ts';
import { surumluGuncelle } from '#cekirdek/surum.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { isaretSemasi, type ToplantiIsaretleriCevabi, type ToplantiIsareti } from '#paylasilan/sozlesme/toplantilar.ts';
import { kisininSecebildigiCizimler } from '../belge-merkezi/disari.ts';
import { kisiAdlari } from '../kisiler/disari.ts';
import {
  CIZIM_KAYNAK_YOK, CIZIM_YOK, ISARET_KAPALI, ISARET_PDF_DEGIL, ISARET_YAZANIN, ISARET_YOK, isaretDegistirirMi, isaretYazilirMi,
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
  if (!(await cizimOkurMu(db, k))) return { durum: 'yetkisiz', isaretler: [], izinler: { yaz: false } };
  const c = await cizimBul(db, id, cizimId);
  const satirlar = await s.isaretler(db, id, cizimId);
  const adlar = await kisiAdlari(db, satirlar.map((i) => i.yazanKisiId));
  return {
    durum: 'tamam',
    isaretler: satirlar.flatMap((i) => {
      const okunan = isaretSemasi.safeParse(i.isaret);
      if (!okunan.success || i.sayfa === null) return [];
      return [{
        id: i.id, cizimId: i.cizimId, sayfa: i.sayfa, isaret: okunan.data, not: i.notMetni, yazan: { id: i.yazanKisiId, ad: adlar.get(i.yazanKisiId) ?? '' },
        yazildi: i.yazildi, surum: i.surum, degistirebilir: yazarMi(k) && isaretDegistirirMi(t.durum, i.yazanKisiId, k.id),
      }];
    }),
    izinler: { yaz: yazarMi(k) && isaretYazilirMi(t.durum) && c.dosyaTuru === 'pdf' },
  };
}

async function yazilabilir(db: Db, k: Kullanici, id: number, cizimId: number): Promise<{ durum: Parameters<typeof isaretYazilirMi>[0] }> {
  const t = await kilitli(db, k, id);
  if (!(await cizimOkurMu(db, k))) throw yetkiYok(CIZIM_KAYNAK_YOK);
  const c = await cizimBul(db, id, cizimId);
  if (!isaretYazilirMi(t.durum)) throw cakisma(ISARET_KAPALI);
  if (c.dosyaTuru !== 'pdf') throw dogrulama(ISARET_PDF_DEGIL, 'isaret');
  return t;
}

export async function isaretKoy(
  db: Db, k: Kullanici, id: number, cizimId: number, g: { sayfa: number; isaret: ToplantiIsareti; not: string | null },
): Promise<ToplantiIsaretleriCevabi> {
  await yazilabilir(db, k, id, cizimId);
  await s.isaretEkle(db, id, cizimId, { sayfa: g.sayfa, tur: g.isaret.tur, isaret: g.isaret, not: g.not }, k.id);
  return toplantiIsaretleri(db, k, id, cizimId);
}

async function degisirIsaret(db: Db, k: Kullanici, id: number, cizimId: number, isaretId: number): Promise<void> {
  const t = await yazilabilir(db, k, id, cizimId);
  const i = await s.isaret(db, id, cizimId, isaretId);
  if (i === null) throw bulunamadi(ISARET_YOK);
  if (!isaretDegistirirMi(t.durum, i.yazanKisiId, k.id)) throw yetkiYok(ISARET_YAZANIN);
}

export async function isaretiDegistir(
  db: Db, k: Kullanici, id: number, cizimId: number, isaretId: number, g: { isaret: ToplantiIsareti; not: string | null; surum: number },
): Promise<ToplantiIsaretleriCevabi> {
  await degisirIsaret(db, k, id, cizimId, isaretId);
  await surumluGuncelle({
    guncelle: () => s.isaretDegistir(db, isaretId, { tur: g.isaret.tur, isaret: g.isaret, not: g.not }, g.surum),
    varMi: async () => (await s.isaret(db, id, cizimId, isaretId)) !== null, bulunamadiIletisi: ISARET_YOK,
  });
  return toplantiIsaretleri(db, k, id, cizimId);
}

export async function isaretiSil(db: Db, k: Kullanici, id: number, cizimId: number, isaretId: number, g: { surum: number }): Promise<ToplantiIsaretleriCevabi> {
  await degisirIsaret(db, k, id, cizimId, isaretId);
  await surumluGuncelle({
    guncelle: () => s.isaretSil(db, isaretId, g.surum),
    varMi: async () => (await s.isaret(db, id, cizimId, isaretId)) !== null, bulunamadiIletisi: ISARET_YOK,
  });
  return toplantiIsaretleri(db, k, id, cizimId);
}
