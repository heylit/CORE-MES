import { randomBytes } from 'node:crypto';
import type { Db, Veritabani } from '#cekirdek/db.ts';
import type { Gunluk } from '#cekirdek/gunluk.ts';
import { cakisma, dogrulama } from '#cekirdek/hata.ts';
import { isBekliyor, type IsBekliyor } from '#cekirdek/zamanlayici.ts';
import {
  BELGE_EK_EN_COK, BELGE_EK_TOPLAM_EN_COK, BELGE_GONDERIM_METIN_EN_UZUN, BELGE_KONU_EN_UZUN, type BelgeEkKaynagi, type BelgeTuru,
} from '#paylasilan/sozlesme/belge-eposta-sabitleri.ts';
import type { BelgeEpostasiDurumu, BelgeGonderimSatiri } from '#paylasilan/sozlesme/bildirim-belge-epostasi.ts';
import { kisiAdlari } from '../../kisiler/disari.ts';
import { kisiIsEpostalari, postaAyari } from '../eposta.ts';
import { type HatAc, iletiKur, izinliAdresMi, kisiHesabiAyari, postaGonder } from '../posta.ts';
import {
  BELGE_DENEME_EN_COK, basligaGirerMi, belgeDenemeAraligiDk, ccKurali, ekToplamiAsarMi, ekTuruBul,
} from './kurallar.ts';
import { PAROLA_NEDENI, belgeEpostasiDurumu, hesapParolasi } from './servis.ts';
import * as s from './sorgular.ts';

// Belge e-postası gönderimi (4425 E3). Satın alma modülü belgeyi, firmayı ve Kime'yi kendi kaydından sunucuda çözer, PDF'i üretir ve
// bu komutu kendi transaction'ında çağırır; gönderen her zaman oturum kişisidir (gövdede kişi yok, vekâlet hesap taşımaz). İleti kuyruğa
// yazılır, iş transaction dışında kişinin hesabıyla gönderir. Kime tek adres (pencerede yazılan ya da firma kartındaki; 4452), CC
// yalnız şirket alan adları ve Kime (ADR 0015 ek).
export interface BelgeGonderimIstegi {
  kisiId: number;
  belgeTuru: BelgeTuru;
  belgeKaydi: string;
  belgeNo: string;
  belgeSurumu: number | null;
  pdfOzeti: string | null;
  firmaId: number;
  firmaAdi: string;
  // Pencerede yazılan ya da firma kartındaki tek adres; çağıran modül çözer.
  kime: string;
  cc: readonly string[];
  konu: string;
  metin: string;
  ekler: readonly { ad: string; icerik: Buffer; kaynak: BelgeEkKaynagi }[];
}

const ADRES = /^[a-z0-9._%+-]{1,64}@[a-z0-9.-]{1,253}\.[a-z]{2,63}$/;
const adresMi = (a: string): boolean => basligaGirerMi(a) && ADRES.test(a);

function konuDenetle(konu0: string, metin: string): string {
  const konu = konu0.trim();
  if (konu === '' || konu.length > BELGE_KONU_EN_UZUN || !basligaGirerMi(konu)) throw dogrulama('Konu bir satır olmalı (en çok 200 karakter).', 'konu');
  if (metin.length > BELGE_GONDERIM_METIN_EN_UZUN) throw dogrulama('Metin çok uzun.', 'metin');
  return konu;
}

function ekleriDenetle(girilen: BelgeGonderimIstegi['ekler']): { ad: string; mime: string; icerik: Buffer; kaynak: BelgeEkKaynagi }[] {
  if (girilen.length > BELGE_EK_EN_COK) throw dogrulama(`En çok ${String(BELGE_EK_EN_COK)} ek gönderilir.`, 'ekler');
  const ekler: { ad: string; mime: string; icerik: Buffer; kaynak: BelgeEkKaynagi }[] = [];
  for (const e of girilen) {
    const ad = e.ad.trim();
    if (ad === '' || ad.length > 200 || !basligaGirerMi(ad)) throw dogrulama('Ek adı bir satır olmalı (en çok 200 karakter).', 'ekler');
    const mime = e.icerik.length === 0 ? null : ekTuruBul(ad, e.icerik);
    if (mime === null) throw dogrulama(`"${ad}" gönderilemez: yalnız PDF, PNG, JPEG, Office ve zip dosyası (tür içerikten denetlenir).`, 'ekler');
    ekler.push({ ad, mime, icerik: e.icerik, kaynak: e.kaynak });
  }
  if (ekToplamiAsarMi(ekler.map((e) => e.icerik.length), BELGE_EK_TOPLAM_EN_COK)) throw dogrulama('Eklerin toplamı 20 MB\'ı geçemez.', 'ekler');
  return ekler;
}

