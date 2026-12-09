import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama, yetkiYok } from '#cekirdek/hata.ts';
import { islemVarMi, type Kullanici } from '#cekirdek/yetki.ts';
import {
  DERS_ONAY_ISLEMLERI, DERS_TERMINAL_ISLEMI, DERS_YAZMA_ISLEMLERI, PARCA_GECMISI_EN_COK, type Ders, type DersOnaylaGovdesi, type DersSeridiCevabi, type DersYazGovdesi,
  type ParcaOgrenilenleriCevabi,
} from '#paylasilan/sozlesme/uretim-ogrenilenleri.ts';
import { kisiAdlari, kisininRolleri } from '../../kisiler/disari.ts';
import { malzemeOzeti } from '../../malzemeler/disari.ts';
import { acilisParcaRevizyonu } from '../parca-revizyonu.ts';
import { DERS_ILETILERI, dersKaldirabilirMi, dersOku, gecmisOku } from './kurallar.ts';
import * as s from './sorgular.ts';

async function yoneticiMi(db: Db, k: Kullanici): Promise<boolean> {
  return (await kisininRolleri(db, k.id)).some((r) => r.yonetici);
}

// 4320: parçanın son bitmiş emirleri (geçmiş) ve öğrenilen notları (kaldırılmamış). Okuma yetkisi uçta (emri okuyabilen herkes).
export async function parcaOgrenilenleri(db: Db, kullanici: Kullanici, malzemeNo: number): Promise<ParcaOgrenilenleriCevabi> {
  const satirlar = await s.parcaDersleri(db, malzemeNo);
  const adlar = await kisiAdlari(db, satirlar.map((d) => d.yazanId));
  const yonetici = satirlar.some((d) => d.yazanId !== kullanici.id) && await yoneticiMi(db, kullanici);
  const dersler: Ders[] = satirlar.map((d) => dersOku(d, adlar, dersKaldirabilirMi(d.yazanId, kullanici.id, yonetici)));
  const gecmis = (await s.parcaGecmisi(db, malzemeNo, PARCA_GECMISI_EN_COK)).map(gecmisOku);
  return { malzemeNo, gecmis, dersler, yazabilir: DERS_YAZMA_ISLEMLERI.some((i) => islemVarMi(kullanici, i)) };
}

// Not yazma (D2). Emirle yazılan not o emrin sabitlenmiş parça revizyonunu, emirsiz not kartın yayındaki çizim revizyonunu taşır (Risk d1).
export async function dersYaz(db: Db, kullanici: Kullanici, g: DersYazGovdesi): Promise<ParcaOgrenilenleriCevabi> {
  if ((await malzemeOzeti(db, g.malzemeNo)) === null) throw bulunamadi(DERS_ILETILERI.malzemeYok);
  let revizyon: { id: number; kod: string | null } | null = null;
  if (g.emirId !== null) {
    const e = await s.dersEmri(db, g.emirId);
    if (e === null) throw bulunamadi(DERS_ILETILERI.emirYok);
    if (e.malzemeNo !== g.malzemeNo) throw dogrulama(DERS_ILETILERI.baskaParca);
    // Emirli notun OP'si o emrin adımlarından biridir; yoksa not yanlış adımda görünür (Risk D2 n1).
    if (g.opNo !== null && !e.oplar.includes(g.opNo)) throw dogrulama(DERS_ILETILERI.opYok, 'opNo');
    revizyon = e.revizyonId === null ? null : { id: e.revizyonId, kod: e.revizyonKodu };
  } else {
    const y = (await acilisParcaRevizyonu(db, g.malzemeNo, null, null)).yazi;
    revizyon = y === null ? null : { id: y.revizyonId, kod: y.kod };
  }
  await s.dersEkle(db, {
    malzemeNo: g.malzemeNo, emirId: g.emirId, opNo: g.opNo, kategori: g.kategori, metin: g.metin.trim(), etki: g.etki,
    revizyonId: revizyon?.id ?? null, revizyonKodu: revizyon?.kod ?? null, yazanId: kullanici.id,
  });
  return parcaOgrenilenleri(db, kullanici, g.malzemeNo);
}

// Kaldırma yumuşaktır: satır ve metin kalır, kaldıran ve zaman yazılır (Risk d3). Yazan ya da yönetici kaldırır.
export async function dersKaldirKomutu(db: Db, kullanici: Kullanici, id: number): Promise<ParcaOgrenilenleriCevabi> {
  const d = await s.dersBul(db, id, true);
  if (d === null) throw bulunamadi(DERS_ILETILERI.dersYok);
  if (!dersKaldirabilirMi(d.yazanId, kullanici.id, d.yazanId !== kullanici.id && await yoneticiMi(db, kullanici))) throw yetkiYok(DERS_ILETILERI.kaldiramaz);
  if (d.kaldirildi || !(await s.dersKaldir(db, id, kullanici.id))) throw cakisma(DERS_ILETILERI.zatenKaldirildi);
  return parcaOgrenilenleri(db, kullanici, d.malzemeNo);
}

