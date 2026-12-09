import { z } from 'zod';
import { zamanSemasi } from '../zaman.ts';

// 4320 (B): parçaya bağlı "öğrenilen" notları. Not malzeme kartına bağlıdır; isteğe bağlı olarak yazıldığı emir ve OP'yi, yazıldığı andaki
// parça (çizim) revizyonunu taşır. Metin sonradan değişmez; kaldırma yumuşaktır (satır ve iz kalır).
export const DERS_KATEGORILERI = ['sure', 'fikstur', 'takim', 'olcu', 'malzeme', 'fason', 'diger'] as const;
export type DersKategorisi = (typeof DERS_KATEGORILERI)[number];
export const DERS_ETKILERI = ['bilgi', 'uygulanmali'] as const;
export type DersEtkisi = (typeof DERS_ETKILERI)[number];
export const DERS_METIN_EN_COK = 500;

// Okuma: emri okuyabilen herkes (ADIMLI_OKUMA_ISLEMLERI). Yazma: emir düzenleme ya da kalite kaydı girme. Kaldırma: yazan ya da yönetici.
export const DERS_YAZMA_ISLEMLERI = ['uretim-emirleri.duzenle', 'kalite-merkezi.yaz'] as const;

const TAM_SAYI_UST = 2147483647;
const KIMLIK = z.number().int().positive().max(TAM_SAYI_UST);

export const parcaOgrenilenleriSorgusu = z.object({ malzemeNo: z.coerce.number<number>().int().positive().max(TAM_SAYI_UST) });

export const dersSemasi = z.object({
  id: KIMLIK,
  malzemeNo: KIMLIK,
  emirId: KIMLIK.nullable(),
  emirNo: z.string().nullable(),
  opNo: z.number().int().positive().nullable(),
  kategori: z.enum(DERS_KATEGORILERI),
  metin: z.string(),
  etki: z.enum(DERS_ETKILERI),
  // Yazıldığı andaki parça revizyonu ("Rev B"); kartın çizimi yoksa null.
  revizyonKodu: z.string().nullable(),
  yazan: z.string(),
  zaman: zamanSemasi,
  // Oturumdaki kişi bu notu kaldırabilir mi (yazan ya da yönetici); ekran düğmeyi buna göre gösterir, sunucu yine denetler.
  kaldirabilir: z.boolean(),
});
export type Ders = z.output<typeof dersSemasi>;

// Parça geçmişi (A): aynı parçanın son bitmiş emirleri, hesaplanır, saklanmaz. Veri yoksa null; sıfır uydurulmaz.
export const PARCA_GECMISI_EN_COK = 20;
const dakika = z.number().nonnegative().nullable();
export const oncekiUretimSemasi = z.object({
  emirId: KIMLIK,
  emirNo: z.string(),
  bitis: zamanSemasi,
  adet: z.number().int().positive(),
  saglam: z.number().int().nullable(),
  // Hiç sayım yoksa (örneğin fasonla biten emir) hurda ve fire bilinmez: null.
  hurda: z.number().int().nullable(),
  fireYuzde: z.number().nullable(),
  // Plan: adımların ayar + birim süre x adet toplamı; gerçek: makine kullanım süreleri toplamı. Fason adım ikisine de girmez.
  planDk: dakika,
  gercekDk: dakika,
  oplar: z.array(z.object({ opNo: z.number().int().positive(), ad: z.string(), planDk: dakika, gercekDk: dakika })),
  hataliKayit: z.number().int().nonnegative(),
  sonDurum: z.string().nullable(),
});
export type OncekiUretim = z.output<typeof oncekiUretimSemasi>;

export const parcaOgrenilenleriCevabi = z.object({
  malzemeNo: KIMLIK,
  gecmis: z.array(oncekiUretimSemasi),
  dersler: z.array(dersSemasi),
  // Oturumdaki kişi not yazabilir mi; ekran "Öğrenilen ekle" düğmesini buna göre gösterir.
  yazabilir: z.boolean(),
});
export type ParcaOgrenilenleriCevabi = z.output<typeof parcaOgrenilenleriCevabi>;

// Yazma (D2): not parçaya yazılır; emir verilirse o emrin parçası olmalıdır ve not emrin parça revizyonunu taşır. Kişi ve zaman sunucudan.
export const dersYazGovdesi = z.object({
  malzemeNo: KIMLIK,
  emirId: KIMLIK.nullable(),
  opNo: z.number().int().positive().max(99999).nullable(),
  kategori: z.enum(DERS_KATEGORILERI),
  metin: z.string().trim().min(1, 'Öğrenileni yazın.').max(DERS_METIN_EN_COK),
  etki: z.enum(DERS_ETKILERI),
}).strict();
export type DersYazGovdesi = z.input<typeof dersYazGovdesi>;
export const dersParametresi = z.object({ id: z.coerce.number<number>().pipe(KIMLIK) });

// Emir şeridi (D3): emrin parçasının "uygulanmalı" notları ve bu emirde okundu onayı. Onaysız not emri durdurmaz (Uyarıyla geç); emir
// sayfasında uyarı olarak kalır, onay izi (kim, ne zaman) ders_onay tablosundadır.
export const DERS_ONAY_ISLEMLERI = ['uretim-emirleri.emir-ac', 'uretim-emirleri.rotasiz-ac', 'rota.emre-kopyala', 'uretim-emirleri.duzenle', 'kalite-merkezi.yaz'] as const;
// D4: terminalde notu okuyup onaylayan, o işi üreten operatördür.
export const DERS_TERMINAL_ISLEMI = 'terminal.uret';

export const dersSeridiCevabi = z.object({
  malzemeNo: KIMLIK.nullable(),
  bilgiSayisi: z.number().int().nonnegative(),
  uygulanmali: z.array(dersSemasi.extend({ onay: z.object({ kisi: z.string(), zaman: zamanSemasi }).nullable() })),
  onaylayabilir: z.boolean(),
});
export type DersSeridiCevabi = z.output<typeof dersSeridiCevabi>;
export const dersOnaylaGovdesi = z.object({ dersIdler: z.array(KIMLIK).min(1).max(100) }).strict();
export type DersOnaylaGovdesi = z.input<typeof dersOnaylaGovdesi>;
