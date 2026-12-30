import { YERLESIMLER, YERLESIM_ADLARI, type Yerlesim } from '../etiket-sabitleri.ts';
import { z } from 'zod';
import { kayitIziSemasi } from '../kayit-izi.ts';
import { KARO_TURLERI, PIKTOGRAM_ADLARI } from '../etiket-piktogramlari.ts';
import { OZEL_OLCU_SINIRI } from '../etiket-sabitleri.ts';

// Etiket yazıcısının dili sunucuda üretilir; istemci yalnız önizlemeyi çizer ve komut dosyasını indirir.
export const YAZICI_DILLERI = ['zpl', 'pplb'] as const;
export type YaziciDili = (typeof YAZICI_DILLERI)[number];
export const YAZICI_DILI_ADLARI: Record<YaziciDili, string> = { zpl: 'Zebra (ZPL)', pplb: 'Argox (PPLB)' };
export const DOSYA_UZANTILARI: Record<YaziciDili, string> = { zpl: 'zpl', pplb: 'prn' };

export const COZUNURLUKLER = [203, 300] as const;
export type Cozunurluk = (typeof COZUNURLUKLER)[number];

export const SABLON_TURLERI = ['konum', 'raf', 'malzeme', 'lot', 'refakat', 'istasyon', 'kalite-durum', 'hatali-parca', 'sevk-koli', 'teslim', 'deneme'] as const;
export type SablonTuru = (typeof SABLON_TURLERI)[number];
// 4595 a: mal kabul, kalite ve teslim etiketleri tek ortak "Malzeme etiketi"dir (köşede tür); MLZ yalnız raf/kutu tanıtır.
export const SABLON_TURU_ADLARI: Record<SablonTuru, string> = {
  konum: 'Yer', raf: 'Raf', malzeme: 'Malzeme kodu etiketi', lot: 'Malzeme etiketi · mal kabul', refakat: 'Refakat kartı', istasyon: 'Yer · teslim yeri', 'kalite-durum': 'Malzeme etiketi · kalite', 'hatali-parca': 'Hatalı parça', 'sevk-koli': 'Sevk kolisi', teslim: 'Malzeme etiketi · teslim', deneme: 'Yazıcı denemesi',
};

export const EN_COK_ADET = 500;

// Gerçek kayıttan basılan etiketin kaynağı. Stok ekranı seçili konumları adresle gönderir: /etiket-merkezi?tur=konum&id=1,2,3
// "mal-kabul" o kabulden açılan bütün lotları lot şablonuyla basar; "raf" Fabrika Haritası'ndaki raftır (#116).
// refakat-partisi: stoktaki refakat kartı (emir + lot, kart #127), refakat şablonuyla basılır. Emirden lotsuz kart basılmaz (Soru 587 a).
// kalite-durum: stokun bakiye satırı (kalite durumu satırdadır, 1286 a); hatali-parca: Üretim Emirleri'nin hatalı parça kaydı (1285 a);
// sevk-koli: Sevkiyat'ın müşteriye giden kalemi (1287 a).
// uretim-etiketi (4570): teslimsiz üretim etiketi; teslim şablonuyla basılır.
// acilis-satiri (4596): açılış sayımının palet satırı; malzeme etiketiyle (lot şablonu) basılır, köşede SAYIM ve palet sırası.
// malzeme-karti (4706): üretim lotunun kartı; kimlik lotun kart kaydıdır, teslim şablonuyla (malzeme etiketi) basılır.
export const KAYIT_TURLERI = ['konum', 'raf', 'lot', 'istasyon', 'refakat-partisi', 'malzeme', 'mal-kabul', 'kalite-durum', 'hatali-parca', 'sevk-koli', 'teslim', 'uretim-etiketi', 'acilis-satiri', 'malzeme-karti'] as const;
export type KayitTuru = (typeof KAYIT_TURLERI)[number];
export const EN_COK_KAYIT = 200;
const kayitId = z.number().int().positive().max(2147483647);
// Sevk kolisinde kalem başına koli sayısı ve koli içi adet elle girilir (giden ambalaj kaydı yok); her koli n/N ile ayrı etikettir.
// Yalnız sevk-koli seçiminde geçerlidir (sunucu denetler).
export const koliSemasi = z.object({
  sayi: z.number().int().min(1, 'Koli sayısı en az 1 olur.').max(EN_COK_ADET, `Koli sayısı en çok ${EN_COK_ADET} olur.`),
  ici: z.number().positive('Koli içi adet sıfırdan büyük olur.').max(1e9).nullable(),
});
export type Koli = z.infer<typeof koliSemasi>;
export const kayitSecimiSemasi = z.object({
  tur: z.enum(KAYIT_TURLERI),
  idler: z.array(kayitId).min(1, 'En az bir kayıt seçilir.').max(EN_COK_KAYIT, `En çok ${EN_COK_KAYIT} kayıt seçilir.`),
  koli: koliSemasi.optional(),
});
export type KayitSecimi = z.infer<typeof kayitSecimiSemasi>;

