import { z } from 'zod';
import { tarihSemasi } from '../zaman.ts';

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
});

export const teslimPerformansiCevabi = z.object({
  rapor: tarihSemasi,
  satirlar: z.array(teslimPerformansiSatiri),
  ozet: z.object({ otd: oranSemasi, inFull: oranSemasi, otif: oranSemasi, degerlendirilen: z.number().int().nonnegative(), beklemede: z.number().int().nonnegative() }),
});

export type TeslimPerformansiSorgusu = z.output<typeof teslimPerformansiSorgusu>;
export type TeslimPerformansiSatiri = z.output<typeof teslimPerformansiSatiri>;
export type TeslimPerformansiCevabi = z.output<typeof teslimPerformansiCevabi>;
