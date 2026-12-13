import type { Db } from '#cekirdek/db.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import {
  BELGE_TURLERI, type BelgeEpostasiDurumu, type BelgeSablonlariCevabi, type PostaHesabimCevabi, type PostaHesaplariCevabi,
} from '#paylasilan/sozlesme/bildirim-belge-epostasi.ts';
import { dosyaTutamagi } from '../../dosya/disari.ts';
import { kisiAdlari, kisilerinIslemleri } from '../../kisiler/disari.ts';
import { kisiIsEpostalari, postaAyari, sistemAyariOku } from '../eposta.ts';
import { hesapAnahtariOku } from './anahtar.ts';
import { VARSAYILAN_BELGE_SABLONLARI, ozellikDurumu, sablonEkKaydi } from './kurallar.ts';
import * as s from './sorgular.ts';

// Belge e-postası (4425): kişinin hesabı, hesap listesi ve belge şablonları. Gönderim satın alma modülünün ucundan bu modülün
// `disari.ts` komutuyla kuyruğa girer; posta sunucusuyla yalnız `posta.ts` konuşur (ADR 0015 md 2).
export const sablonEkleri = dosyaTutamagi('bildirim');

export async function belgeEpostasiDurumu(db: Db): Promise<BelgeEpostasiDurumu> {
  return ozellikDurumu({
    ayarAcik: await sistemAyariOku(db, 'bildirim.belge-epostasi'),
    anahtar: hesapAnahtariOku().durum,
    postaVar: (await postaAyari(db)) !== null,
  });
}

export async function postaHesabim(db: Db, kullanici: Kullanici): Promise<PostaHesabimCevabi> {
  const h = await s.hesap(db, kullanici.id);
  return {
    adres: (await kisiIsEpostalari(db, [kullanici.id])).get(kullanici.id) ?? null,
    kayitli: h !== null,
    kaydedildi: h?.kaydedildi ?? null,
    sonDeneme: h?.sonDeneme ?? null,
    sonSonuc: h?.sonSonuc ?? null,
    sonHata: h?.sonHata ?? null,
    ozellik: await belgeEpostasiDurumu(db),
  };
}

// Etkin ve girişli her kişi bir satırdır; hesabı olan pasif kişi listede görünmez (hesabı silinir).
export async function postaHesaplari(db: Db): Promise<PostaHesaplariCevabi> {
  const kisiler = [...(await kisilerinIslemleri(db)).keys()];
  const adlar = await kisiAdlari(db, kisiler);
  const adresler = await kisiIsEpostalari(db, kisiler);
  const hesaplar = await s.hesaplar(db);
  const son = await s.sonGonderimler(db);
  const hesap = new Map(hesaplar.map((h) => [h.kisiId, h]));
  const satirlar = kisiler.map((k) => ({
    kisiId: k, ad: adlar.get(k) ?? `#${String(k)}`, adres: adresler.get(k) ?? null, kayitli: hesap.has(k),
    sonGonderim: son.get(k) ?? null, sonHata: hesap.get(k)?.sonSonuc === 'gonderilemedi' ? hesap.get(k)?.sonHata ?? null : null,
  }));
  satirlar.sort((a, b) => Number(b.kayitli) - Number(a.kayitli) || a.ad.localeCompare(b.ad, 'tr'));
  return { hesaplar: satirlar, ozellik: await belgeEpostasiDurumu(db) };
}

export async function belgeSablonlari(db: Db): Promise<BelgeSablonlariCevabi> {
  const satirlar = new Map((await s.sablonlar(db)).map((r) => [r.tur, r]));
  const sablonlar: BelgeSablonlariCevabi['sablonlar'] = [];
  for (const tur of BELGE_TURLERI) {
    const r = satirlar.get(tur);
    const v = VARSAYILAN_BELGE_SABLONLARI[tur];
    const ekler = (await sablonEkleri.bagliDosyalar(db, sablonEkKaydi(tur))).map((d) => ({ ozet: d.ozet, ad: d.ad, boyut: d.boyut }));
    sablonlar.push({ tur, konu: r?.konu ?? v.konu, metin: r?.metin ?? v.metin, cc: r?.cc ?? [...v.cc], ekler, surum: r?.surum ?? null });
  }
  return { sablonlar, alanAdlari: (await postaAyari(db))?.alanAdlari ?? [] };
}
