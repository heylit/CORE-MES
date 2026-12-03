import { z } from 'zod';
import type { Islem } from '../islemler.ts';
import { beklenenSurum, surumSemasi } from '../surum.ts';
import { zamanSemasi } from '../zaman.ts';
import { ISARET_EN_KISA, ISARET_KOORDINAT_SINIRI, isaretSemasi } from './toplantilar.ts';

// 4184: çizim revizyonunun (kök) üstünde bölümlerin katmanları. Kök dosya değişmez; işaret ve örtü katmanda durur. Karar 2 a: yeni
// düzenleme katmandır, eski türev belgeler ayrı belge kalır. Karar 3 a: çizimi gören herkes bütün katmanları görür; katmanı yalnız
// açan bölüm düzenler; örtü katmanı ve görünümü dışa verme satın alma (ve bütün işlemleri olan yönetici) içindir.

export const KATMAN_BOLUMLERI = ['kalite', 'satin-alma', 'uretim', 'teklif', 'cizim'] as const;
export type KatmanBolumu = (typeof KATMAN_BOLUMLERI)[number];
// Bölümün katmanını düzenleyen işlem: kişinin bölümü işlemleriyle bilinir (kişide ayrı bölüm alanı yoktur).
export const KATMAN_BOLUM_ISLEMI = {
  kalite: 'kalite-merkezi.yaz', 'satin-alma': 'satin-alma.yaz', uretim: 'uretim-emirleri.yaz', teklif: 'siparisler.yaz', cizim: 'belge-merkezi.yaz',
} as const satisfies Readonly<Record<KatmanBolumu, Islem>>;
export const KATMAN_YAZAN_ISLEMLER = [
  KATMAN_BOLUM_ISLEMI.kalite, KATMAN_BOLUM_ISLEMI['satin-alma'], KATMAN_BOLUM_ISLEMI.uretim, KATMAN_BOLUM_ISLEMI.teklif, KATMAN_BOLUM_ISLEMI.cizim,
] as const;
// Örtü düzleştirilmiş PDF'te altındaki içeriği siler; tedarikçiye giden dosya satın almanındır.
export const KATMAN_DISA_VEREN_ISLEM: Islem = 'satin-alma.yaz';

export const KATMAN_TURLERI = ['isaret', 'ortu'] as const;
export type KatmanTuru = (typeof KATMAN_TURLERI)[number];

export const KATMAN_OGE_SINIRI = 500;
export const KATMAN_AD_SINIRI = 80;

const koordinat = z.number().finite('Yer geçersiz.').min(0, 'Yer sayfanın dışında.').max(ISARET_KOORDINAT_SINIRI, 'Yer sayfanın dışında.');
// Örtü: sayfanın görünüm noktasında kutu (ortak/cizim/isaret/sayfa.ts); dışa verirken altı ayıklanır.
export const ortuSemasi = z.object({ tur: z.literal('ortu'), x: koordinat, y: koordinat, g: koordinat, y2: koordinat })
  .refine((o) => o.g >= ISARET_EN_KISA && o.y2 >= ISARET_EN_KISA, 'Örtü çok küçük.');
export const katmanOgesiSemasi = z.object({
  sayfa: z.number().int().min(1).max(100000),
  oge: z.union([isaretSemasi, ortuSemasi]),
});
export type KatmanOgesi = z.output<typeof katmanOgesiSemasi>;

const ad = z.string().trim().min(1, 'Katman adı zorunlu.').max(KATMAN_AD_SINIRI, `Katman adı en çok ${String(KATMAN_AD_SINIRI)} karakter olur.`);
const ogeler = z.array(katmanOgesiSemasi).max(KATMAN_OGE_SINIRI, `Bir katmanda en çok ${String(KATMAN_OGE_SINIRI)} öğe olur.`);

const kimlik = z.coerce.number<number>().int().positive().max(2147483647);
export const katmanlarParametresi = z.object({ id: kimlik, revizyonId: kimlik });
export const katmanParametresi = z.object({ id: kimlik, katmanId: kimlik });

export const katmanAcGovdesi = z.strictObject({ ad, bolum: z.enum(KATMAN_BOLUMLERI), tur: z.enum(KATMAN_TURLERI), ogeler: ogeler.prefault([]) });
export const katmanDegistirGovdesi = z.strictObject({ ad, ogeler, ...beklenenSurum });
export const katmanKaldirGovdesi = z.strictObject({ ...beklenenSurum });
export type KatmanAcGovdesi = z.input<typeof katmanAcGovdesi>;
export type KatmanDegistirGovdesi = z.input<typeof katmanDegistirGovdesi>;

const kisi = z.object({ id: z.number().int(), ad: z.string() });
export const katmanSemasi = z.object({
  id: z.number().int(),
  revizyonId: z.number().int(),
  ad: z.string(),
  bolum: z.enum(KATMAN_BOLUMLERI),
  tur: z.enum(KATMAN_TURLERI),
  ogeler: z.array(katmanOgesiSemasi),
  acan: kisi,
  acildi: zamanSemasi,
  guncellendi: zamanSemasi.nullable(),
  surum: surumSemasi,
  duzenler: z.boolean(),
});
export type Katman = z.output<typeof katmanSemasi>;

// 4184-3: başka modülün kök üstündeki kayıtları salt okunur katman olarak gelir (kalite balonları, toplantı işaretleri); düzenleme
// kaynak ekrandadır. Toplantı işareti katmanla aynı sayfa noktasındadır. Kalite balonu stüdyonun okuma pikselindedir (uzun kenar en
// çok 4200 piksel; ortak/cizim/pdf.ts): istemci sayfa ölçüsüyle PDF noktasına çevirir.
export const KATMAN_KAYNAKLARI = ['kalite-merkezi', 'toplanti'] as const;
export type KatmanKaynagi = (typeof KATMAN_KAYNAKLARI)[number];
export const kaynakBalonuSemasi = z.object({
  sayfa: z.number().int().min(1), no: z.number().int().min(1), x: z.number().finite(), y: z.number().finite(), kritik: z.boolean(),
});
export type KaynakBalonu = z.output<typeof kaynakBalonuSemasi>;
export const kaynakKatmanSemasi = z.object({
  anahtar: z.string(),
  kaynak: z.enum(KATMAN_KAYNAKLARI),
  ad: z.string(),
  alt: z.string(),
  ogeler: z.array(katmanOgesiSemasi),
  balonlar: z.array(kaynakBalonuSemasi),
});
export type KaynakKatman = z.output<typeof kaynakKatmanSemasi>;

export const katmanlarCevabi = z.object({
  katmanlar: z.array(katmanSemasi),
  kaynakli: z.array(kaynakKatmanSemasi),
  izinler: z.object({
    // Kişinin katman açabildiği bölümler (taslak revizyonda boş: katman yalnız yayına girmiş revizyona konur).
    acar: z.array(z.enum(KATMAN_BOLUMLERI)),
    disaVerir: z.boolean(),
  }),
});
export type KatmanlarCevabi = z.output<typeof katmanlarCevabi>;

export const katmanDuzenlerMi = (islemler: readonly string[], bolum: KatmanBolumu): boolean => islemler.includes(KATMAN_BOLUM_ISLEMI[bolum]);
export const katmanAcabildigiBolumler = (islemler: readonly string[]): KatmanBolumu[] => KATMAN_BOLUMLERI.filter((b) => katmanDuzenlerMi(islemler, b));
