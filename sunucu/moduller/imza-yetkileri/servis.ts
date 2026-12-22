import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, gecersiz } from '#cekirdek/hata.ts';
import { kisitKorumali } from '#cekirdek/kisit.ts';
import { surumluGuncelle } from '#cekirdek/surum.ts';
import { isHatalari, revizyonFarklari } from '#paylasilan/imza-yetkisi-denetim.ts';
import { IMZA_SABLONU } from '#paylasilan/imza-yetkisi-sablonu.ts';
import { IMZA_ROLLERI } from '#paylasilan/imza-yetkisi-sabitleri.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type {
  ImzaBelgesiGovdesi, ImzaIsEkleCevabi, ImzaIsiYazimi, ImzaRevizyonlariCevabi, ImzaRevizyonu, ImzaRevizyonuOzeti, ImzaTaslakCevabi, ImzaYayimGovdesi, ImzaYetkileriCevabi,
} from '#paylasilan/sozlesme/imza-yetkileri.ts';
import { duzenleyebilirMi, herkeseAcikMi, revizyonlariSec, sablonIsleri, sonYayin, yayimHatasi } from './kurallar.ts';
import {
  belgeyiYaz, bugunuOku, hucreleriOku, hucreleriYaz, isEkle, isGuncelle, isSil, isleriKopyala, isleriOku, kurallariOku, revizyonOzetleri, taslagiSil, taslagiYayimla,
  taslakAc, taslakSurumunuArtir, taslakVarMi,
} from './sorgular.ts';

async function revizyonuOku(db: Db, ozetler: readonly ImzaRevizyonuOzeti[], id: number | null): Promise<ImzaRevizyonu | null> {
  const ozet = ozetler.find((r) => r.id === id);
  if (ozet === undefined) return null;
  const kurallar = await kurallariOku(db, ozet.id);
  const isler = await isleriOku(db, ozet.id);
  const hucreler = await hucreleriOku(db, ozet.id);
  return {
    ...ozet,
    kurallar,
    // Hücreler onay kademesi sırasıyla gider; hesap ve çizim bu sıraya dayanır.
    isler: isler.map((i) => ({
      ...i,
      hucreler: hucreler.filter((h) => h.isId === i.id).map(({ isId: _isId, ...h }) => h).sort((a, b) => IMZA_ROLLERI.indexOf(a.rol) - IMZA_ROLLERI.indexOf(b.rol)),
    })),
  };
}

export async function imzaYetkileri(db: Db, kullanici: Kullanici): Promise<ImzaYetkileriCevabi> {
  const ozetler = await revizyonOzetleri(db);
  const secim = revizyonlariSec(ozetler, await bugunuOku(db));
  const yururlukte = await revizyonuOku(db, ozetler, secim.yururlukte);
  if (!duzenleyebilirMi(kullanici.islemler)) return { yururlukte };
  return {
    yururlukte,
    duzenleme: { taslak: await revizyonuOku(db, ozetler, secim.taslak), bekleyen: await revizyonuOku(db, ozetler, secim.bekleyen) },
  };
}

export async function imzaRevizyonlari(db: Db, kullanici: Kullanici): Promise<ImzaRevizyonlariCevabi> {
  const ozetler = await revizyonOzetleri(db);
  return { revizyonlar: duzenleyebilirMi(kullanici.islemler) ? ozetler : ozetler.filter(herkeseAcikMi) };
}

/* ---------------- düzenleme ---------------- */

const TASLAK_YOK = 'Taslak bulunamadı; bırakılmış ya da yayımlanmış olabilir. Sayfayı yenileyin.';
const IS_YOK = 'İş taslakta bulunamadı; çıkarılmış olabilir. Sayfayı yenileyin.';
const IS_KISITLARI = { imza_yetkisi_isi_ad_tekil: { ileti: 'Bu bölümde aynı adlı iş var.', alan: 'is.ad' } } as const;

export interface TaslakAnahtari { taslakId: number; surum: number }

const taslagiAl = (db: Db, t: TaslakAnahtari): Promise<ImzaTaslakCevabi> => surumluGuncelle({
  guncelle: () => taslakSurumunuArtir(db, t.taslakId, t.surum), varMi: () => taslakVarMi(db, t.taslakId), bulunamadiIletisi: TASLAK_YOK,
});

