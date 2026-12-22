import { z } from 'zod';
import { IMZA_EYLEMLERI, IMZA_IS_TURLERI, IMZA_OLCULERI, IMZA_ROLLERI, IMZA_VEKILLERI } from '../imza-yetkisi-sabitleri.ts';
import { ondalikMetinSemasi } from '../ondalik.ts';
import { surumSemasi } from '../surum.ts';
import { tarihSemasi, zamanSemasi } from '../zaman.ts';

// İmza yetkileri (4674): yalnız bilgi verir, hiçbir onaya bağlı değildir. Sınır, eşik ve vekil sınırı numeric(18,2)'dir ve metin taşınır.
const KIMLIK = z.number().int().positive();

export const imzaHucresiSemasi = z.object({
  rol: z.enum(IMZA_ROLLERI),
  eylem: z.enum(IMZA_EYLEMLERI),
  // Yalnız onaylar hücresinde dolu olabilir; null sınırsızdır.
  ustSinir: ondalikMetinSemasi.nullable(),
  vekil: z.enum(IMZA_VEKILLERI).nullable(),
  // null: vekilin sınırı kuraldan çıkar (alt seviyedeki vekil yarısına kadar).
  vekilSiniri: ondalikMetinSemasi.nullable(),
  metin: z.string().nullable(),
  altMetin: z.string().nullable(),
  birlikte: z.boolean(),
});
export type ImzaHucresi = z.output<typeof imzaHucresiSemasi>;

export const imzaIsiSemasi = z.object({
  id: KIMLIK,
  bolum: z.string(),
  ad: z.string(),
  aciklama: z.string().nullable(),
  gorus: z.string().nullable(),
  aramaSozcukleri: z.string().nullable(),
  olcu: z.enum(IMZA_OLCULERI),
  tur: z.enum(IMZA_IS_TURLERI),
  ciftImzaEsigi: ondalikMetinSemasi.nullable(),
  hucreler: z.array(imzaHucresiSemasi),
});
export type ImzaIsi = z.output<typeof imzaIsiSemasi>;

export const imzaRevizyonuOzetiSemasi = z.object({
  id: KIMLIK,
  no: z.number().int().nonnegative(),
  belgeNo: z.string().nullable(),
  belgeAdi: z.string().nullable(),
  belgeSahibi: z.string().nullable(),
  durum: z.enum(['taslak', 'yayinda']),
  kurulKararNo: z.string().nullable(),
  yururluk: tarihSemasi.nullable(),
  degisiklikNotu: z.string().nullable(),
  yayimZamani: zamanSemasi.nullable(),
  surum: surumSemasi,
});
export type ImzaRevizyonuOzeti = z.output<typeof imzaRevizyonuOzetiSemasi>;

export const imzaRevizyonuSemasi = imzaRevizyonuOzetiSemasi.extend({ kurallar: z.array(z.string()), isler: z.array(imzaIsiSemasi) });
export type ImzaRevizyonu = z.output<typeof imzaRevizyonuSemasi>;

export const imzaYetkileriCevabi = z.object({
  // Kurul karar no'lu ve yürürlük tarihi gelmiş en yeni revizyon; yoksa null.
  yururlukte: imzaRevizyonuSemasi.nullable(),
  // Yalnız düzenleyene gelir; ötekinde alanın kendisi yoktur, taslağın varlığı cevaptan okunmaz.
  duzenleme: z.object({
    taslak: imzaRevizyonuSemasi.nullable(),
    // Yürürlüktekinden yeni, yayımlanmış ama karar no'su ya da günü bekleyen revizyon.
    bekleyen: imzaRevizyonuSemasi.nullable(),
  }).optional(),
});
export type ImzaYetkileriCevabi = z.output<typeof imzaYetkileriCevabi>;

export const imzaRevizyonlariCevabi = z.object({ revizyonlar: z.array(imzaRevizyonuOzetiSemasi) });
export type ImzaRevizyonlariCevabi = z.output<typeof imzaRevizyonlariCevabi>;
