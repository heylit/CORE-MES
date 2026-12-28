import { z } from 'zod';
import { EN_COK_MADDE, KONTROL_NOTU_UZUNLUGU, MADDE_UZUNLUGU } from '../sevk-duragi.ts';
import { tarihSemasi, zamanSemasi } from '../zaman.ts';

// Sevkiyat kontrol listesi (4935, SVK-6 a): maddeleri şirket tanımlar. Liste teslimi durdurmaz; eksiği işaretlenir ve kaliteye haber gider.

const kimlik = z.number().int().positive();
const tekil = <T>(x: readonly T[]): boolean => new Set(x).size === x.length;

export const kontrolMaddesiSemasi = z.object({ id: z.number().int(), metin: z.string() });
export type KontrolMaddesi = z.infer<typeof kontrolMaddesiSemasi>;
// onceki: ekranın açtığı listenin kimlikleri, sırasıyla; arada başkası değiştirdiyse yazılmaz. Metni değişen madde yeni maddedir.
export const kontrolMaddeleriGovdesi = z.object({
  onceki: z.array(kimlik).max(EN_COK_MADDE),
  maddeler: z.array(z.string().trim().min(1, 'Madde boş olamaz.').max(MADDE_UZUNLUGU, `Madde en çok ${String(MADDE_UZUNLUGU)} harf olur.`)).max(EN_COK_MADDE, `En çok ${String(EN_COK_MADDE)} madde yazılır.`),
}).strict();
export type KontrolMaddeleriGovdesi = z.infer<typeof kontrolMaddeleriGovdesi>;
// kalemId: o kalemin depo çıkışında sorulacak maddeler; kalemi araç götürecekse liste durakta doldurulur, cevap boştur.
export const kontrolMaddeleriSorgusu = z.object({ kalemId: z.coerce.number<number>().int().positive().optional() });
// firmaAd: kalemi alacak firma; kalemsiz istekte null.
export const kontrolMaddeleriCevabi = z.object({ maddeler: z.array(kontrolMaddesiSemasi), firmaAd: z.string().nullable() });
export type KontrolMaddeleriCevabi = z.infer<typeof kontrolMaddeleriCevabi>;

export const kontrolDoldurma = z.object({
  isaretler: z.array(z.object({ maddeId: kimlik, isaretli: z.boolean() })).min(1).max(EN_COK_MADDE).refine((x) => tekil(x.map((m) => m.maddeId)), 'Madde bir kez yazılır.'),
  not: z.string().trim().min(1).max(KONTROL_NOTU_UZUNLUGU).nullable(),
}).strict();
export type KontrolDoldurma = z.infer<typeof kontrolDoldurma>;
// Ya aynı durağın işleri ya da firmanın aynı gün aldığı kalemler; durağı ve günü sunucu bulur.
export const kontrolKaydiGovdesi = kontrolDoldurma.extend({
  isIdleri: z.array(kimlik).max(200).refine(tekil, 'Aynı iş bir kez yazılır.').prefault([]),
  kalemIdleri: z.array(kimlik).max(200).refine(tekil, 'Aynı kalem bir kez yazılır.').prefault([]),
}).refine((g) => (g.isIdleri.length > 0) !== (g.kalemIdleri.length > 0), 'İş ya da kalem verilir.');
export type KontrolKaydiGovdesi = z.output<typeof kontrolKaydiGovdesi>;

export const kontrolKaydedildiCevabi = z.object({ kaydedildi: z.literal(true) });

export const kontrolListesiSorgusu = z.object({ baslangic: tarihSemasi, bitis: tarihSemasi });
export type KontrolListesiSorgusu = z.infer<typeof kontrolListesiSorgusu>;
export const kontrolKaydiSemasi = z.object({
  zaman: zamanSemasi, kisiAd: z.string().nullable(), not: z.string().nullable(),
  maddeler: z.array(z.object({ metin: z.string(), isaretli: z.boolean() })),
  // Liste teslimden sonra dolduruldu: yüklemede bakılmış sanılmasın.
  teslimdenSonra: z.boolean(),
});
export type KontrolKaydi = z.infer<typeof kontrolKaydiSemasi>;
// İş (isId) ya da firmanın aldığı kalem (kalemId). Aynı anahtarı taşıyanlar aynı durağındır, listesi birlikte tamamlanır.
// Kaydı olmayan ve teslim edilmemiş iş cevapta yoktur.
export const kontrolDurumuSemasi = z.object({
  isId: z.number().int().nullable(), kalemId: z.number().int().nullable(), anahtar: z.string(),
  durum: z.enum(['tam', 'eksik', 'listesiz']), eksik: z.number().int(), kayit: kontrolKaydiSemasi.nullable(),
});
export type KontrolDurumu = z.infer<typeof kontrolDurumuSemasi>;
// Teslim edilmiş ya da yolda olup listesi eksik kalan teslimler, durak başına (kapıdan alımda firma ve gün başına) tek satır.
export const eksikListeSemasi = z.object({
  anahtar: z.string(), gun: z.string(), yer: z.string(), irsaliyeler: z.array(z.string()),
  // Listesi tamamlanacak işler ya da kalemler; biri doludur.
  isIdleri: z.array(z.number().int()), kalemIdleri: z.array(z.number().int()),
  // Araç planı olmadan çıkan kalemleri götürenler (5416).
  goturenler: z.array(z.enum(['firma', 'biz'])),
  durum: z.enum(['eksik', 'listesiz']), eksik: z.number().int(), kayit: kontrolKaydiSemasi.nullable(),
});
export type EksikListe = z.infer<typeof eksikListeSemasi>;
export const eksikListelerCevabi = z.object({ maddeler: z.array(kontrolMaddesiSemasi), eksikler: z.array(eksikListeSemasi) });
export type EksikListelerCevabi = z.infer<typeof eksikListelerCevabi>;

export const kontrolListesiCevabi = z.object({ maddeler: z.array(kontrolMaddesiSemasi), durumlar: z.array(kontrolDurumuSemasi) });
export type KontrolListesiCevabi = z.infer<typeof kontrolListesiCevabi>;