// Yerleşimin iki tarafta aynı olması gereken ölçüleri: satır aralığı yazı yüksekliğine oran, kod kenar boşluğu modül sayısı.
export const SATIR_ARALIGI = 1.2 as const;
export const KOD_KENAR_MODUL = 2 as const;

// Ölçüler milimetredir; yazıcı noktasına sunucu çevirir.
// kosul: verilirse öğe yalnız o alanın değeri varken basılır (alan başlığı değeri olmayan satırda kalmaz; red çerçevesi yalnız redde).
// ters: siyah zemin üstüne beyaz yazı. mono: elle yazılacak kod eşit aralıklı yazıyla çizilir (önizleme ve vektör baskı; yazıcının
// yerleşik yazısı değişmez). simge: alanın değeri "<karo>:<piktogram>" (etiket-piktogramlari.ts), "=" ile sabit.
const mm = z.number().nonnegative();
const kosul = z.string().optional();
const metinOgesi = z.object({
  tur: z.literal('metin'), x: mm, y: mm, genislik: mm, yukseklik: mm,
  yaziMm: z.number().positive(), kalin: z.boolean(), alan: z.string(), ters: z.boolean().optional(), mono: z.boolean().optional(), kosul,
  // Yazı kutunun ortasına basılır (4602: raf numarası); yoksa sola yaslıdır.
  ortala: z.boolean().optional(),
  // Yazı kutunun sağ kenarına yaslanır (4706: malzeme kartının lot numarası).
  saga: z.boolean().optional(),
});
// Kod simgesi varsayılan DataMatrix'tir; QR yalnız açıkça istenirse (yazıcı denemesi) çizilir.
export const KOD_SIMGELERI = ['dm', 'qr'] as const;
export type KodSimgesi = (typeof KOD_SIMGELERI)[number];
const kodOgesi = z.object({ tur: z.literal('kod'), x: mm, y: mm, boyut: mm, alan: z.string(), simge: z.enum(KOD_SIMGELERI).optional() });
const kutuOgesi = z.object({ tur: z.literal('kutu'), x: mm, y: mm, genislik: mm, yukseklik: mm, kalinlik: mm, kosul });
const simgeOgesi = z.object({ tur: z.literal('simge'), x: mm, y: mm, boyut: mm, alan: z.string(), kosul });
export const sablonOgesiSemasi = z.discriminatedUnion('tur', [metinOgesi, kodOgesi, kutuOgesi, simgeOgesi]);
export type SablonOgesi = z.infer<typeof sablonOgesiSemasi>;

// KURGU 3.8: bir etiket türünün birden çok yerleşimi olur. Şerit hazır şablonun kendisidir (anahtarı değişmez); öteki yerleşimler
// `<şerit anahtarı>-<yerleşim>` anahtarıyla gelir. Kodun içeriği hepsinde aynıdır, yalnız basılı yazı ve kodun yeri değişir.
export { YERLESIMLER, YERLESIM_ADLARI, type Yerlesim };
export const sablonSemasi = z.object({
  anahtar: z.string(),
  ad: z.string(),
  tur: z.enum(SABLON_TURLERI),
  genislik: mm,
  yukseklik: mm,
  ogeler: z.array(sablonOgesiSemasi),
  // Yoksa şeritdir. `taban` aynı tasarımın şerit anahtarıdır (yerleşim seçicisi bununla gruplar); `uyari` bu yerleşimde yazıdan düşen satırları söyler.
  yerlesim: z.enum(YERLESIMLER).optional(),
  taban: z.string().optional(),
  uyari: z.string().optional(),
});
export type Sablon = z.infer<typeof sablonSemasi>;

