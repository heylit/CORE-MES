import { z } from 'zod';

// Denetim Hazırlığı prototipi TMI içinde değiştirilmeden çalışır. Prototip verisini belge deposunda tutar (koleksiyon ve belge
// yolları); çerçevedeki köprü prototipin depo çağrılarını bu uçlara çevirir. Belge gövdesi prototipin biçimidir ve TMI'de
// yorumlanmaz: olduğu gibi saklanır, olduğu gibi döner.

// Yol parçası: prototiplerin ürettiği kimlikler (harf, rakam, alt çizgi, tire) ve kodlanmış yerel depo anahtarları.
export const YOL_PARCASI = /^[A-Za-z0-9_.:@~+%-]{1,128}$/;
export const AZAMI_YOL = 512;
// Bir sorgunun en çok döndürdüğü belge (prototiplerin sözleşmesiyle aynı sınır).
export const AZAMI_SINIR = 1000;
// JSON gövdesi 1 MB'ı aşamaz (sunucu gövde sınırı); ek dosyası base64 ile bu sınırın altında kalmalıdır.
export const AZAMI_EK_BAYT = 700 * 1024;
export const FILTRE_ISLECLERI = ['==', '!=', '<', '<=', '>', '>=', 'in', 'not-in', 'array-contains'] as const;

const parcalar = (yol: string): string[] => yol.split('/');
const yolMetni = z.string().min(1).max(AZAMI_YOL).refine((y) => parcalar(y).every((p) => YOL_PARCASI.test(p)), 'Geçersiz yol.');

// Tek sayıda parça koleksiyon, çift sayıda parça belgedir.
export const koleksiyonYolu = yolMetni.refine((y) => parcalar(y).length % 2 === 1, 'Koleksiyon yolu tek sayıda parçadır.');
export const belgeYolu = yolMetni.refine((y) => parcalar(y).length % 2 === 0, 'Belge yolu çift sayıda parçadır.');

const veriSemasi = z.record(z.string(), z.unknown());

export const filtreSemasi = z.object({ alan: z.string().min(1).max(200), islec: z.enum(FILTRE_ISLECLERI), deger: z.unknown() });
export const siraSemasi = z.object({ alan: z.string().min(1).max(200), yon: z.enum(['asc', 'desc']) });

// Sorgu koşulu GET parametresinde JSON metnidir.
const jsonMetni = <T extends z.ZodTypeAny>(sema: T) => z.string().max(8000).transform((metin, ctx) => {
  try {
    return JSON.parse(metin) as unknown;
  } catch {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Geçersiz JSON.' });
    return z.NEVER;
  }
}).pipe(sema);

export const sorguParametresi = z.object({
  koleksiyon: koleksiyonYolu,
  filtreler: jsonMetni(z.array(filtreSemasi).max(10)).optional(),
  sira: jsonMetni(siraSemasi).optional(),
  sinir: z.coerce.number<number>().int().min(1).max(AZAMI_SINIR).optional(),
});
export const belgeParametresi = z.object({ yol: belgeYolu });

export const belgeSemasi = z.object({
  yol: z.string(),
  kimlik: z.string(),
  veri: veriSemasi,
  surum: z.number().int(),
});
export const sorguCevabi = z.object({ belgeler: z.array(belgeSemasi), damga: z.number().int() });
export const belgeCevabi = z.object({ belge: belgeSemasi.nullable(), damga: z.number().int() });

export const YAZMA_KIPLERI = ['tam', 'birlestir'] as const;
export const yazGovdesi = z.object({
  yol: belgeYolu,
  veri: veriSemasi,
  // tam: belgenin tamamını yazar (yoksa açar); birlestir: var olan belgeye iç içe birleştirir (yoksa 404).
  kip: z.enum(YAZMA_KIPLERI),
  // Verilirse yazma yalnız belge bu sürümdeyse olur (null: belge hiç yoksa). Verilmezse son yazan kazanır.
  beklenenSurum: z.number().int().nullable().optional(),
});
export const silGovdesi = z.object({ yol: belgeYolu });
export const silCevabi = z.object({ silindi: z.boolean(), damga: z.number().int() });

export const kilitGovdesi = z.object({
  yol: belgeYolu,
  sahip: z.string().min(1).max(200),
  sureMs: z.number().int().min(1).max(600_000).prefault(30_000),
  veri: veriSemasi.optional(),
});
export const kilitCevabi = z.object({
  alindi: z.boolean(),
  surum: z.number().int().nullable(),
  bitis: z.string().nullable(),
});

export const damgaCevabi = z.object({ damga: z.number().int() });

export const kisiSemasi = z.object({ id: z.number().int(), ad: z.string() });
export const benCevabi = z.object({
  kisi: kisiSemasi,
  // Eski denetim kaydına yazma ve onu yönetme; kayıt salt okunurdur (4881 D2c).
  yazabilir: z.boolean(),
  yonetici: z.boolean(),
  // İç denetim, soru listeleri ve belge denetimlerine yazma.
  denetimYazabilir: z.boolean(),
  // Prototipin boş depoda açılması için gereken başlangıç belgeleri eksikse true (yönetici kurar).
  kurulumGerekli: z.boolean(),
});
export const kisilerCevabi = z.object({ kisiler: z.array(kisiSemasi) });
export const kurulumCevabi = z.object({ kurulan: z.number().int() });

