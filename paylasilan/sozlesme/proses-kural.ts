import { z } from 'zod';
import { kayitIziSemasi } from '../kayit-izi.ts';
import { surumSemasi } from '../surum.ts';
import { zamanSemasi } from '../zaman.ts';
import { OPERASYON_GRUP_KODLARI } from './istasyonlar.ts';
import { ON_ROTA_SERTIFIKALARI } from './proses-on-rota-sabitleri.ts';
import { KURAL_KOSULLARI, KURAL_METIN_EN_UZUN } from './proses-kural-sabitleri.ts';

// Özellikten operasyon önerisi (4406, CAPP K2): atölyenin doldurduğu tek koşullu kurallar. Öneri yalnız ön rota formuna gelir; hiçbir şey
// kendiliğinden kaydedilmez, süre önerilmez (1195 c). Koşul türleri kapalı listedir; tanınmayan özellik (tolerans, Ra) koşul olamaz.

export * from './proses-kural-sabitleri.ts';

const kimlik = z.coerce.number<number>().int().positive().max(2147483647);
const kunye = z.object({ id: z.number().int(), kod: z.string(), ad: z.string().nullable() });

export const operasyonKuraliGirdisi = z.object({
  sira: z.number().int().min(1).max(9999),
  kosul: z.enum(KURAL_KOSULLARI),
  esik: z.number().positive('Eşik sıfırdan büyük olmalı.').max(10_000).nullable(),
  deger: z.string().trim().max(KURAL_METIN_EN_UZUN).nullable().transform((x) => (x === '' ? null : x)),
  operasyonTipiId: z.number().int().positive().max(2147483647),
  tanim: z.string().trim().max(120).nullable().transform((x) => (x === '' ? null : x)),
});
export const operasyonKuraliEkleGovdesi = operasyonKuraliGirdisi;
export const operasyonKuraliKaydetGovdesi = operasyonKuraliGirdisi.extend({ surum: surumSemasi, aktif: z.boolean() });
export const operasyonKuraliParametresi = z.object({ id: kimlik });
export const operasyonKuraliYazmaCevabi = z.object({ id: z.number().int(), surum: z.number().int() });

export const operasyonKurali = z.object({
  id: z.number().int(),
  sira: z.number().int(),
  kosul: z.enum(KURAL_KOSULLARI),
  esik: z.number().nullable(),
  deger: z.string().nullable(),
  // Tip katalogda pasifse aktif false: kural öneri vermez, ekranda "kullanımdan kalktı".
  operasyonTipi: kunye.extend({ grup: z.enum(OPERASYON_GRUP_KODLARI), aktif: z.boolean() }),
  tanim: z.string().nullable(),
  aktif: z.boolean(),
  surum: z.number().int(),
  guncelleme: zamanSemasi,
  guncelleyen: z.string().nullable(),
  iz: kayitIziSemasi.optional(),
});
export const operasyonKurallariCevabi = z.object({ kurallar: z.array(operasyonKurali) });

// Öneri sorgusu: formdaki kaydedilmemiş metin ve sertifikalar gelir (kayıtlı ön rota farklı olabilir; sorgudaki kazanır).
export const operasyonOnerileriSorgusu = z.object({
  malzemeNo: kimlik.optional(),
  hamMalzeme: z.string().max(120).optional(),
  sartnameNotu: z.string().max(500).optional(),
  notlar: z.string().max(1000).optional(),
  sertifika: z.union([z.enum(ON_ROTA_SERTIFIKALARI), z.array(z.enum(ON_ROTA_SERTIFIKALARI)).max(ON_ROTA_SERTIFIKALARI.length)]).optional(),
});

// Parçanın 3B durumu: tamam değilse şekil kuralları değerlendirilmez. kartsiz: parça kartı seçilmemiş.
export const SEKIL_DURUMLARI = ['tamam', 'kartsiz', 'model-yok', 'analiz-bekliyor', 'analiz-hatali', 'ozellik-yok'] as const;

// Kuralın neden bakılamadığı (4408): sekil modelin kendisi yok ya da okunmadı; yeniden-okunuyor ve okunamadi yalnız cep, kanal ve yön
// koşullarında (eski model); iges serbest yüzeyde (düz yüz de eğri yazılmış olabilir); olcu cep ölçülemedi.
export const BAKILMAMA_NEDENLERI = ['sekil', 'yeniden-okunuyor', 'okunamadi', 'iges', 'olcu', 'duz-yuz-yok'] as const;
export type BakilmamaNedeni = (typeof BAKILMAMA_NEDENLERI)[number];

export const operasyonOnerisi = z.object({
  kuralId: z.number().int(),
  sira: z.number().int(),
  operasyonTipi: kunye.extend({ grup: z.enum(OPERASYON_GRUP_KODLARI), varsayilanIstasyonId: z.number().int().nullable() }),
  tanim: z.string(),
  // Okunur neden: "Kör delik Ø8, derinlik 50: L/D 6,3 ≥ 5".
  neden: z.string(),
});
export const operasyonOnerileriCevabi = z.object({
  sekil: z.enum(SEKIL_DURUMLARI),
  // Aktif kural sayısı: 0 ise ekran "Henüz kural yok" der.
  kuralSayisi: z.number().int(),
  // Bakılamayan şekil kuralı sayısı ve nedene göre dağılımı (yalnız sıfırdan büyük olanlar). Bakılamayan kural "tutmadı" değildir.
  degerlendirilmeyen: z.number().int(),
  bakilmayanlar: z.array(z.object({ neden: z.enum(BAKILMAMA_NEDENLERI), sayi: z.number().int().min(1) })),
  oneriler: z.array(operasyonOnerisi),
});

export type OperasyonKurali = z.output<typeof operasyonKurali>;
export type OperasyonKurallariCevabi = z.output<typeof operasyonKurallariCevabi>;
export type OperasyonKuraliEkleGovdesi = z.input<typeof operasyonKuraliEkleGovdesi>;
export type OperasyonKuraliKaydetGovdesi = z.input<typeof operasyonKuraliKaydetGovdesi>;
export type OperasyonKuraliYazmaCevabi = z.output<typeof operasyonKuraliYazmaCevabi>;
export type OperasyonOnerisi = z.output<typeof operasyonOnerisi>;
export type OperasyonOnerileriCevabi = z.output<typeof operasyonOnerileriCevabi>;
