import { z } from 'zod';
import { BELGE_CC_EN_COK, BELGE_GONDERIM_METIN_EN_UZUN, BELGE_KONU_EN_UZUN } from './belge-eposta-sabitleri.ts';
import { belgeGonderimSatiri } from './bildirim-belge-epostasi.ts';

// 4425 E5: satın alma belgesinin (Teklif Talep Formu, Satınalma Sipariş Emri) sunucuda üretilen PDF'i. İstemci yalnız tür, talep,
// firma ve gördüğü sürümü yollar (Risk k1); içerik kayıttan okunur.
export const SATIN_ALMA_BELGE_TURLERI = ['teklif-talebi', 'siparis-emri'] as const;
export const satinAlmaBelgesiParametresi = z.object({ id: z.guid(), tur: z.enum(SATIN_ALMA_BELGE_TURLERI) });
// 4551: panelde değişen form metinleri. Verilmeyen alan ayardan (son tarih teklif isteğinden) gelir.
const taslakMetni = (enCok: number, ad: string) => z.string().max(enCok, `${ad} en çok ${String(enCok)} karakter olabilir.`).optional();
export const teklifFormuTaslagi = z.object({
  sonTarih: z.union([z.iso.date(), z.literal('')]).optional(),
  giris: taslakMetni(1000, 'Giriş metni'),
  kapanis: taslakMetni(1000, 'Kapanış metni'),
  alt: taslakMetni(200, 'Alt not'),
  genelSartlar: z.array(z.string().max(300, 'Şart en çok 300 karakter olabilir.')).max(10, 'En çok 10 şart yazılır.').optional(),
});
export type TeklifFormuTaslagi = z.output<typeof teklifFormuTaslagi>;
export type TeklifFormuMetinleri = Required<TeklifFormuTaslagi>;
// 4551 a: panelin kaydı. null alan ayardaki metne döner (talepte boş kalır). sonTarih firmalı formda o firmanın teklif isteğine,
// genel formda talebin genel form tarihine yazılır. formSurum: talepteki form kaydının sürümü (kayıt yoksa null).
export const teklifFormuKaydetGovdesi = z.object({
  firmaId: z.number().int().positive().max(2147483647).nullable(),
  formSurum: z.number().int().positive().max(2147483647).nullable(),
  sonTarih: z.union([z.iso.date(), z.null()]).optional(),
  giris: z.string().max(1000, 'Giriş metni en çok 1000 karakter olabilir.').nullable(),
  kapanis: z.string().max(1000, 'Kapanış metni en çok 1000 karakter olabilir.').nullable(),
  alt: z.string().max(200, 'Alt not en çok 200 karakter olabilir.').nullable(),
  genelSartlar: z.array(z.string().trim().min(1).max(300, 'Şart en çok 300 karakter olabilir.')).max(10, 'En çok 10 şart yazılır.').nullable(),
});
export type TeklifFormuKaydetYazimi = z.output<typeof teklifFormuKaydetGovdesi>;
export const teklifFormuKaydiCevabi = z.object({ formSurum: z.number().int() });

export const satinAlmaBelgesiSorgusu = z.object({
  // 4532: verilmezse firmasız genel Teklif Talep Formu (Sipariş Emri firmasız istenirse sunucu reddeder).
  firmaId: z.coerce.number<number>().int().positive().max(2147483647).optional(),
  // Verilirse talebin sürümü bu olmalı (pencere açıldıktan sonra değişen kayıt eski belgeyle gitmesin); yoksa güncel hâl.
  surum: z.coerce.number<number>().int().nonnegative().max(2147483647).optional(),
  // 4441 referans 2b: Sipariş Emri'nin arkasına Formlar'daki şartname eklensin mi (sipariş başına seçilir); verilmezse eklenir.
  sartname: z.enum(['evet', 'hayir']).optional(),
  // 4551: Teklif Talep Formu'nun yandaki panelde yazılan hâli (JSON); verilmezse ayardaki metin ve teklif isteğinin son günü.
  taslak: z.string().max(12000).transform((m, c) => {
    try { return JSON.parse(m) as unknown; } catch { c.addIssue({ code: 'custom', message: 'Form taslağı okunamadı.' }); return z.NEVER; }
  }).pipe(teklifFormuTaslagi).optional(),
});