export const ekKimligi = z.string().regex(/^[0-9a-f]{32}$/, 'Geçersiz ek kimliği.');
export const ekParametresi = z.object({ id: ekKimligi });
export const ekYukleGovdesi = z.object({
  ad: z.string().trim().min(1).max(200),
  tur: z.string().regex(/^[a-z]+\/[a-z0-9.+-]+$/, 'Geçersiz dosya türü.'),
  veri: z.string().min(1).max(Math.ceil(AZAMI_EK_BAYT / 3) * 4),
});
export const ekCevabi = z.object({ id: ekKimligi, ad: z.string(), tur: z.string(), boyut: z.number().int() });
export const ekIcerikCevabi = ekCevabi.extend({ veri: z.string() });

export type Belge = z.output<typeof belgeSemasi>;
export type Filtre = z.output<typeof filtreSemasi>;
export type Sira = z.output<typeof siraSemasi>;
export type SorguCevabi = z.output<typeof sorguCevabi>;
export type BelgeCevabi = z.output<typeof belgeCevabi>;
export type BenCevabi = z.output<typeof benCevabi>;
export type KisilerCevabi = z.output<typeof kisilerCevabi>;
export type KilitCevabi = z.output<typeof kilitCevabi>;
export type EkCevabi = z.output<typeof ekCevabi>;
export type EkIcerikCevabi = z.output<typeof ekIcerikCevabi>;
export type YazGovdesi = z.output<typeof yazGovdesi>;

// 329 a: ölçü aletlerinin tek kaynağı Kalibrasyon modülüdür; prototipin kalibrasyon sekmesindeki cihaz listesi (`kal.devs`) buradan
// salt okunur gelir. Alanlar prototipin cihaz kaydıdır; Kalibrasyon'da karşılığı olmayanlar (marka, seri, çözünürlük, sorumlu,
// laboratuvar, kabul) hiç gönderilmez. `per` ay cinsindendir (gün / 30, yuvarlanmaz); durum `last` ve `nx` ile hesaplanır.
export const olcuAletiSemasi = z.object({
  id: z.string(),
  no: z.string(),
  ad: z.string(),
  yer: z.string(),
  aralik: z.string(),
  periyotGun: z.number().int(),
  per: z.number(),
  last: z.string(),
  nx: z.string(),
  st: z.enum(['aktif', 'disi']),
  res: z.enum(['', 'uygun', 'red']),
  cert: z.string(),
  hist: z.array(z.object({ date: z.string(), res: z.enum(['uygun', 'red']), lab: z.string(), cert: z.string(), note: z.string() })),
});
export const olcuAletleriCevabi = z.object({ aletler: z.array(olcuAletiSemasi) });
export type OlcuAletleriCevabi = z.output<typeof olcuAletleriCevabi>;

// Eksikler (4881): "denetçi bugün gelse ne eksik" listesi. Satırlar kayıtlardan okunur; elle işaretlenen alan yoktur. Bir satır birden
// çok belgenin maddesini karşılayabilir.
export const DENETIM_BELGELERI = ['iso9001', 'as9100', 'iso27001', 'eydep'] as const;
export type DenetimBelgesi = (typeof DENETIM_BELGELERI)[number];
// okunamadi: kaynak hata verdi, durum bilinmiyor; gorulemiyor: konu programda tutulmuyor ya da hiç kaydı yok, elle bakılır.
export const EKSIK_DURUMLARI = ['eksik', 'okunamadi', 'yaklasan', 'gorulemiyor', 'tamam'] as const;
export type EksikDurumu = (typeof EKSIK_DURUMLARI)[number];
export const AZAMI_EKSIK_KAYDI = 5;

export const eksikSatiri = z.object({
  anahtar: z.string(),
  durum: z.enum(EKSIK_DURUMLARI),
  // Madde: ISO belgelerinde madde numarası, EYDEP'te alan adı. Belgenin bütününe ait satırda null.
  maddeler: z.array(z.object({ belge: z.enum(DENETIM_BELGELERI), madde: z.string().nullable() })).min(1),
  metin: z.string(),
  aciklama: z.string().nullable(),
  sorumlu: z.string().nullable(),
  // En acil kayıtlar (en çok AZAMI_EKSIK_KAYDI); kalanı `fazla`. Kaynağı görme yetkisi olmayana boş gelir. Sayfası kapalı kişide `yol` null.
  kayitlar: z.array(z.object({ ad: z.string(), aciklama: z.string(), yol: z.string().nullable() })).max(AZAMI_EKSIK_KAYDI),
  fazla: z.number().int().min(0),
  sayfa: z.object({ ad: z.string(), yol: z.string() }).nullable(),
});
export const eksiklerCevabi = z.object({
  bugun: z.string(),
  // Sıradaki belge denetimi takvimden; girilmemişse null.
  belgeler: z.array(z.object({ belge: z.enum(DENETIM_BELGELERI), denetim: z.object({ tarih: z.string(), tur: z.string(), kalanGun: z.number().int() }).nullable() })),
  satirlar: z.array(eksikSatiri),
});
export type EksikSatiri = z.output<typeof eksikSatiri>;
export type EksiklerCevabi = z.output<typeof eksiklerCevabi>;