// 3306 a: listede genislik ve yukseklik etkin (varsayılan) ölçüdür, ad da o ölçüyü yazar; tasarım kodun ölçüsüdür. Değişmemiş
// şablonda ikisi aynıdır ve degisiklik null'dır.
export const sablonListesiOgesi = sablonSemasi.extend({
  yerlesim: z.enum(YERLESIMLER),
  taban: z.string(),
  // Etiket türünün varsayılan yerleşimi bu şablonsa true (Etiket Merkezi > Şablonlar > Varsayılan yap; yoksa şerit).
  varsayilan: z.boolean(),
  tasarim: z.object({ genislik: mm, yukseklik: mm }),
  // Kayıtlı varsayılan ölçü bu çizimde okunmuyorsa odur; etiket tasarım ölçüsüyle basılır.
  okunmayanOlcu: z.object({ genislik: mm, yukseklik: mm }).optional(),
  degisiklik: z.object({ kisi: z.string().nullable(), zaman: z.string() }).nullable(),
});
export type SablonListesiOgesi = z.infer<typeof sablonListesiOgesi>;

export const sablonlarCevabi = z.object({
  sablonlar: z.array(sablonListesiOgesi),
  // Tür başına etikete basılabilen alanlar ve adları (tasarım ve önizleme aynı listeyi kullanır).
  alanlar: z.partialRecord(z.enum(SABLON_TURLERI), z.array(z.object({ anahtar: z.string(), ad: z.string() }))),
  // Seçim listeleri sunucudan gelir: istemci sözleşmeden yalnız tip alır.
  secenekler: z.object({
    diller: z.array(z.object({ deger: z.enum(YAZICI_DILLERI), ad: z.string() })),
    cozunurlukler: z.array(z.number().int()),
    enCokAdet: z.number().int(),
    turAdlari: z.partialRecord(z.enum(SABLON_TURLERI), z.string()),
  }),
});
export type SablonlarCevabi = z.infer<typeof sablonlarCevabi>;

export const sablonParametresi = z.object({ anahtar: z.string().regex(/^[a-z0-9-]{1,40}$/, 'Şablon anahtarı geçersiz.') });

// Standart dışı rulo: etiket hazır şablonun tasarımıyla basılır, içerik girilen ölçüye orantılı ölçeklenip ortalanır.
// Sınır mm'dir; okunurluk (QR karesi, yazı boyu) ölçeğe göre sunucuda ayrıca denetlenir.
const olcuSayisi = (ad: string, enCok: number) => z.number()
  .min(OZEL_OLCU_SINIRI.enAz, `${ad} ${OZEL_OLCU_SINIRI.enAz} ile ${enCok} mm arasında olur.`)
  .max(enCok, `${ad} ${OZEL_OLCU_SINIRI.enAz} ile ${enCok} mm arasında olur.`)
  .refine((d) => Math.round(d * 10) === d * 10, `${ad} en çok bir ondalıkla yazılır.`);
export const olcuSemasi = z.object({ genislik: olcuSayisi('En', OZEL_OLCU_SINIRI.enCokEn), yukseklik: olcuSayisi('Boy', OZEL_OLCU_SINIRI.enCokBoy) });
export type OzelOlcu = z.infer<typeof olcuSemasi>;

// Varsayılan ölçü komutu: null tasarım ölçüsüne döndürür.
export const sablonOlcusuGovdesi = z.object({ olcu: olcuSemasi.nullable() });
export type SablonOlcusuGovdesi = z.output<typeof sablonOlcusuGovdesi>;