// Emir şeridi (D3): emrin parçasının uygulanmalı notları ve bu emirdeki onayları. Malzemesiz emirde şerit boştur.
// Terminalde (D4) yalnız o iş emrinin OP'sine yazılan ve OP'siz notlar gelir; onay terminalde üretenin işidir.
interface SeritKapsami { opNo: number | null; onaylayabilir: boolean }
const kapsamda = (d: { opNo: number | null }, k: SeritKapsami): boolean => k.opNo === null || d.opNo === null || d.opNo === k.opNo;

async function seritOku(db: Db, emirId: number, k: SeritKapsami): Promise<DersSeridiCevabi> {
  const e = await s.dersEmri(db, emirId);
  if (e === null) throw bulunamadi(DERS_ILETILERI.emirYok);
  if (e.malzemeNo === null) return { malzemeNo: null, bilgiSayisi: 0, uygulanmali: [], onaylayabilir: k.onaylayabilir };
  const satirlar = (await s.parcaDersleri(db, e.malzemeNo)).filter((d) => kapsamda(d, k));
  const onaylar = new Map((await s.emirDersOnaylari(db, emirId)).map((o) => [o.dersId, o]));
  const uygulanmali = satirlar.filter((d) => d.etki === 'uygulanmali');
  const adlar = await kisiAdlari(db, [...uygulanmali.map((d) => d.yazanId), ...[...onaylar.values()].map((o) => o.kisiId)]);
  return {
    malzemeNo: e.malzemeNo,
    bilgiSayisi: satirlar.length - uygulanmali.length,
    uygulanmali: uygulanmali.map((d) => {
      const o = onaylar.get(d.id);
      return { ...dersOku(d, adlar, false), onay: o === undefined ? null : { kisi: adlar.get(o.kisiId) ?? '—', zaman: o.zaman } };
    }),
    onaylayabilir: k.onaylayabilir,
  };
}

// "Okudum" onayı: notun bu emirde geçildiği iz. Kapsam dışı (başka parçanın, başka OP'nin), kaldırılmış ya da bilgi etkili not 400;
// zaten onaylı not sessizce kalır.
async function onayYaz(db: Db, kullanici: Kullanici, emirId: number, k: SeritKapsami, g: DersOnaylaGovdesi): Promise<DersSeridiCevabi> {
  const e = await s.dersEmri(db, emirId);
  if (e === null) throw bulunamadi(DERS_ILETILERI.emirYok);
  if (e.malzemeNo === null) throw dogrulama(DERS_ILETILERI.onaylanamaz);
  const gecerli = new Set((await s.parcaDersleri(db, e.malzemeNo)).filter((d) => d.etki === 'uygulanmali' && kapsamda(d, k)).map((d) => d.id));
  if (g.dersIdler.some((id) => !gecerli.has(id))) throw dogrulama(DERS_ILETILERI.onaylanamaz);
  await s.dersOnayEkle(db, emirId, e.malzemeNo, [...new Set(g.dersIdler)], kullanici.id);
  return seritOku(db, emirId, k);
}

const emirKapsami = (kullanici: Kullanici): SeritKapsami => ({ opNo: null, onaylayabilir: DERS_ONAY_ISLEMLERI.some((i) => islemVarMi(kullanici, i)) });
async function terminalKapsami(db: Db, kullanici: Kullanici, emirId: number, isEmriId: number): Promise<SeritKapsami> {
  const ie = await s.isEmriOpu(db, emirId, isEmriId);
  if (ie === null) throw bulunamadi(DERS_ILETILERI.isEmriYok);
  return { opNo: ie.opNo, onaylayabilir: islemVarMi(kullanici, DERS_TERMINAL_ISLEMI) };
}

export const dersSeridi = (db: Db, kullanici: Kullanici, emirId: number): Promise<DersSeridiCevabi> => seritOku(db, emirId, emirKapsami(kullanici));
export const dersOnayla = (db: Db, kullanici: Kullanici, emirId: number, g: DersOnaylaGovdesi): Promise<DersSeridiCevabi> =>
  onayYaz(db, kullanici, emirId, emirKapsami(kullanici), g);
export async function terminalDersSeridi(db: Db, kullanici: Kullanici, emirId: number, isEmriId: number): Promise<DersSeridiCevabi> {
  return seritOku(db, emirId, await terminalKapsami(db, kullanici, emirId, isEmriId));
}
export async function terminalDersOnayla(db: Db, kullanici: Kullanici, emirId: number, isEmriId: number, g: DersOnaylaGovdesi): Promise<DersSeridiCevabi> {
  return onayYaz(db, kullanici, emirId, await terminalKapsami(db, kullanici, emirId, isEmriId), g);
}
