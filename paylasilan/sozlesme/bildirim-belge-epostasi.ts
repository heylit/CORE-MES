import { z } from 'zod';
import { gizli } from '../gizli.ts';
import { surumSemasi } from '../surum.ts';
import { zamanSemasi } from '../zaman.ts';
import { BELGE_GONDERIM_DURUMLARI, POSTA_HESAP_SONUCLARI, BELGE_CC_EN_COK, BELGE_KONU_EN_UZUN, BELGE_METIN_EN_UZUN, BELGE_PAROLA_EN_UZUN, BELGE_TURLERI } from './belge-eposta-sabitleri.ts';

export * from './belge-eposta-sabitleri.ts';

// Belge e-postası (4425): satın alma belgesi gönderen kişinin kendi posta hesabıyla gider. Kişinin kullanıcı adı İK'daki iş e-postasıdır;
// parolayı kişi bir kez girer, sunucuda şifreli durur ve hiçbir cevapta dönmez. Hesap listesi ve şablonlar `bildirim.eposta-yonet` ister;
// kişinin kendi hesabı oturum ister.

const adres = z.string().trim().toLowerCase().max(320).regex(/^[a-z0-9._%+-]{1,64}@[a-z0-9.-]{1,253}\.[a-z]{2,63}$/, 'Geçerli bir e-posta adresi yazın.');

// --- Kişinin hesabı ------------------------------------------------------------------------------------------------------

// Özellik açık mı: ayar açık, şifreleme anahtarı ve posta sunucusu ortamda tanımlı. Kapalıyken nedeni yazılır.
export const belgeEpostasiDurumuSemasi = z.object({ acik: z.boolean(), neden: z.string().nullable() });

export const postaHesabimCevabi = z.object({
  // İK'daki iş e-postası; yoksa hesap kaydedilemez.
  adres: z.string().nullable(),
  kayitli: z.boolean(),
  kaydedildi: zamanSemasi.nullable(),
  sonDeneme: zamanSemasi.nullable(),
  sonSonuc: z.enum(POSTA_HESAP_SONUCLARI).nullable(),
  sonHata: z.string().nullable(),
  ozellik: belgeEpostasiDurumuSemasi,
});
export const postaParolasiGovdesi = z.object({
  // Denetim kaydına değeriyle girmez (gizli); cevaplarda hiç yoktur.
  parola: gizli(z.string().min(1, 'Parolayı yazın.').max(BELGE_PAROLA_EN_UZUN)),
}).strict();
export const postaDenemeCevabi = z.object({ sonuc: z.enum(POSTA_HESAP_SONUCLARI), neden: z.string().nullable() });

// --- Hesaplar (yönetici) -------------------------------------------------------------------------------------------------

export const postaHesapSatiri = z.object({
  kisiId: z.number().int().positive(),
  ad: z.string(),
  adres: z.string().nullable(),
  kayitli: z.boolean(),
  sonGonderim: zamanSemasi.nullable(),
  sonHata: z.string().nullable(),
});
export const postaHesaplariCevabi = z.object({ hesaplar: z.array(postaHesapSatiri), ozellik: belgeEpostasiDurumuSemasi });
export const postaHesabiParametresi = z.object({ kisiId: z.coerce.number<number>().int().positive().max(2147483647) });

// --- Belge şablonları ----------------------------------------------------------------------------------------------------

export const belgeSablonuEki = z.object({ ozet: z.string(), ad: z.string(), boyut: z.number().int().nonnegative() });
export const belgeSablonuSemasi = z.object({
  tur: z.enum(BELGE_TURLERI),
  konu: z.string(),
  metin: z.string(),
  cc: z.array(z.string()),
  ekler: z.array(belgeSablonuEki),
  // Satır yoksa null (kod varsayılanı gösteriliyor).
  surum: surumSemasi.nullable(),
});
export const belgeSablonlariCevabi = z.object({ sablonlar: z.array(belgeSablonuSemasi), alanAdlari: z.array(z.string()) });
export const belgeSablonuParametresi = z.object({ tur: z.enum(BELGE_TURLERI) });
export const belgeSablonuDegistirGovdesi = z.object({
  konu: z.string().trim().min(1, 'Konuyu yazın.').max(BELGE_KONU_EN_UZUN),
  metin: z.string().trim().min(1, 'Metni yazın.').max(BELGE_METIN_EN_UZUN),
  cc: z.array(adres).max(BELGE_CC_EN_COK),
  surum: surumSemasi.nullable(),
}).strict();
export const belgeSablonuEkGovdesi = z.object({
  ozet: z.string().regex(/^[0-9a-f]{64}$/),
  ad: z.string().trim().min(1).max(200),
}).strict();
export const belgeSablonuEkParametresi = z.object({ tur: z.enum(BELGE_TURLERI), ozet: z.string().regex(/^[0-9a-f]{64}$/) });

// --- Gönderim (satın alma) -----------------------------------------------------------------------------------------------


export const belgeGonderimSatiri = z.object({
  id: z.number().int().positive(),
  kisi: z.string(),
  firma: z.string(),
  kime: z.string(),
  cc: z.array(z.string()),
  belgeNo: z.string(),
  ekler: z.array(z.object({ ad: z.string(), boyut: z.number().int().nonnegative() })),
  durum: z.enum(BELGE_GONDERIM_DURUMLARI),
  neden: z.string().nullable(),
  zaman: zamanSemasi,
  sonuclandi: zamanSemasi.nullable(),
});
export type BelgeGonderimSatiri = z.output<typeof belgeGonderimSatiri>;

export const adresSemasi = adres;

export type BelgeEpostasiDurumu = z.output<typeof belgeEpostasiDurumuSemasi>;
export type PostaHesabimCevabi = z.output<typeof postaHesabimCevabi>;
export type PostaParolasiGovdesi = z.input<typeof postaParolasiGovdesi>;
export type PostaDenemeCevabi = z.output<typeof postaDenemeCevabi>;
export type PostaHesapSatiri = z.output<typeof postaHesapSatiri>;
export type PostaHesaplariCevabi = z.output<typeof postaHesaplariCevabi>;
export type BelgeSablonu = z.output<typeof belgeSablonuSemasi>;
export type BelgeSablonuEki = z.output<typeof belgeSablonuEki>;
export type BelgeSablonlariCevabi = z.output<typeof belgeSablonlariCevabi>;
export type BelgeSablonuDegistirGovdesi = z.input<typeof belgeSablonuDegistirGovdesi>;
export type BelgeSablonuEkGovdesi = z.input<typeof belgeSablonuEkGovdesi>;