const ciktiSorgusuTemeli = z.object({
  dil: z.enum(YAZICI_DILLERI),
  dpi: z.coerce.number<number>().pipe(z.union([z.literal(203), z.literal(300)])),
  adet: z.coerce.number<number>().int().min(1, 'Adet en az 1 olur.').max(EN_COK_ADET, `Adet en çok ${EN_COK_ADET} olur.`).prefault(1),
  sade: z.enum(['true', 'false']).optional().transform((d) => d === 'true'),
  // En ve boy birlikte gelir; ikisi de yoksa şablonun varsayılan ölçüsü (3306 a).
  en: z.coerce.number<number>().optional(),
  boy: z.coerce.number<number>().optional(),
});
function olcuyaCevir<T extends { en?: number | undefined; boy?: number | undefined }>({ en, boy, ...geri }: T, c: z.RefinementCtx): Omit<T, 'en' | 'boy'> & { olcu?: OzelOlcu } {
  if (en === undefined && boy === undefined) return geri;
  const sonuc = olcuSemasi.safeParse({ genislik: en, yukseklik: boy });
  if (!sonuc.success) {
    c.addIssue({ code: z.ZodIssueCode.custom, message: sonuc.error.issues[0]?.message ?? 'Etiket ölçüsü geçersiz.', path: ['en'] });
    return z.NEVER;
  }
  return { ...geri, olcu: sonuc.data };
}
export const ciktiSorgusu = ciktiSorgusuTemeli.transform(olcuyaCevir);
export type CiktiSecenekleri = z.output<typeof ciktiSorgusu>;

// Kimlikler adreste virgülle ayrılır; yinelenen kimlik bir kez basılır.
export const kayitCiktiSorgusu = ciktiSorgusuTemeli.extend({
  tur: z.enum(KAYIT_TURLERI),
  id: z.string().max(4000).transform((d, c) => {
    const parcalar = d.split(',').map((p) => p.trim()).filter((p) => p !== '');
    const idler = [...new Set(parcalar.map(Number))];
    const sonuc = kayitSecimiSemasi.shape.idler.safeParse(idler);
    if (!sonuc.success || parcalar.some((p) => !/^[0-9]+$/.test(p))) {
      c.addIssue({ code: z.ZodIssueCode.custom, message: 'Kayıt kimlikleri virgülle ayrılmış sayılar olmalı (en çok 200).' });
      return z.NEVER;
    }
    return sonuc.data;
  }),
  koliSayisi: z.coerce.number<number>().int().min(1, 'Koli sayısı en az 1 olur.').max(EN_COK_ADET, `Koli sayısı en çok ${EN_COK_ADET} olur.`).optional(),
  koliIci: z.coerce.number<number>().positive('Koli içi adet sıfırdan büyük olur.').max(1e9).optional(),
}).transform(olcuyaCevir);
export type KayitCiktiSecenekleri = z.output<typeof kayitCiktiSorgusu>;

// Etiket sayfasındaki raf seçimi (#116): Fabrika Haritası'nın kullanımdaki rafları; bölüm kodu rafın gözlerinden gelir.
export const raflarCevabi = z.object({
  raflar: z.array(z.object({ id: z.number().int(), kod: z.string(), ad: z.string(), salonKodu: z.string().nullable() })),
});
export type RaflarCevabi = z.infer<typeof raflarCevabi>;

// Önizleme, yazıcıya gidenle aynı yerleşimden çıkar: metin satırlara bölünmüş, kod kare matrisiyle gelir.
export const onizlemeOgesiSemasi = z.discriminatedUnion('tur', [
  z.object({ tur: z.literal('metin'), x: mm, y: mm, genislik: mm, yaziMm: z.number(), kalin: z.boolean(), satirlar: z.array(z.string()), ters: z.boolean().optional(), mono: z.boolean().optional() }),
  z.object({ tur: z.literal('kod'), x: mm, y: mm, boyut: mm, veri: z.string(), simge: z.enum(KOD_SIMGELERI), kareler: z.array(z.array(z.boolean())) }),
  z.object({ tur: z.literal('kutu'), x: mm, y: mm, genislik: mm, yukseklik: mm, kalinlik: mm }),
  z.object({ tur: z.literal('simge'), x: mm, y: mm, boyut: mm, ad: z.enum(PIKTOGRAM_ADLARI), karo: z.enum(KARO_TURLERI) }),
]);
export type OnizlemeOgesi = z.infer<typeof onizlemeOgesiSemasi>;

// Özel ölçüde basılan etiketin tasarım ölçüsü, ölçeği, okunurluk uyarıları ve bu tasarımın okunur kaldığı en küçük ölçü.
export const ozelOlcuBilgisi = z.object({
  tasarim: z.object({ genislik: mm, yukseklik: mm }),
  olcek: z.number().positive(),
  uyarilar: z.array(z.string()),
  enKucuk: z.object({ genislik: mm, yukseklik: mm }),
});
export type OzelOlcuBilgisi = z.infer<typeof ozelOlcuBilgisi>;

