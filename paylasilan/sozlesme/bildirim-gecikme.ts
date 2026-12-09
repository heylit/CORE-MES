import { z } from 'zod';
import { surumSemasi } from '../surum.ts';
import { tarihSemasi, zamanSemasi } from '../zaman.ts';
import { GECIKME_NEDENLERI } from './gecikme-nedenleri.ts';
import { KADEME_KAYNAK_ANAHTARLARI } from './kademe-sabitleri.ts';

// 4319: gecikme tablosu. Kademeli takipteki (kaynak, kayıt) satırının kök nedeni, açıklaması, aksiyonları ve eskalasyon geçmişi.
// Görünürlük Açık takipler ve Gecikenlerim ile aynıdır; yazan ve an sunucudan gelir.

const KIMLIK = z.number().int().positive().max(2147483647);

export const GECIKME_ACIKLAMA_EN_COK = 1000;
export const GECIKME_AKSIYON_EN_COK = 500;
export const GECIKME_KAPANIS_NEDENLERI = ['is-bitti', 'kaynak-kapali', 'iptal', 'termin-ileri'] as const;
export type GecikmeKapanisNedeni = (typeof GECIKME_KAPANIS_NEDENLERI)[number];

const kaynak = z.enum(KADEME_KAYNAK_ANAHTARLARI);
const kayit = z.string().trim().min(1).max(200);

export const gecikmeSorgusu = z.object({ kaynak, kayit }).strict();
export type GecikmeSorgusu = z.output<typeof gecikmeSorgusu>;

export const gecikmeAksiyonu = z.object({
  id: KIMLIK,
  metin: z.string(),
  sorumluId: KIMLIK,
  sorumlu: z.string().nullable(),
  hedef: tarihSemasi.nullable(),
  yapildi: zamanSemasi.nullable(),
  // Açık aksiyonun hedef günü (tesis günü) geçti.
  hedefGecti: z.boolean(),
  yazan: z.string().nullable(),
  yazildi: zamanSemasi,
  surum: surumSemasi,
});
export type GecikmeAksiyonu = z.output<typeof gecikmeAksiyonu>;

export const gecikmeKaydiCevabi = z.object({
  kaynak,
  kayit: z.string(),
  no: z.string(),
  baslik: z.string(),
  sonGun: tarihSemasi.nullable(),
  // Takip satırı yoksa (iş kapandı) null.
  kademe: z.number().int().min(0).max(5).nullable(),
  gecikmeGun: z.number().int().nonnegative().nullable(),
  kimde: z.array(z.string()),
  acik: z.boolean(),
  kokNeden: z.enum(GECIKME_NEDENLERI).nullable(),
  // Emir bekleme nedeninden gelen öneri; yoksa null.
  oneri: z.enum(GECIKME_NEDENLERI).nullable(),
  aciklama: z.string(),
  // Gecikme satırı henüz açılmadıysa null (ilk yazma 1 ile açar).
  surum: surumSemasi.nullable(),
  degistiren: z.string().nullable(),
  degisti: zamanSemasi.nullable(),
  acildi: zamanSemasi.nullable(),
  kapandi: zamanSemasi.nullable(),
  kapanisNedeni: z.enum(GECIKME_KAPANIS_NEDENLERI).nullable(),
  aksiyonlar: z.array(gecikmeAksiyonu),
  defter: z.array(z.object({ kademe: z.number().int().min(0).max(5), an: zamanSemasi, bildirildi: z.boolean(), aliciSayisi: z.number().int().nonnegative() })),
  // Aksiyon sorumlusu seçenekleri: etkin ve satırı görebilen kişiler (Risk g1).
  sorumlular: z.array(z.object({ id: KIMLIK, ad: z.string() })),
  yazabilir: z.boolean(),
});
export type GecikmeKaydiCevabi = z.output<typeof gecikmeKaydiCevabi>;

export const gecikmeNedenYazGovdesi = z.object({
  kaynak,
  kayit,
  kokNeden: z.enum(GECIKME_NEDENLERI).nullable(),
  aciklama: z.string().trim().max(GECIKME_ACIKLAMA_EN_COK),
  // Satır yoksa null.
  surum: surumSemasi.nullable(),
}).strict();
export type GecikmeNedenYazGovdesi = z.output<typeof gecikmeNedenYazGovdesi>;

export const gecikmeAksiyonEkleGovdesi = z.object({
  kaynak,
  kayit,
  metin: z.string().trim().min(1).max(GECIKME_AKSIYON_EN_COK),
  sorumluId: KIMLIK,
  hedef: tarihSemasi.nullable(),
}).strict();
export type GecikmeAksiyonEkleGovdesi = z.output<typeof gecikmeAksiyonEkleGovdesi>;

export const gecikmeAksiyonuParametresi = z.object({ id: z.coerce.number<number>().pipe(KIMLIK) });
export const gecikmeAksiyonYapildiGovdesi = z.object({ yapildi: z.boolean(), surum: surumSemasi }).strict();
export type GecikmeAksiyonYapildiGovdesi = z.output<typeof gecikmeAksiyonYapildiGovdesi>;

// Tablodaki satır özeti: kök neden ve son açık aksiyon ("+N" ile).
export const gecikmeSatirOzeti = z.object({
  kokNeden: z.enum(GECIKME_NEDENLERI).nullable(),
  aksiyon: z.object({ metin: z.string(), sorumlu: z.string().nullable(), hedef: tarihSemasi.nullable(), digerAcik: z.number().int().nonnegative() }).nullable(),
});
export type GecikmeSatirOzeti = z.output<typeof gecikmeSatirOzeti>;
