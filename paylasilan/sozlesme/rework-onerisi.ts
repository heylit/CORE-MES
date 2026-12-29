import { z } from 'zod';
import { zamanSemasi as zaman } from '../zaman.ts';

// Kalitenin rework kararı planlama onaylayana kadar öneridir: hatalı kayıt kararsız ve kırmızı kalır, stok, sayım ve plan değişmez.
const KIMLIK = z.number().int().positive();
const metin = (en: number, bos: string) => z.string().trim().min(1, bos).max(en, `En çok ${String(en)} karakter olur.`);
const bosluksuz = (en: number) => z.string().trim().max(en, `En çok ${String(en)} karakter olur.`).nullish().transform((d) => (d ? d : null));

// imzada: kurul imzaları sürüyor, planlamaya henüz düşmedi. dustu: emir arşivlendi ya da kurul reddetti.
export const ONERI_DURUMLARI = ['imzada', 'bekliyor', 'acildi', 'geri_verildi', 'geri_cekildi', 'dustu'] as const;

// Kalitenin önerdiği iş; hepsi boş olabilir, planlama doldurur.
export const reworkIsi = z.object({ sartnameId: KIMLIK.nullish().transform((d) => d ?? null), operasyonTipiId: KIMLIK.nullish().transform((d) => d ?? null), aciklama: bosluksuz(300) }).strict();

const kisi = z.object({ id: KIMLIK, ad: z.string().nullable() });
export const reworkOnerisi = z.object({
  id: KIMLIK, hataliKaydiId: KIMLIK, surum: KIMLIK, durum: z.enum(ONERI_DURUMLARI), ciddiyet: z.string(), not: z.string().nullable(),
  sartnameId: KIMLIK.nullable(), operasyonTipiId: KIMLIK.nullable(), aciklama: z.string().nullable(), oneren: kisi, onerildi: zaman, onayaDustu: zaman.nullable(),
  kapanis: z.object({ kisi, zaman, neden: z.string().nullable() }).nullable(),
});

export const reworkOnerisiParametresi = z.object({ oneriId: z.coerce.number().int().positive() });
export const reworkOnerisiDuzeltGovdesi = reworkIsi.extend({ surum: KIMLIK });
export const reworkOnerisiGeriVerGovdesi = z.object({ surum: KIMLIK, neden: metin(500, 'Nedenini yazın.') }).strict();
export const reworkOnerisiGeriCekGovdesi = z.object({ surum: KIMLIK, neden: bosluksuz(500) }).strict();
export const reworkOnerisiCevabi = z.object({ oneri: reworkOnerisi });

export type OneriDurumu = (typeof ONERI_DURUMLARI)[number];
export type ReworkIsi = z.output<typeof reworkIsi>;
export type ReworkOnerisi = z.output<typeof reworkOnerisi>;
