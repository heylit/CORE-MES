import { z } from 'zod';
import { tarihSemasi, zamanSemasi } from '../zaman.ts';
import { ELLE_ENGELLERI } from './kural-gecisi-sabitleri.ts';

// 4248 E1: Üretim akışında web'den saatle üretim girişi ve girişin nedenle düzeltilmesi (madde 3 a, 4 a).
// 4275: elle girişte başlat ve bitir yoktur: adım başlamamışsa giriş onu başlatır, toplam sayım adıma giren adede ulaşınca adım biter.
// E1b: satırdaki Düzelt bir sayım satırının (terminal ya da elle) adedini nedenle değiştirir; fark düzeltme sayımı olarak yazılır.

const TAM_SAYI_UST = 2147483647;
const KIMLIK = z.number().int().positive().max(TAM_SAYI_UST);
const ADET = z.number().int('Adet tam sayı olmalı.').nonnegative('Adet eksi olamaz.').max(TAM_SAYI_UST);
export const ELLE_NEDEN_EN_COK = 500;
const adli = z.object({ id: KIMLIK, ad: z.string() });

// 4275: başlangıç ve bitiş ayrı ayrı boş, yalnız tarih (GGGG-AA-GG, tesis günü) ya da tarih ve saat olabilir.
const ELLE_ZAMANI = z.union([zamanSemasi, tarihSemasi]).nullable().prefault(null);

export const elleHareketGovdesi = z.object({
  isEmriId: KIMLIK,
  baslangic: ELLE_ZAMANI,
  bitis: ELLE_ZAMANI,
  saglam: ADET,
  hurda: ADET,
  hurdaNedeniId: KIMLIK.nullable(),
  operatorId: KIMLIK,
  makineId: KIMLIK.nullable(),
  not: z.string().trim().max(ELLE_NEDEN_EN_COK).nullable(),
  // 4275 (kart madde 6): Uyarıyla geç'li engeller onaysız istekte 409 `elleEngelleri` listesiyle döner; liste onaylanınca istek
  // bununla (yeni istek kimliğiyle, Risk e5) yeniden gönderilir.
  engelOnayi: z.boolean().default(false),
}).strict();

// 409 ayrıntısı: girişin Uyarıyla geçeceği engeller (kod ELLE_ENGELLERI'nden).
export const elleEngelleriAyrintisi = z.object({
  elleEngelleri: z.array(z.object({ kod: z.enum(ELLE_ENGELLERI), metin: z.string() })).min(1),
});
export type ElleEngelleriAyrintisi = z.output<typeof elleEngelleriAyrintisi>;

export const elleHareketCevabi = z.object({ hareketId: z.number().int(), uyari: z.string().nullable() });

// 4394: emrin adedi (partide partinin) ve sipariş satırı (yalnız sipariş okuyabilene; siparişsiz emirde ve yetkisizde null; miktar sipariş biriminde);
// adımın girenı (elle girişin aşım sınırı) ve girileni (sağlam + karar bekleyen + hurda). Kalan = giren - girilen.
// Tablodaki taslak satırın seçenekleri, giriş yetkisiyle tek okumada: açık emirler ve yalnız elle girilebilir adımları (başlamamış,
// istasyonlu, fason olmayan; 4394 D3: bitmemiş fason ve dış kontrol adımı da, türüyle) ve makineleri, etkin kişiler (üreten) ve etkin hurda nedenleri. Kişi ve neden listesi için ayrı okuma yetkisi istenmez.
export const elleHareketSecenekleriCevabi = z.object({
  emirler: z.array(z.object({
    id: KIMLIK, no: z.string(), parca: z.string().nullable(), adet: z.number().int(),
    siparis: z.object({ no: z.string(), satirNo: z.number().int(), adet: z.string() }).nullable(),
    // makineler: adımın istasyonundaki etkin makineler, kodlarıyla (aynı adlı makineler kodla ayrılır, 4278); makineId adımın atanmış
    // makinesi (yoksa null, sunucu seçer).
    // operatorIdleri: operatorler listesinden adımın istasyonunun iş merkezinde çalışabilenler (kişi iş merkezi kısıtı, 4270).
    adimlar: z.array(z.object({
      id: KIMLIK, opNo: z.number().int(), ad: z.string(), makineId: KIMLIK.nullable(), makineler: z.array(adli.extend({ kod: z.string() })), operatorIdleri: z.array(KIMLIK),
      giren: z.number().int(), girilen: z.number().int(),
      // 4394 D3: fason ve dış kontrol adımı da listelenir; elle sayılmaz (komut 409), satır işini gösterir. fason: yalnız fason adımda.
      tur: z.enum(['uretim', 'fason', 'dis-kontrol']),
      // 5526: bizdeki kaynağında muayene; sayılmaz, kararı Kalite Merkezi'ndedir.
      muayene: z.literal(true).optional(),
      fason: z.object({ gonderilebilir: z.number().int(), gonderilen: z.number().int(), donen: z.number().int() }).nullable(),
      // 4668 D1: fason adımın firması (seçilmemişse id null) ve adım için verilmiş siparişin tedarikçisi (fiyatsız;
      // kayıtsız tedarikçide firmaId null, ad teklifteki). Fason olmayan adımda null.
      fasonFirma: z.object({
        id: KIMLIK.nullable(), ad: z.string().nullable(),
        siparis: z.object({ no: z.string().nullable(), firmaId: KIMLIK.nullable(), tedarikciAdi: z.string().nullable() }).nullable(),
      }).nullable(),
    })),
  })),
  // operatorler: üretim yapan kişiler (Arkon operatörü); 4270.
  operatorler: z.array(adli),
  hurdaNedenleri: z.array(adli),
});