export const ciktiCevabi = z.object({
  sablon: z.object({ anahtar: z.string(), ad: z.string(), genislik: mm, yukseklik: mm }),
  dil: z.enum(YAZICI_DILLERI),
  dpi: z.number().int(),
  adet: z.number().int(),
  dosyaAdi: z.string(),
  komut: z.string(),
  onizleme: z.array(onizlemeOgesiSemasi),
  ozelOlcu: ozelOlcuBilgisi.nullable(),
  // İlk etiketin kodunda boyuna sığmadığı için yazılamayan alanlar ("YER KPY"); veri kaybıdır, basım ekranı kırmızı bantla söyler. Yoksa null.
  kodEksik: z.string().nullable().optional(),
});
export type CiktiCevabi = z.infer<typeof ciktiCevabi>;

// Komut bulunan her kayıt için bir etiket (her biri `adet` kez) taşır; önizleme ilk kayıttır. Bulunamayan kimlik basılmaz, `eksikler`de döner.
export const kayitCiktiCevabi = ciktiCevabi.extend({
  kayitlar: z.array(z.object({ id: z.number().int(), baslik: z.string() })),
  eksikler: z.array(z.number().int()),
});
export type KayitCiktiCevabi = z.infer<typeof kayitCiktiCevabi>;

// Yazıcı tanımı. "ag": sunucu yazıcının kurum içi adresine (TCP 9100) doğrudan gönderir; "dosya": komut dosyası indirilir.
// Bu bilgisayara takılı yazıcıya tarayıcıdan vektörel yazdırma yazıcı tanımı istemez (yazdirGovdesi).
export const BAGLANTI_TURLERI = ['ag', 'dosya'] as const;
export type BaglantiTuru = (typeof BAGLANTI_TURLERI)[number];
export const YAZICI_KAPISI = 9100;

export const yaziciSemasi = z.object({
  id: z.number().int(),
  ad: z.string(),
  dil: z.enum(YAZICI_DILLERI),
  dpi: z.number().int(),
  baglanti: z.enum(BAGLANTI_TURLERI),
  adres: z.string().nullable(),
  sade: z.boolean(),
  aktif: z.boolean(),
  surum: z.number().int(),
  iz: kayitIziSemasi.optional(),
});
export type Yazici = z.infer<typeof yaziciSemasi>;

// Doğrudan baskının açık olup olmadığı ve kapalıysa nedeni (adres ya da değer taşımaz).
export const dogrudanBaskiSemasi = z.object({ acik: z.boolean(), neden: z.string().nullable() });
export type DogrudanBaski = z.infer<typeof dogrudanBaskiSemasi>;

export const yazicilarCevabi = z.object({ yazicilar: z.array(yaziciSemasi), dogrudanBaski: dogrudanBaskiSemasi, usbBaski: z.boolean() });
export type YazicilarCevabi = z.infer<typeof yazicilarCevabi>;

const yaziciAlanlari = z.object({
  ad: z.string().trim().min(1, 'Ad zorunlu.').max(80, 'Ad en çok 80 karakter olur.'),
  dil: z.enum(YAZICI_DILLERI),
  dpi: z.union([z.literal(203), z.literal(300)]),
  baglanti: z.enum(BAGLANTI_TURLERI),
  adres: z.string().trim().max(45).nullable().prefault(null),
  sade: z.boolean().prefault(false),
});
export const yaziciAcGovdesi = yaziciAlanlari;
export type YaziciAcGovdesi = z.output<typeof yaziciAcGovdesi>;
export const yaziciGuncelleGovdesi = yaziciAlanlari.extend({ aktif: z.boolean(), surum: z.number().int().min(1).max(2147483647) });
export type YaziciGuncelleGovdesi = z.output<typeof yaziciGuncelleGovdesi>;
export const yaziciParametresi = z.object({ id: z.coerce.number<number>().int().positive().max(2147483647) });