// Son yayın kopyalanır (karar no'su beklese de); hiç yayın yoksa taslak limitsiz şablonla başlar.
export async function taslakOlustur(db: Db, kisiId: number): Promise<ImzaTaslakCevabi> {
  const kaynak = sonYayin(await revizyonOzetleri(db));
  const taslak = await kisitKorumali(
    { imza_yetkisi_revizyonu_tek_taslak: 'Zaten bir taslak var; sayfayı yenileyip onu düzenleyin.', imza_yetkisi_revizyonu_no_tekil: 'Zaten bir taslak var; sayfayı yenileyip onu düzenleyin.' },
    () => taslakAc(db, kisiId, kaynak?.id ?? null),
  );
  if (taslak === null) throw new Error('imza yetkisi taslağı açılamadı');
  if (kaynak !== null) await isleriKopyala(db, kaynak.id, taslak.taslakId);
  else for (const is of sablonIsleri(IMZA_SABLONU)) await hucreleriYaz(db, await isEkle(db, taslak.taslakId, is, null), is.hucreler);
  return taslak;
}

const isiDenetle = (is: ImzaIsiYazimi): void => {
  const hatalar = isHatalari(is);
  if (hatalar.length > 0) throw gecersiz(hatalar.join(' '));
};

export async function taslagaIsEkle(db: Db, t: TaslakAnahtari, is: ImzaIsiYazimi, oncekiIsId: number | null): Promise<ImzaIsEkleCevabi> {
  isiDenetle(is);
  const taslak = await taslagiAl(db, t);
  const isId = await kisitKorumali(IS_KISITLARI, () => isEkle(db, t.taslakId, is, oncekiIsId));
  await hucreleriYaz(db, isId, is.hucreler);
  return { ...taslak, isId };
}

export async function taslakIsiniGuncelle(db: Db, t: TaslakAnahtari, id: number, is: ImzaIsiYazimi): Promise<ImzaTaslakCevabi> {
  isiDenetle(is);
  const taslak = await taslagiAl(db, t);
  if (!(await kisitKorumali(IS_KISITLARI, () => isGuncelle(db, t.taslakId, id, is)))) throw bulunamadi(IS_YOK);
  await hucreleriYaz(db, id, is.hucreler);
  return taslak;
}

export async function taslakIsiniSil(db: Db, t: TaslakAnahtari, id: number): Promise<ImzaTaslakCevabi> {
  const taslak = await taslagiAl(db, t);
  if (!(await isSil(db, t.taslakId, id))) throw bulunamadi(IS_YOK);
  return taslak;
}

export async function taslakBelgesiniYaz(db: Db, t: TaslakAnahtari, b: Pick<ImzaBelgesiGovdesi, 'belgeNo' | 'belgeAdi' | 'belgeSahibi' | 'kurallar'>): Promise<ImzaTaslakCevabi> {
  const taslak = await taslagiAl(db, t);
  await belgeyiYaz(db, t.taslakId, b);
  return taslak;
}

export async function taslagiBirak(db: Db, t: TaslakAnahtari): Promise<{ birakildi: true }> {
  await taslagiAl(db, t);
  await taslagiSil(db, t.taslakId);
  return { birakildi: true };
}

export async function taslagiYayinaAl(db: Db, kisiId: number, g: ImzaYayimGovdesi): Promise<ImzaTaslakCevabi> {
  const yayin = await taslagiAl(db, g);
  const ozetler = await revizyonOzetleri(db);
  const taslak = await revizyonuOku(db, ozetler, g.taslakId);
  if (taslak === null) throw bulunamadi(TASLAK_YOK);
  const onceki = await revizyonuOku(db, ozetler, sonYayin(ozetler)?.id ?? null);
  const hata = yayimHatasi(taslak, revizyonFarklari(onceki, taslak).length, g.kurulKararNo);
  if (hata !== null) throw cakisma(hata);
  await taslagiYayimla(db, g.taslakId, kisiId, g);
  return yayin;
}