// 4441 D8: belgenin kâğıdı (PDF'i çizen modelin kendisi). Pencere kâğıdı tarayıcıda aynı çiziciyle ve aynı yazı tipiyle SVG olarak
// çizer; ekrandaki kâğıt indirilen ve e-postayla giden PDF'in aynısıdır. Logo ayrı gelir (data URL); yoksa null.
// Kâğıt modeli çizicinin salt okunur tipleriyle aynı biçimde.
const dizi = <T extends z.ZodType>(t: T) => z.array(t).readonly();
const metinParcasi = z.object({ metin: z.string(), kalin: z.boolean().optional() });
const ikili = z.tuple([z.string(), z.string()]).readonly();
const kutuOgesi = z.discriminatedUnion('tur', [
  z.object({ tur: z.literal('ad'), metin: z.string() }),
  z.object({ tur: z.literal('satir'), metin: z.string(), soluk: z.boolean().optional() }),
  z.object({ tur: z.literal('bilgi'), satirlar: dizi(ikili) }),
  z.object({ tur: z.literal('form'), satirlar: dizi(z.object({ etiket: z.string(), para: dizi(z.string()).optional() })) }),
  z.object({ tur: z.literal('liste'), maddeler: dizi(z.string()), numarali: z.boolean() }),
  z.object({ tur: z.literal('paragraf'), parcalar: dizi(metinParcasi), boyut: z.number().optional() }),
  z.object({ tur: z.literal('zaman'), satirlar: dizi(ikili) }),
  z.object({ tur: z.literal('cerceve'), yukseklik: z.number(), etiket: z.string().optional() }),
  z.object({ tur: z.literal('bosluk'), yukseklik: z.number() }),
]);
const kagitKutusu = z.object({ baslik: z.string(), baslikEk: z.string().optional(), ogeler: dizi(kutuOgesi), enAz: z.number().optional() });
const formBlogu = z.discriminatedUnion('tur', [
  z.object({ tur: z.literal('kutular'), kutular: dizi(kagitKutusu), aralik: z.number().optional() }),
  z.object({ tur: z.literal('paragraf'), parcalar: dizi(metinParcasi), baslik: z.string().optional(), devamBasligi: z.string().optional(), aralik: z.number().optional() }),
  z.object({ tur: z.literal('not'), metin: z.string() }),
]);
const formKagidi = z.object({
  belgeAdi: z.string(), baslik: z.string(),
  bant: z.object({ dokNo: z.string(), revTarihi: z.string(), revNo: z.string(), gizlilik: z.string(), uyari: z.string() }),
  kunye: dizi(ikili), giris: dizi(formBlogu),
  sutunlar: dizi(z.object({ baslik: z.string(), genislik: z.number(), hiza: z.enum(['sol', 'orta', 'sag']).optional(), dolacak: z.boolean().optional() })),
  satirlar: dizi(z.object({
    hucreler: dizi(z.union([z.string(), z.object({ ad: z.string(), kod: z.string().optional(), ek: dizi(z.string()).optional() })])),
    kalin: dizi(z.number().int()).optional(),
  })),
  toplamEtiketSutunu: z.number().int(),
  toplamlar: dizi(z.object({ etiket: z.string(), degerler: dizi(z.string()), vurgu: z.boolean().optional() })),
  tabloAlti: z.string().optional(), alt: dizi(formBlogu), devamAlt: z.string(),
});
export const satinAlmaBelgesiKagidiCevabi = z.object({
  kagit: formKagidi,
  // 4581: Sipariş Emri'nin arkasındaki şartname formu (Formlar'da metni yazılmışsa); yoksa null. Seçimden bağımsız gelir, pencere gösterir.
  sartname: formKagidi.nullable().optional(),
  logo: z.string().nullable(),
  // 4551: Teklif Talep Formu'nda kâğıda basılan metinler (panel bunlarla dolar); Sipariş Emri'nde yok.
  metinler: z.object({ sonTarih: z.string(), giris: z.string(), kapanis: z.string(), alt: z.string(), genelSartlar: z.array(z.string()) }).optional(),
  // 4551 a: ayardaki metinler (panel "Ayardaki metne dön" ve kayıtta ayarla aynı alanı boş bırakmak için) ve talepteki kaydın sürümü.
  ayarMetinleri: z.object({ giris: z.string(), kapanis: z.string(), alt: z.string(), genelSartlar: z.array(z.string()) }).optional(),
  formSurum: z.number().int().nullable().optional(),
});
export type SatinAlmaBelgesiKagidiCevabi = z.output<typeof satinAlmaBelgesiKagidiCevabi>;

