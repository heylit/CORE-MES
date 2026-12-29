import { z } from 'zod';
import { beklenenSurum, surumSemasi } from '../surum.ts';
import { ALIM_KALEMLERI } from './finans.ts';

// Talep kategorisinin kuralı (5450): ön kod talebin numarasına girer ve sonradan değişmez; tür formdaki talep türünü belirler.
export const KATEGORI_TURLERI = ['malzeme', 'hizmet', 'ikisi'] as const;
export type KategoriTuru = (typeof KATEGORI_TURLERI)[number];
// Kategorisi olmayan talebin (Logo'dan gelen, kategorileri farklı taleplerin birleşimi) ön kodu.
export const KATEGORISIZ_ON_KOD = 'ST';
export const ON_KOD_EN_COK = 4;

const kisiKimligi = z.number().int().positive().max(2147483647);
const onKod = z.string().trim().regex(/^[A-Z]{2,4}$/, 'Ön kod 2 ile 4 büyük harf olmalı (A-Z; Türkçe harf numarada kullanılamaz).')
  .refine((x) => x !== KATEGORISIZ_ON_KOD, `${KATEGORISIZ_ON_KOD} kategorisiz taleplere ayrılmıştır.`);
const kategoriAdi = z.string().trim().min(1, 'Kategori adı yazın.').max(60, 'Kategori adı en çok 60 karakter olabilir.');

// Talep formunun seçeneği: yalnız kişinin açabildikleri gelir. siradakiNo bilgidir, numara talep kaydedilince verilir.
export const acilabilirKategoriSemasi = z.object({
  onKod: z.string(), ad: z.string(), aciklama: z.string(), tur: z.enum(KATEGORI_TURLERI), siradakiNo: z.string().nullable(), sorumlu: z.string().nullable(),
  // Projesi olmayan alımın (sarf, takım, kalibrasyon) yazıldığı yıllık genel proje; id null ise talep kaydedilince açılır. Yoksa proje elle seçilir.
  genelProje: z.object({ id: z.number().int().nullable(), kod: z.string(), ad: z.string() }).nullable().optional(),
});
export type AcilabilirKategori = z.output<typeof acilabilirKategoriSemasi>;

const kisi = z.object({ id: z.number().int(), ad: z.string() });
export const kategoriAyariSemasi = z.object({
  onKod: z.string(), ad: z.string(), aciklama: z.string(), tur: z.enum(KATEGORI_TURLERI), kapali: z.boolean(), planlamaOnayi: z.boolean(),
  butceKalemi: z.enum(ALIM_KALEMLERI).nullable(), rolIdleri: z.array(z.number().int()), sorumluKisiId: z.number().int().nullable(), yedekKisiId: z.number().int().nullable(),
  surum: surumSemasi,
});
export type KategoriAyari = z.output<typeof kategoriAyariSemasi>;
export const kategoriAyarlariCevabi = z.object({
  kategoriler: z.array(kategoriAyariSemasi),
  // Kuralı olmayan eski adlar: yeni talepte seçilmez, eski talebin bütçe kalemi buradan okunur.
  eskiAdlar: z.array(z.object({ ad: z.string(), butceKalemi: z.enum(ALIM_KALEMLERI).nullable() })),
  // Kategori açması seçilebilen roller; satın alma ve talep onaylayanlar hepsini açtığı için listede yoktur.
  roller: z.array(kisi),
  hepsiniAcanRoller: z.array(z.string()),
  kisiler: z.array(kisi),
  // Numara kalıbı elle değiştirilmiş ve ön kod alanı taşımıyorsa false: ön kodlar numaraya girmez.
  onKodNumarada: z.boolean(),
});
export type KategoriAyarlariCevabi = z.output<typeof kategoriAyarlariCevabi>;

const kategoriAlanlari = {
  ad: kategoriAdi,
  aciklama: z.string().trim().max(200, 'Açıklama en çok 200 karakter olabilir.').prefault(''),
  tur: z.enum(KATEGORI_TURLERI),
  kapali: z.boolean().prefault(false),
  planlamaOnayi: z.boolean().prefault(true),
  butceKalemi: z.enum(ALIM_KALEMLERI).nullable().prefault(null),
  rolIdleri: z.array(kisiKimligi).max(50).prefault([]),
  sorumluKisiId: kisiKimligi.nullable().prefault(null),
  yedekKisiId: kisiKimligi.nullable().prefault(null),
};
export const kategoriEkleGovdesi = z.object({ onKod, ...kategoriAlanlari });
export const kategoriKaydetGovdesi = z.object({ ...kategoriAlanlari, ...beklenenSurum });
export const kategoriParametresi = z.object({ onKod: z.string().regex(/^[A-Z]{2,4}$/) });
export const eskiKategoriKalemiGovdesi = z.object({ ad: kategoriAdi, butceKalemi: z.enum(ALIM_KALEMLERI).nullable() });
export type KategoriYazimi = Omit<z.output<typeof kategoriKaydetGovdesi>, 'surum'>;
