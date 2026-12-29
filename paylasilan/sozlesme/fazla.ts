import { z } from 'zod';
import { olcekle, ondalikMetinSemasi } from '../ondalik.ts';
import { tarihSemasi, zamanSemasi } from '../zaman.ts';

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

// Fasona gönderilebilenden (önceki adımın sağlamı, ilk adımda emrin adedi) fazla giden. Onay, kişinin aşımı bilerek yazdığı geçiştir.
export const fasonGidisFazlasi = z.object({
  gonderilebilir: z.number().int(), giden: z.number().int(), fazla: z.number().int().positive(), onay: z.object({ kisiAd: z.string().nullable(), zaman: zamanSemasi }).nullable(),
});
export type FasonGidisFazlasi = z.output<typeof fasonGidisFazlasi>;

const kimlik = z.coerce.number<number>().int().min(1).max(2147483647);
// `adim`: üretim emrinin fason adımı siparişe bağlı dönüşlerin bildirimini de gösterir; verilmezse yalnız siparişsiz dönüşlerinki.
const adim = z.literal('evet').optional();
export const fazlaSorgusu = z.object({ siparisSatirId: kimlik.optional(), isEmriId: kimlik.optional(), adim })
  .refine((g) => (g.siparisSatirId === undefined) !== (g.isEmriId === undefined), 'Sipariş kalemi ya da fason işi seçin.');
export type FazlaSorgusu = z.input<typeof fazlaSorgusu>;
export type FazlaHedefi = z.output<typeof fazlaSorgusu>;

// Satış siparişi kalemi: istenen satırın adedi, gerçekleşen sevke alınan toplamdır; karşılığı sevkiyat modülündedir.
export const satisFazlaSorgusu = z.object({ satisSatirId: kimlik });
export type SatisFazlaSorgusu = z.input<typeof satisFazlaSorgusu>;

// Fazlayı oluşturan hareketler, en yenisi üstte. İade, kalite kararıyla tedarikçiye giden ve teslimden düşen miktardır (artı yazılır). `engel` belgenin neden düzeltilemediğidir; düzeltilebiliyorsa null.
export const fazlaHareketi = z.object({
  anahtar: z.string(), tur: z.enum(['teslim', 'iade', 'bildirim', 'sevk']), belgeNo: z.string().nullable(), malKabulId: z.number().int().nullable(),
  miktar: ondalikMetinSemasi, birim: z.string(), zaman: zamanSemasi, kisiAd: z.string().nullable(), engel: z.string().nullable(),
  // Yalnız sevkte: işinin günü ve durumu (işsizse null; bizimArac: işsiz ama taşıma bizde), ürünün emri ve bağlı olduğu teslim ("1/2").
  sevk: z.object({
    is: z.object({ id: z.number().int(), tarih: tarihSemasi, durum: z.enum(['havuzda', 'planlandi', 'yolda', 'tamamlandi']) }).nullable(),
    cikti: z.boolean(), emirNo: z.string().nullable(), teslim: z.string().nullable(), bizimArac: z.boolean().optional(),
  }).optional(),
});
export type FazlaHareketi = z.output<typeof fazlaHareketi>;
export const fazlaAyrintisiCevabi = z.object({
  belgeNo: z.string().nullable(), kalemAdi: z.string().nullable(), firmaAd: z.string().nullable(),
  // Fazla kalmadıysa null (arada düzeltilmiştir).
  ozet: fazlaOzeti.nullable(),
  hareketler: z.array(fazlaHareketi),
  // Teslim takvimli satış kaleminde fazla teslim başına ölçülür: toplam aşılmadan bir teslim aşılabilir. Yalnız aşan teslimler.
  teslimler: z.array(z.object({ teslim: z.string(), istenen: ondalikMetinSemasi, gerceklesen: ondalikMetinSemasi, fazla: ondalikMetinSemasi })).optional(),
  // Kişinin gördüğü açık bildirimler (satışta sayılan sevk kalemleri); "Fazla doğru" bunları taşır ki arada eklenen görülmeden kabul edilmesin.
  bildirimIdler: z.array(z.number().int()),
});
export type FazlaAyrintisiCevabi = z.output<typeof fazlaAyrintisiCevabi>;

export const fazlaDogruGovdesi = z.object({
  siparisSatirId: kimlik.optional(), isEmriId: kimlik.optional(), adim,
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
export const satisFazlaDogruGovdesi = z.object({
  satisSatirId: kimlik, fazla: ondalikMetinSemasi.nullable(), bildirimIdler: z.array(kimlik).max(500), aciklama: z.string().trim().max(500).optional(),
});
export type SatisFazlaDogruGovdesi = z.input<typeof satisFazlaDogruGovdesi>;
export type SatisFazlaDogruKomutu = z.output<typeof satisFazlaDogruGovdesi>;
