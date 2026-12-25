import { z } from 'zod';
import { tarihSemasi } from '../zaman.ts';
import { ACIKLAMA_ISTEYEN_NEDENLER, GECIKME_NEDENLERI } from './gecikme-nedenleri.ts';

// 4324 a: teslim performansı (OTD, In-Full, OTIF) satır tablosu ve dönem özeti. Müşteri siparişi (siparisler) ve satın alma aynı cevabı
// verir; kural paylasilan/otif.ts. Rapor günü sorgudadır (verilmezse sunucunun bugünü); ekran ve testler aynı günü görür.
const KIMLIK = z.number().int().positive();
const SONUC = z.enum(['evet', 'hayir', 'beklemede']);

export const teslimPerformansiSorgusu = z.object({
  baslangic: tarihSemasi,
  bitis: tarihSemasi,
  rapor: tarihSemasi.optional(),
  firmaId: z.coerce.number<number>().int().positive().optional(),
}).refine((s) => s.baslangic <= s.bitis, { message: 'Başlangıç bitişten sonra olamaz.', path: ['bitis'] });

// Kural 4: "Hayır" satırın kök nedeni (4319 listesi). Termin kayıt anındaki kopyadır; bugünkü ölçü terminiyle tutmazsa terminDegisti.
const kokNedenSemasi = z.object({ kod: z.enum(GECIKME_NEDENLERI), aciklama: z.string().nullable(), terminDegisti: z.boolean() });

const oranSemasi = z.object({ evet: z.number().int().nonnegative(), payda: z.number().int().nonnegative(), oran: z.number().nullable() });

export const teslimPerformansiSatiri = z.object({
  // Ölçü birimi: teslim takvimi satırı; takvimsiz kalemde kalem (takvimSira null).
  anahtar: z.string(),
  // Müşteri siparişi sayı kimlik, satın almada talep kimliği (uuid); ekran adresi taraf kurar.
  belgeId: z.union([KIMLIK, z.uuid()]),
  belgeNo: z.string(),
  kalemSira: z.number().int().positive(),
  takvimSira: z.number().int().positive().nullable(),
  // Satın almada firması kartsız teklif ve kataloğu olmayan kalem olabilir: kimlik boş, ad metinden.
  firma: z.object({ id: KIMLIK.nullable(), ad: z.string().nullable() }),
  malzeme: z.object({ no: KIMLIK.nullable(), kod: z.string().nullable(), ad: z.string().nullable() }),
  miktar: z.string(),
  termin: tarihSemasi.nullable(),
  fiiliGun: tarihSemasi.nullable(),
  teslimEdilen: z.string(),
  sapmaGun: z.number().int().nullable(),
  otd: SONUC,
  inFull: SONUC,
  otif: SONUC,
  // Kısmi teslim, termini gelmedi: üç sonuç da 'beklemede'dir ve orana girmez.
  suruyor: z.boolean(),
  kokNeden: kokNedenSemasi.nullable(),
});

export const teslimPerformansiCevabi = z.object({
  rapor: tarihSemasi,
  satirlar: z.array(teslimPerformansiSatiri),
  ozet: z.object({ otd: oranSemasi, inFull: oranSemasi, otif: oranSemasi, degerlendirilen: z.number().int().nonnegative(), beklemede: z.number().int().nonnegative() }),
  // Pareto: dönemin OTIF "Hayır" satırlarında kök neden başına satır sayısı, çoktan aza; kök nedeni yazılmamış Hayır satırları ayrı sayı.
  pareto: z.object({ nedenler: z.array(z.object({ kod: z.enum(GECIKME_NEDENLERI), sayi: z.number().int().positive() })), secilmedi: z.number().int().nonnegative() }),
});

// Kök neden yazma: satır cevaptaki anahtarıyla gelir; kod boş (null) kaydı kaldırır. "Diğer" açıklama ister.
export const kokNedenYazGovdesi = z.object({
  anahtar: z.string().min(1).max(80),
  kod: z.enum(GECIKME_NEDENLERI).nullable(),
  aciklama: z.string().trim().min(1).max(500).nullable().optional(),
}).strict().refine((g) => g.kod === null || !ACIKLAMA_ISTEYEN_NEDENLER.includes(g.kod) || (g.aciklama ?? null) !== null, {
  message: '"Diğer" kök nedeni açıklama ister.', path: ['aciklama'],
});
export const kokNedenYazCevabi = z.object({ kokNeden: kokNedenSemasi.nullable() });
export type KokNedenYazGovdesi = z.output<typeof kokNedenYazGovdesi>;
export type KokNedenYazCevabi = z.output<typeof kokNedenYazCevabi>;

export type TeslimPerformansiSorgusu = z.output<typeof teslimPerformansiSorgusu>;
export type TeslimPerformansiSatiri = z.output<typeof teslimPerformansiSatiri>;
export type TeslimPerformansiCevabi = z.output<typeof teslimPerformansiCevabi>;
