import { z } from 'zod';
import { IMZA_EYLEMLERI, IMZA_IS_TURLERI, IMZA_OLCULERI, IMZA_ROLLERI, IMZA_VEKILLERI } from '../imza-yetkisi-sabitleri.ts';
import { ondalikMetinSemasi } from '../ondalik.ts';
import { beklenenSurum, surumSemasi } from '../surum.ts';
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
  // Önceki revizyondaki karşılığı; yeni eklenen işte null.
  oncekiIsId: KIMLIK.nullable(),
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

/* Düzenleme (yalnız `kisiler.rol-yonet`): bütün komutlar tek taslağa yazar, taslak kimliği ve sürümüyle çakışma ayırt edilir. */

const TASLAK = { taslakId: KIMLIK, ...beklenenSurum };
const zorunluMetin = (ad: string, enCok: number) => z.string().trim().min(1, `${ad} yazılmalı.`).max(enCok);
const secmeliMetin = (enCok: number) => z.string().trim().max(enCok).nullable().transform((m) => (m === '' ? null : m));
// numeric(18,2): fazla basamak sessizce yuvarlanmaz, reddedilir.
const tutarSemasi = z.string().regex(/^\d{1,16}(\.\d{1,2})?$/, 'Tutar sıfırdan büyük, en çok iki ondalıklı olmalı.').refine((t) => /[1-9]/.test(t), 'Tutar sıfırdan büyük olmalı.');

export const imzaIsiGovdesi = z.object({
  bolum: zorunluMetin('Bölüm', 80),
  ad: zorunluMetin('İş adı', 120),
  aciklama: secmeliMetin(200),
  gorus: secmeliMetin(120),
  aramaSozcukleri: secmeliMetin(200),
  olcu: z.enum(IMZA_OLCULERI),
  tur: z.enum(IMZA_IS_TURLERI),
  ciftImzaEsigi: tutarSemasi.nullable(),
  hucreler: z.array(imzaHucresiSemasi.extend({ ustSinir: tutarSemasi.nullable(), vekilSiniri: tutarSemasi.nullable(), metin: secmeliMetin(80), altMetin: secmeliMetin(80) }))
    .max(IMZA_ROLLERI.length)
    .refine((h) => new Set(h.map((x) => x.rol)).size === h.length, 'Bir rol işte bir kez yazılır.'),
});
export type ImzaIsiGovdesi = z.input<typeof imzaIsiGovdesi>;
export type ImzaIsiYazimi = z.output<typeof imzaIsiGovdesi>;

export const imzaIsiYazGovdesi = z.object({ ...TASLAK, is: imzaIsiGovdesi });
// oncekiIsId: silmesi geri alınan iş, yayındaki karşılığını yitirip fark listesinde yeni iş görünmesin diye gönderilir.
export const imzaIsiEkleGovdesi = imzaIsiYazGovdesi.extend({ oncekiIsId: KIMLIK.max(2147483647).nullable().default(null) });
export const imzaTaslakGovdesi = z.object(TASLAK);
export const imzaBelgesiGovdesi = z.object({
  ...TASLAK,
  belgeNo: secmeliMetin(60),
  belgeAdi: secmeliMetin(120),
  belgeSahibi: secmeliMetin(120),
  kurallar: z.array(zorunluMetin('Kural', 500)).max(30),
});
export type ImzaBelgesiGovdesi = z.input<typeof imzaBelgesiGovdesi>;
export const imzaYayimGovdesi = z.object({
  ...TASLAK,
  kurulKararNo: secmeliMetin(60),
  yururluk: tarihSemasi.nullable(),
  degisiklikNotu: zorunluMetin('Ne değiştiği', 500),
}).refine((g) => g.kurulKararNo === null || g.yururluk !== null, { path: ['yururluk'], message: 'Karar no varsa yürürlük tarihi de yazılmalı.' });
export type ImzaYayimGovdesi = z.input<typeof imzaYayimGovdesi>;

export const imzaIsiParametresi = z.object({ id: z.coerce.number<number>().int().positive().max(2147483647) });
export const imzaTaslakCevabi = z.object({ taslakId: KIMLIK, surum: surumSemasi });
export type ImzaTaslakCevabi = z.output<typeof imzaTaslakCevabi>;
export const imzaIsEkleCevabi = imzaTaslakCevabi.extend({ isId: KIMLIK });
export type ImzaIsEkleCevabi = z.output<typeof imzaIsEkleCevabi>;
export const imzaTaslakBirakCevabi = z.object({ birakildi: z.literal(true) });