export const basGovdesi = z.object({
  yaziciId: z.number().int().positive().max(2147483647),
  adet: z.number().int().min(1, 'Adet en az 1 olur.').max(EN_COK_ADET, `Adet en çok ${EN_COK_ADET} olur.`),
  // Verilmezse örnek değerli deneme etiketi basılır.
  kayit: kayitSecimiSemasi.optional(),
  // Verilmezse şablonun varsayılan ölçüsü (3306 a), o da yoksa tasarım ölçüsü.
  olcu: olcuSemasi.optional(),
  // 4871: kayıt az önce basıldıysa hiçbiri basılmaz, 409 ONAY_GEREKLI döner (ayrıntısı azOnceAyrintisi). Verilmezse sorulmadan basılır.
  azOnceSor: z.boolean().optional(),
});
// Son bu kadar dakikada basılmış kayıt "az önce basıldı" sayılır.
export const AZ_ONCE_DAKIKA = 10;
export const azOnceAyrintisi = z.object({
  azOnce: z.array(z.object({ id: z.number().int(), baslik: z.string(), zaman: z.string(), kisi: z.string().nullable(), yazici: z.string().nullable() })),
});
export type AzOnceAyrintisi = z.infer<typeof azOnceAyrintisi>;
// Seçilip basılamayan kayıt: numarası (bilinmiyorsa null) ve nedeni ("iptal edildi", "başka lota birleşti", "bulunamadı").
// hataliKaydiId: lot hatalı parçanındır; basılacak kâğıt bu kaydın hatalı parça etiketidir (5346).
export const basilmayanSemasi = z.object({ id: z.number().int(), baslik: z.string().nullable(), neden: z.string(), hataliKaydiId: z.number().int().optional() });
export type Basilmayan = z.infer<typeof basilmayanSemasi>;
// Seçilenlerin hiçbiri basılamıyorsa hatanın ayrıntısı.
export interface BasilmayanAyrintisi { basilmayanlar: Basilmayan[] }
export type BasGovdesi = z.output<typeof basGovdesi>;
// etiketSayisi: yazıcıya giden kâğıt sayısı.
export const basCevabi = z.object({ baskiId: z.number().int(), sonuc: z.enum(['gonderildi', 'hata']), ileti: z.string().nullable(), etiketSayisi: z.number().int().optional(), basilmayanlar: z.array(basilmayanSemasi).optional() });
export type BasCevabi = z.infer<typeof basCevabi>;

// Dosya yazıcısına (USB ya da Windows yazıcısı) komut dosyası iner; indirme de baskı defterine "indirildi" diye yazılır.
export const indirGovdesi = basGovdesi;
export const indirCevabi = z.object({ baskiId: z.number().int(), dosyaAdi: z.string(), komut: z.string(), etiketSayisi: z.number().int().optional(), basilmayanlar: z.array(basilmayanSemasi).optional() });
export type IndirCevabi = z.infer<typeof indirCevabi>;

// Tarayıcıdan vektörel yazdırma (kart 2904): etiket gerçek mm ölçüsünde SVG sayfası olarak Windows sürücüsüyle basılır, yazıcı seçimi
// Windows'tadır. Sunucu yazıcıya bağlanmaz; her etiketin yerleşimini verir ve deftere "yazdirildi" yazar (tarayıcı baskının yapıldığını
// bildirmez: satır yazdırma penceresinin açıldığını gösterir).
export const yazdirGovdesi = basGovdesi.omit({ yaziciId: true });
export type YazdirGovdesi = z.output<typeof yazdirGovdesi>;
export const yazdirCevabi = z.object({
  baskiId: z.number().int(),
  // Özel ölçüde genişlik ve yükseklik basılan ölçüdür (sayfa ölçüsü).
  sablon: z.object({ anahtar: z.string(), ad: z.string(), genislik: mm, yukseklik: mm }),
  adet: z.number().int(),
  // Basılacak her etiketin öğeleri (sevk kolisinde her koli ayrı); her biri `adet` sayfa basılır.
  sayfalar: z.array(z.array(onizlemeOgesiSemasi)),
  kayitlar: z.array(z.object({ id: z.number().int(), baslik: z.string() })).nullable(),
  eksikler: z.array(z.number().int()),
  basilmayanlar: z.array(basilmayanSemasi).optional(),
});
export type YazdirCevabi = z.infer<typeof yazdirCevabi>;

export const BASKI_DUSUM_NEDENLERI = ['usb-hatasi', 'cikmadi'] as const;
export type BaskiDusumNedeni = (typeof BASKI_DUSUM_NEDENLERI)[number];

export const BASKI_SONUCLARI = ['gonderildi', 'hata', 'indirildi', 'yazdirildi'] as const;
export type BaskiSonucu = (typeof BASKI_SONUCLARI)[number];