export async function belgeEpostasiKuyrugaAl(db: Db, g: BelgeGonderimIstegi): Promise<{ id: number }> {
  const durum = await belgeEpostasiDurumu(db);
  if (!durum.acik) throw cakisma(durum.neden ?? 'Belge e-postası kapalı.');
  if ((await s.hesap(db, g.kisiId)) === null) throw cakisma('Önce Profilim > E-posta hesabı\'nda parolanızı girin.');
  const ayar = await postaAyari(db);
  if (ayar === null) throw cakisma('Posta sunucusu adresi sunucuda tanımlı değil; bilgi işlem tanımlar.');
  const kime = g.kime.trim().toLowerCase();
  if (!adresMi(kime)) throw dogrulama('Kime adresi geçersiz.', 'kime');
  const konu = konuDenetle(g.konu, g.metin);
  const cc = [...new Set(g.cc.map((a) => a.trim().toLowerCase()))].filter((a) => a !== kime);
  if (!cc.every(adresMi)) throw dogrulama('CC adreslerinden biri geçersiz.', 'cc');
  const ccRed = ccKurali(cc, kime, ayar.alanAdlari);
  if (ccRed !== null) throw dogrulama(ccRed, 'cc');
  const ekler = ekleriDenetle(g.ekler);
  const id = await s.gonderimYaz(db, {
    kisiId: g.kisiId, belgeTuru: g.belgeTuru, belgeKaydi: g.belgeKaydi, belgeNo: g.belgeNo.trim(), belgeSurumu: g.belgeSurumu, pdfOzeti: g.pdfOzeti,
    firmaId: g.firmaId, firmaAdi: g.firmaAdi.trim(), kime, cc,
    ekler: ekler.map((e) => ({ ad: e.ad, mime: e.mime, boyut: e.icerik.length, kaynak: e.kaynak })),
  }, konu, g.metin, ekler);
  return { id };
}

const html = (metin: string): string =>
  `<div>${metin.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/\r?\n/g, '<br>')}</div>`;

export type BelgeTaslagiIstegi = Pick<BelgeGonderimIstegi, 'kisiId' | 'firmaAdi' | 'kime' | 'cc' | 'konu' | 'metin' | 'ekler'>;

// Sistemden gönderilemezken (özellik kapalı, hesap yok) kişinin kendi programında açacağı ekli taslak (.eml). Kuyruğa girmez, deftere
// yazılmaz, posta sunucusuna bağlanmaz; kişi kendi programından gönderir. Ekler gönderimdeki kuralla denetlenir. CC alan adı kuralı
// sistemin gönderdiği iletiye aittir; taslakta kişi kendi programında değiştirebileceği için yalnız biçim denetlenir.
export async function belgeTaslagiKur(db: Db, g: BelgeTaslagiIstegi, simdi: Date): Promise<string> {
  const kime = g.kime.trim().toLowerCase();
  if (!adresMi(kime)) throw dogrulama('Kime adresi geçersiz.', 'kime');
  const konu = konuDenetle(g.konu, g.metin);
  const cc = [...new Set(g.cc.map((a) => a.trim().toLowerCase()))].filter((a) => a !== kime);
  if (!cc.every(adresMi)) throw dogrulama('CC adreslerinden biri geçersiz.', 'cc');
  const ekler = ekleriDenetle(g.ekler);
  const gonderen = (await kisiIsEpostalari(db, [g.kisiId])).get(g.kisiId) ?? '';
  const ad = (await kisiAdlari(db, [g.kisiId])).get(g.kisiId) ?? '';
  return iletiKur(gonderen, {
    alici: kime, aliciAdi: g.firmaAdi, gonderenAdi: ad, konu, metin: g.metin, html: html(g.metin), simgePng: null,
    cc, ekler: ekler.map((e) => ({ ad: e.ad, mime: e.mime, icerik: e.icerik })), otomatik: false, taslak: true,
  }, simdi, randomBytes(9).toString('hex'));
}

export interface BelgeTuruSonucu { gonderilen: number; hata: number; ertelenen: number }
const SIRA_SINIRI = 10;
// Gönderim yarıda kalırsa (süreç düştü) satır bu süre sonra yeniden denenir; posta zaman aşımından (15 sn) çok uzun.
const KIRA_DK = 5;

type Hazirlik =
  | { tur: 'gonder'; kisiId: number; deneme: number; ayar: Exclude<ReturnType<typeof kisiHesabiAyari>, { hata: string }>; kime: string; cc: string[]; ileti: string }
  | { tur: 'son'; kisiId: number | null; deneme: number; neden: string }
  | { tur: 'yok' };

