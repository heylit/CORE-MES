import { z } from 'zod';
import { teklifFormuTaslagi } from './satin-alma-belgesi.ts';

// 4517 a: indirilen satın alma belgesi (Teklif Talep Formu, Sipariş Emri) talebin Ortak Dosyalar "Satın alma" klasörüne de yazılır.
// PDF okuma ucu (GET) yazamaz; istemci indirme bitince bu komutu çağırır, sunucu belgeyi aynı kuralla yeniden üretir.
export const belgeOrtakDosyaGovdesi = z.object({
  // null: firmasız genel Teklif Talep Formu (4532); tedarikçi adı eklenmeden yazılır.
  firmaId: z.number().int().positive().max(2147483647).nullable(),
  // Sipariş Emri'nin arkasına şartname eklendi mi (indirilenle aynı belge yazılsın); verilmezse eklenir.
  sartname: z.boolean().optional(),
  // 4551: Teklif Talep Formu yan panelde yazılan metinlerle indirildiyse aynı metinlerle yazılır.
  taslak: teklifFormuTaslagi.optional(),
}).strict();
export type BelgeOrtakDosyaGovdesi = z.input<typeof belgeOrtakDosyaGovdesi>;
// Yazılamazsa (ad çakışması gibi kural reddi) belge "Açılamayan klasörler"e düşer; istemci bildirmez, kayıt durmaz.
export const belgeOrtakDosyaCevabi = z.object({ kaydedildi: z.boolean() });
export type BelgeOrtakDosyaCevabi = z.output<typeof belgeOrtakDosyaCevabi>;