export const baskiSemasi = z.object({
  id: z.number().int(),
  zaman: z.string(),
  // Tarayıcıdan yazdırmada yazıcı tanımı yoktur (null).
  yazici: z.string().nullable(),
  sablonAnahtar: z.string(),
  adet: z.number().int(),
  kisi: z.string().nullable(),
  sonuc: z.enum(BASKI_SONUCLARI),
  hata: z.string().nullable(),
  // Deneme etiketinde 0; gerçek kayıttan basılan etikette kayıt sayısı.
  kayitSayisi: z.number().int(),
  // "Çıkmadı" işareti (3598): baskı basılmış sayılmaz, kayıt Basılacaklar'a döner. Neden: 'usb-hatasi' kendiliğinden, 'cikmadi' kişi.
  dusum: z.enum(BASKI_DUSUM_NEDENLERI).nullable(),
  // Yeniden basma adresi için kayıt türü ve kimlikleri; deneme ve eski emir düzeyli refakat satırında tür null'dır.
  kayitTuru: z.enum(KAYIT_TURLERI).nullable(),
  kayitIdler: z.array(z.number().int()),
  // 4603: kayıtların numaraları (lot no, raf kodu); ilk üçü tabloda, kalanı "+n".
  kayitBasliklari: z.array(z.string()).optional(),
  // "Çıkmadı" yalnız başarılı sayılan, kayıtlı ve Basılacaklar penceresindeki (BEKLEYEN_GUN) baskıda işaretlenebilir.
  isaretlenebilir: z.boolean(),
});
// "Çıkmadı" işareti basma kararıdır (2223-4 a): basan işaretler. Yineleme ikinci satır açmaz.
export const cikmadiGovdesi = z.object({ neden: z.enum(BASKI_DUSUM_NEDENLERI) }).strict();
export const cikmadiCevabi = z.object({ baskiId: z.number().int(), dusum: z.enum(BASKI_DUSUM_NEDENLERI), kayitSayisi: z.number().int() });
export const baskiParametresi = z.object({ id: z.coerce.number<number>().int().positive().max(2147483647) });
export type CikmadiGovdesi = z.infer<typeof cikmadiGovdesi>;
export type CikmadiCevabi = z.infer<typeof cikmadiCevabi>;

export const baskilarCevabi = z.object({ baskilar: z.array(baskiSemasi) });
export type BaskilarCevabi = z.infer<typeof baskilarCevabi>;

// Etiket listesi (kart #1292, 1288): bütün etiket türleri, basılabilenler ve yapılacaklar. Satırlar etiket_merkezi_etiket_turu'ndan gelir.
// disaridakiYol: bugün Etiket Merkezi dışında basıldığı ekran; taşınınca boşalır.
export const ETIKET_DURUMLARI = ['hazir', 'ilk-tur', 'ikinci-tur'] as const;
export type EtiketDurumu = (typeof ETIKET_DURUMLARI)[number];
export const etiketTuruSemasi = z.object({
  kod: z.string(),
  ad: z.string(),
  sahipModul: z.string(),
  tetik: z.string(),
  alanlar: z.string(),
  sablonTuru: z.enum(SABLON_TURLERI).nullable(),
  kayitTurleri: z.array(z.enum(KAYIT_TURLERI)),
  durum: z.enum(ETIKET_DURUMLARI),
  disaridakiYol: z.string().nullable(),
  // Hazır türün kodda duran şablonları; yapılacak türde boş.
  sablonlar: z.array(z.object({ anahtar: z.string(), ad: z.string() })),
});
export const etiketlerCevabi = z.object({ etiketler: z.array(etiketTuruSemasi) });
export type EtiketTuru = z.infer<typeof etiketTuruSemasi>;
export type EtiketlerCevabi = z.infer<typeof etiketlerCevabi>;