// Dakikada bir: kiralanan her gönderim transaction dışında kişinin hesabıyla gider. Kalıcı hata (5xx, kimlik reddi, hesap yok) hemen
// son hatadır; geçici hata 3 denemeye dek ertelenir (BEP-08). Sonuç kişinin hesabına da yazılır (Hesaplar'daki son hata).
export async function belgeEpostaTuru(vt: Veritabani, gunluk: Gunluk, ac?: HatAc): Promise<BelgeTuruSonucu | IsBekliyor> {
  const ayar = await vt.tx((db) => postaAyari(db));
  if (ayar === null) return isBekliyor('Belge e-postası kapalı (seçili kipin posta sunucusu tanımlı değil)');
  const durum = await vt.tx((db) => belgeEpostasiDurumu(db));
  if (!durum.acik) return isBekliyor(durum.neden ?? 'Belge e-postası kapalı');
  const sonuc: BelgeTuruSonucu = { gonderilen: 0, hata: 0, ertelenen: 0 };
  const idler = await vt.tx((db) => s.gonderimKirala(db, SIRA_SINIRI, KIRA_DK));
  for (const id of idler) {
    const h: Hazirlik = await vt.tx(async (db) => {
      const g = await s.gonderimIcerigi(db, id);
      if (g === null || g.durum !== 'bekliyor') return { tur: 'yok' };
      const son = (neden: string): Hazirlik => ({ tur: 'son', kisiId: g.kisiId, deneme: g.deneme, neden });
      if (g.konu === null || g.metin === null) return son('Gönderim içeriği bulunamadı.');
      const p = await hesapParolasi(db, g.kisiId);
      if (p.durum !== 'tamam') return son(PAROLA_NEDENI[p.durum]);
      const adres = (await kisiIsEpostalari(db, [g.kisiId])).get(g.kisiId);
      if (adres === undefined) return son('İK kaydında iş e-postası yok.');
      const k = kisiHesabiAyari(ayar, adres, p.parola);
      if ('hata' in k) return son(k.hata);
      const ad = (await kisiAdlari(db, [g.kisiId])).get(g.kisiId) ?? k.gonderen;
      const ileti = iletiKur(k.gonderen, {
        alici: g.kime, aliciAdi: g.firmaAdi, gonderenAdi: ad, konu: g.konu, metin: g.metin, html: html(g.metin), simgePng: null,
        cc: g.cc, ekler: await s.gonderimEkleri(db, id), otomatik: false,
      }, new Date(), randomBytes(9).toString('hex'));
      return { tur: 'gonder', kisiId: g.kisiId, deneme: g.deneme, ayar: k, kime: g.kime, cc: g.cc, ileti };
    });
    if (h.tur === 'yok') continue;
    if (h.tur === 'son') {
      await vt.tx(async (db) => {
        await s.gonderimSonuclandir(db, id, 'gonderilemedi', h.deneme, h.neden);
        if (h.kisiId !== null) await s.denemeSonucuYaz(db, h.kisiId, 'gonderilemedi', h.neden);
      });
      sonuc.hata += 1;
      continue;
    }
    const kime = h.kime;
    const r = await postaGonder(h.ayar, h.ileti, [kime, ...h.cc], ac, false, (a) => a === kime || izinliAdresMi(a, h.ayar.alanAdlari));
    const deneme = h.deneme + 1;
    await vt.tx(async (db) => {
      if (r.tamam) {
        await s.gonderimSonuclandir(db, id, 'gonderildi', deneme, null);
        await s.denemeSonucuYaz(db, h.kisiId, 'gonderildi', null);
      } else if (r.kalici || deneme >= BELGE_DENEME_EN_COK) {
        await s.gonderimSonuclandir(db, id, 'gonderilemedi', deneme, r.neden);
        await s.denemeSonucuYaz(db, h.kisiId, 'gonderilemedi', r.neden);
      } else {
        await s.gonderimErtele(db, id, deneme, r.neden, belgeDenemeAraligiDk(deneme));
      }
    });
    if (r.tamam) sonuc.gonderilen += 1; else if (r.kalici || deneme >= BELGE_DENEME_EN_COK) sonuc.hata += 1; else sonuc.ertelenen += 1;
  }
  if (sonuc.hata > 0) gunluk.uyar(`Belge e-postası: ${String(sonuc.hata)} gönderim gönderilemedi (neden gönderim defterinde)`);
  return sonuc;
}

// Geçmiş (E6): bir belgenin bütün gönderimleri, yeniden eskiye; metin ve ek içeriği yoktur. Çağıran belgeyi okuma yetkisini denetler.
export async function belgeGonderimGecmisi(db: Db, belgeTuru: BelgeTuru, belgeKaydi: string): Promise<BelgeGonderimSatiri[]> {
  const r = await s.belgeGonderimleri(db, belgeTuru, belgeKaydi);
  const adlar = await kisiAdlari(db, [...new Set(r.map((x) => x.kisiId))]);
  return r.map((x) => ({
    id: x.id, kisi: adlar.get(x.kisiId) ?? `#${String(x.kisiId)}`, firma: x.firmaAdi, kime: x.kime, cc: x.cc, belgeNo: x.belgeNo,
    ekler: x.ekler.map((e) => ({ ad: e.ad, boyut: e.boyut })), durum: x.durum as BelgeGonderimSatiri['durum'], neden: x.neden,
    zaman: x.olusturuldu, sonuclandi: x.sonuclandi,
  }));
}

// Gönderim penceresi (E6) açılırken: özellik açık mı, kişinin hesabı kayıtlı mı, CC'de kabul edilen şirket alan adları.
export async function belgeEpostasiHazirligi(db: Db, kisiId: number): Promise<{ ozellik: BelgeEpostasiDurumu; hesapVar: boolean; alanAdlari: string[] }> {
  return {
    ozellik: await belgeEpostasiDurumu(db),
    hesapVar: (await s.hesap(db, kisiId)) !== null,
    alanAdlari: (await postaAyari(db))?.alanAdlari ?? [],
  };
}