// --- E6: belge e-postası (gönderim penceresi) -----------------------------------------------------------------------------------
// Kime pencerede yazılır (4452); gövdede yoksa sunucu firma kartından çözer. Ekler kaynağıyla gelir; içerik istemciden gelmez
// (yüklenen dosya önce `dosya` modülüne yüklenir, burada yalnız özeti).
const ozet = z.string().regex(/^[0-9a-f]{64}$/);
const ekBilgisi = z.object({ ozet, ad: z.string(), boyut: z.number().int().nonnegative() });
export const belgeEpostasiSorgusu = z.object({ firmaId: z.coerce.number<number>().int().positive().max(2147483647) });
export const belgeEpostasiHazirligiCevabi = z.object({
  acik: z.boolean(),
  // Gönderilemiyorsa nedeni (özellik kapalı, hesap yok, firma adresi yok, sipariş yok); gönderilebiliyorsa null.
  engel: z.string().nullable(),
  hesapVar: z.boolean(),
  alanAdlari: z.array(z.string()),
  firma: z.string(),
  kime: z.string().nullable(),
  konu: z.string(),
  metin: z.string(),
  cc: z.array(z.string()),
  belge: z.object({ ad: z.string(), no: z.string(), boyut: z.number().int().nonnegative() }).nullable(),
  // Sipariş Emri'nde Formlar'a yüklenmiş şartname (belge boyutu onsuzdur; seçilirse PDF'in arkasına eklenir); yoksa ya da teklif formunda null.
  sartname: z.object({ ad: z.string(), sayfa: z.number().int().positive(), boyut: z.number().int().nonnegative() }).nullable().optional(),
  surum: z.number().int(),
  sablonEkleri: z.array(ekBilgisi),
  talepDosyalari: z.array(ekBilgisi),
});
export const belgeEpostasiGonderGovdesi = z.object({
  firmaId: z.number().int().positive().max(2147483647),
  surum: z.number().int().nonnegative().max(2147483647),
  // 4452: pencerede yazılan tek alıcı; verilmezse sunucu firma kartındaki adresi kullanır.
  kime: z.string().trim().min(1, 'Kime adresini yazın.').max(254).optional(),
  cc: z.array(z.string().trim().max(254)).max(BELGE_CC_EN_COK),
  konu: z.string().trim().min(1, 'Konuyu yazın.').max(BELGE_KONU_EN_UZUN),
  metin: z.string().max(BELGE_GONDERIM_METIN_EN_UZUN),
  sablonEkleri: z.array(ozet).max(5),
  talepDosyalari: z.array(ozet).max(20),
  yuklenenler: z.array(z.object({ ozet, ad: z.string().trim().min(1).max(200) }).strict()).max(10),
  // Sipariş Emri PDF'ine şartname eklensin mi; verilmezse eklenir (yüklüyse). Teklif formunda etkisiz.
  sartname: z.boolean().optional(),
}).strict();
export type BelgeEpostasiHazirligiCevabi = z.output<typeof belgeEpostasiHazirligiCevabi>;
export type BelgeEpostasiGonderGovdesi = z.input<typeof belgeEpostasiGonderGovdesi>;
export const belgeEpostasiGecmisiCevabi = z.object({ gonderimler: z.array(belgeGonderimSatiri) });
export type BelgeEpostasiGecmisiCevabi = z.output<typeof belgeEpostasiGecmisiCevabi>;
// Gönderilemezken "E-posta programında aç": aynı gövdeyle ekli taslak (.eml, base64). mailto ek taşıyamaz; taslak ekleriyle açılır.
export const belgeEpostasiTaslagiCevabi = z.object({ ad: z.string().min(1).max(255), veri: z.string() });
export type BelgeEpostasiTaslagiCevabi = z.output<typeof belgeEpostasiTaslagiCevabi>;