// Bekleyen etiketler (2223-1 a): görevden doğan ve henüz basılmamış etiketler kaynak kayıtlardan türetilir; tablo yoktur.
// Kayıt seçimi Etiket Merkezi adresidir: /etiket-merkezi?tur=<tur>&id=<id>. Son basımdan sonra değişen kayıt yeniden bekler.
// 4652 D2: teslimsiz üretim etiketi (4570) de basılana kadar bekler.
export const BEKLEYEN_TURLERI = ['mal-kabul', 'kalite-durum', 'refakat-partisi', 'hatali-parca', 'teslim', 'uretim-etiketi', 'malzeme-karti'] as const satisfies readonly (typeof KAYIT_TURLERI)[number][];
export const bekleyenSemasi = z.object({
  tur: z.enum(BEKLEYEN_TURLERI),
  id: z.number().int(),
  baslik: z.string(),
  ayrinti: z.string(),
  // Kaydın açıldığı ya da durumunun değiştiği an; liste bu zamana göre yeniden eskiye sıralanır.
  zaman: z.string(),
  // Kayıt basılınca çıkacak etiket sayısı (mal kabulde bütün lotların etiketi, refakat kartında kopyalar).
  etiketSayisi: z.number().int(),
});
export const bekleyenlerCevabi = z.object({ gun: z.number().int(), bekleyenler: z.array(bekleyenSemasi) });
export type Bekleyen = z.infer<typeof bekleyenSemasi>;
export type BekleyenlerCevabi = z.infer<typeof bekleyenlerCevabi>;

// Basılmayacak işareti (2223-4 a): seçili bekleyenler listeden düşer; kayıt yeniden değişirse yeniden bekler.
export const atlaGovdesi = z.object({
  tur: z.enum(BEKLEYEN_TURLERI),
  idler: z.array(z.number().int().min(1).max(2147483647)).min(1).max(EN_COK_KAYIT),
}).strict();
export const atlaCevabi = z.object({ atlanan: z.number().int() });
export type AtlaGovdesi = z.infer<typeof atlaGovdesi>;
export type AtlaCevabi = z.infer<typeof atlaCevabi>;

// 4871: tek arama ve okutma kutusu. Okutmak basmaz, yalnız bulur; birden çok tür uyarsa hepsi listelenir. Kayıt yoksa neden yazılıdır.
export const BUL_SINIRI = 8;
export const bulSorgusu = z.object({ q: z.string().trim().min(2, 'En az iki harf ya da rakam yazın.').max(300) });
export const bulunanSemasi = z.object({
  tur: z.enum(KAYIT_TURLERI), id: z.number().int(), baslik: z.string(), ayrinti: z.string(),
  // Basılmış sayılan son basım; yoksa null.
  basim: z.string().nullable(),
});
export const bulCevabi = z.object({ kayitlar: z.array(bulunanSemasi), neden: z.string().nullable() });
export type Bulunan = z.infer<typeof bulunanSemasi>;
export type BulCevabi = z.infer<typeof bulCevabi>;

// 5353: Seçerek bas. Türün etiketi basılabilen kayıtları; liste bir baskının sınırı kadardır (EN_COK_KAYIT), kalanı toplam gösterir.
export const SECILEBILIR_TURLER = ['raf', 'konum', 'istasyon', 'malzeme', 'lot', 'malzeme-karti', 'hatali-parca', 'sevk-koli'] as const satisfies readonly KayitTuru[];
export type SecilebilirTur = (typeof SECILEBILIR_TURLER)[number];
export const secimSorgusu = z.object({
  tur: z.enum(SECILEBILIR_TURLER),
  q: z.string().trim().max(300).optional(),
  grup: z.string().trim().min(1).max(200).optional(),
  basilmamis: z.enum(['true', 'false']).optional().transform((d) => d === 'true'),
});
export type SecimSorgusu = z.output<typeof secimSorgusu>;
// basim: basılmış sayılan son basım; yoksa null. grup: kaydın bölümü, deposu, iş merkezi, malzeme türü, durduğu yer, kararı ya da müşterisi. engel: etiketi basılamıyorsa nedeni.
export const secimKaydiSemasi = z.object({ id: z.number().int(), baslik: z.string(), ayrinti: z.string(), grup: z.string().nullable(), basim: z.string().nullable(), engel: z.string().nullable() });
// gruplar türün bütün kayıtlarındandır: süzgeç boş dönse de başka grup seçilebilir.
export const secimListesiCevabi = z.object({ satirlar: z.array(secimKaydiSemasi), toplam: z.number().int(), gruplar: z.array(z.string()) });
export type SecimKaydi = z.infer<typeof secimKaydiSemasi>;
export type SecimListesiCevabi = z.infer<typeof secimListesiCevabi>;