// Düzeltilen sayım satırının yeni adedi (satırın türünde: sağlam ya da hurda). Hurda satırında neden verilmezse satırın etkin nedeni kalır.
export const elleDuzeltmeGovdesi = z.object({
  sayimId: KIMLIK,
  adet: ADET,
  hurdaNedeniId: KIMLIK.nullable(),
  neden: z.string().trim().min(1, 'Düzeltme nedeni zorunlu.').max(ELLE_NEDEN_EN_COK),
  // 4401 D1: Nötrle satırı sıfırlar (adet 0); işaret, zaten sıfır olan satırın yeniden nötrlenmesini ayrı iletiyle reddettirir.
  notr: z.literal(true).optional(),
}).strict().refine((g) => g.notr !== true || g.adet === 0, { message: 'Nötrlemede adet 0 olur.', path: ['adet'] });
// 4401 D2: Kaydı düzelt. Yanlış emir, adım, kişi, makine ya da saatle girilmiş sayım satırı tek işlemde nötrlenir (madde 1 yolu) ve
// doğru bilgiyle elle giriş yazılır (bugünkü elle giriş kuralları). Biri yazılamazsa hiçbiri yazılmaz. Yeni girişin adedi satırın türündedir.
export const elleYenidenYazGovdesi = z.object({
  sayimId: KIMLIK,
  neden: z.string().trim().min(1, 'Düzeltme nedeni zorunlu.').max(ELLE_NEDEN_EN_COK),
  yeni: elleHareketGovdesi.extend({ uretimEmriId: KIMLIK }),
}).strict();
export type ElleYenidenYazGirdisi = z.output<typeof elleYenidenYazGovdesi>;
export type ElleYenidenYazGovdesi = z.input<typeof elleYenidenYazGovdesi>;

export const elleDuzeltmeParametresi = z.object({ sayimId: z.coerce.number().pipe(KIMLIK) });

// Düzelt basılınca satırın etkin adedi (önceki düzeltmelerden sonra) ve düzeltilip düzeltilemeyeceği; engel varsa nedeni.
export const elleDuzeltmeBilgisiCevabi = z.object({
  sayimId: KIMLIK,
  emirId: KIMLIK,
  tur: z.enum(['saglam', 'hurda']),
  adet: z.number().int(),
  hurdaNedeniId: KIMLIK.nullable(),
  engel: z.string().nullable(),
  // 4401 D1: engel kapanış onayıysa ekran "Kapanışı geri aç" bağlantısını gösterir.
  kapanisKilitli: z.boolean(),
  // 4401 D2: Kaydı düzelt penceresinin önceki değerleri: satırın adımı, kişisi, makinesi; elle girişin aralığı (terminal ve saatsiz
  // sayımda başlangıç boş, bitiş sayım anı).
  kayit: z.object({
    isEmriId: KIMLIK.nullable(), operatorId: KIMLIK, makineId: KIMLIK.nullable(), baslangic: z.string().nullable(), bitis: z.string().nullable(),
  }),
  hurdaNedenleri: z.array(adli),
});

export type ElleHareketSecenekleri = z.output<typeof elleHareketSecenekleriCevabi>;
export type ElleHareketGirdisi = z.output<typeof elleHareketGovdesi>;
export type ElleHareketGovdesi = z.input<typeof elleHareketGovdesi>;
export type ElleHareketCevabi = z.output<typeof elleHareketCevabi>;
export type ElleDuzeltmeGirdisi = z.output<typeof elleDuzeltmeGovdesi>;
export type ElleDuzeltmeGovdesi = z.input<typeof elleDuzeltmeGovdesi>;
export type ElleDuzeltmeBilgisi = z.output<typeof elleDuzeltmeBilgisiCevabi>;
