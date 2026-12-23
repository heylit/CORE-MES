import { z } from 'zod';
import { olcekle, ondalikMetinSemasi } from '../ondalik.ts';
import { zamanSemasi } from '../zaman.ts';

// 4827: bir sipariş kaleminde (ya da fason işinde) istenenden fazla gerçekleşen miktar. Fazla saklanmaz, okunurken hesaplanır.
// acik: kimse kabul etmedi; kabul: "Fazla doğru" dendi ya da kaydederken onaylandı; karsilastirilamadi: iki miktarın birimi tutmuyor.
export const FAZLA_DURUMLARI = ['acik', 'kabul', 'karsilastirilamadi'] as const;
export type FazlaDurumu = (typeof FAZLA_DURUMLARI)[number];
export const fazlaKabulBilgisi = z.object({ kisiAd: z.string().nullable(), zaman: zamanSemasi, aciklama: z.string().nullable() });
export const fazlaOzeti = z.object({
  // Sipariş birimindedir. Siparişe bağlı olmayan fason bildiriminde istenen ve gerçekleşen bilinmez.
  istenen: ondalikMetinSemasi.nullable(), gerceklesen: ondalikMetinSemasi.nullable(), birim: z.string(),
  // Gerçekleşenin isteneni aşan kısmı; aşmıyorsa ya da karşılaştırılamıyorsa null.
  fazla: ondalikMetinSemasi.nullable(),
  // Fason dönüşünde firmadakinden fazla gelip stoğa girmeden bildirilen parça; gerçekleşene dahil değildir.
  bildirilen: z.number().int().nonnegative(),
  durum: z.enum(FAZLA_DURUMLARI),
  kabul: fazlaKabulBilgisi.nullable(),
});
export type FazlaOzeti = z.output<typeof fazlaOzeti>;

const kimlik = z.coerce.number<number>().int().min(1).max(2147483647);
export const fazlaSorgusu = z.object({ siparisSatirId: kimlik.optional(), isEmriId: kimlik.optional() })
  .refine((g) => (g.siparisSatirId === undefined) !== (g.isEmriId === undefined), 'Sipariş kalemi ya da fason işi seçin.');
export type FazlaSorgusu = z.input<typeof fazlaSorgusu>;
export type FazlaHedefi = z.output<typeof fazlaSorgusu>;

// Fazlayı oluşturan hareketler, en yenisi üstte. `engel` belgenin neden düzeltilemediğidir; düzeltilebiliyorsa null.
export const fazlaHareketi = z.object({
  anahtar: z.string(), tur: z.enum(['teslim', 'bildirim']), belgeNo: z.string().nullable(), malKabulId: z.number().int().nullable(),
  miktar: ondalikMetinSemasi, birim: z.string(), zaman: zamanSemasi, kisiAd: z.string().nullable(), engel: z.string().nullable(),
});
export type FazlaHareketi = z.output<typeof fazlaHareketi>;
export const fazlaAyrintisiCevabi = z.object({
  belgeNo: z.string().nullable(), kalemAdi: z.string().nullable(), firmaAd: z.string().nullable(),
  // Fazla kalmadıysa null (arada düzeltilmiştir).
  ozet: fazlaOzeti.nullable(),
  hareketler: z.array(fazlaHareketi),
  // Kişinin gördüğü açık bildirimler; "Fazla doğru" bunları taşır ki arada eklenen bildirim görülmeden kabul edilmesin.
  bildirimIdler: z.array(z.number().int()),
});
export type FazlaAyrintisiCevabi = z.output<typeof fazlaAyrintisiCevabi>;

export const fazlaDogruGovdesi = z.object({
  siparisSatirId: kimlik.optional(), isEmriId: kimlik.optional(),
  fazla: ondalikMetinSemasi.nullable(), bildirimIdler: z.array(kimlik).max(500),
  aciklama: z.string().trim().max(500).optional(),
}).refine((g) => (g.siparisSatirId === undefined) !== (g.isEmriId === undefined), 'Sipariş kalemi ya da fason işi seçin.');
export type FazlaDogruGovdesi = z.input<typeof fazlaDogruGovdesi>;
export type FazlaDogruKomutu = z.output<typeof fazlaDogruGovdesi>;

// Karttan çevrilen miktar ve sipariş ayrı ayrı yuvarlanır (10 x 3,3333 kg, sipariş 33,33 kg); bir stok biriminin yüzde birinden küçük fark
// gelen parçadan değil yuvarlamadandır. Dönen, siparişin birimindeki paydır (dört basamak ölçekli).
export const FAZLA_BASAMAGI = 4;
export function yuvarlamaPayi(miktar: string, stokMiktari: string): bigint {
  const stok = olcekle(stokMiktari, 3);
  return stok <= 0n ? 0n : (olcekle(miktar, FAZLA_BASAMAGI) * 10n) / stok;
}
