import { z } from 'zod';
import { beklenenSurum, surumSemasi } from '../surum.ts';
import { zamanSemasi } from '../zaman.ts';
import { dosyaOzeti } from './dosya.ts';
import { KAYIT_TURU_SIRASI, type KayitTuru } from '../kayit-aramasi.ts';

// ---- 4016: Ortak Formlar ----
// Şirket formlarının tek şablon kütüphanesi. Başlık (kurum logosu, form adı, doküman no, rev no, rev tarihi, sayfa) ve imza bloğu
// her şablonda sabittir; şablon yalnız aradaki öğeleri tanımlar. Yayınlanan sürüm değişmez; kayıt hangi sürümle doldurulduysa onu anar.

import {
  ALAN_TIPLERI, BAGLI_KAYNAKLAR, BAGLI_TUR, FORM_EKI_TURLERI, GIZLILIK_DERECELERI, HESAP_ISLEMLERI, HESAP_KAYNAGI_EN_COK, IZGARA_ROLLERI, IZGARA_SATIR_EN_COK, IZGARA_SUTUN_EN_COK, KAGIT_BOYLARI, KAYIT_DURUMLARI, MADDE_CEVAPLARI, MADDE_EN_COK,
  OGE_EN_COK, OGE_TURLERI, OGE_YAZI_SINIRI, SABLON_DURUMLARI, SAYFA_YONLERI, SECENEK_EN_COK, SUTUN_EN_COK, SUTUN_TURLERI,
} from './formlar-sabitleri.ts';
import { izgaraHatasi } from './formlar-izgara.ts';

export { IZGARA_SATIR_EN_COK, IZGARA_SUTUN_EN_COK, MADDE_EN_COK, OGE_EN_COK, SECENEK_EN_COK, SUTUN_EN_COK } from './formlar-sabitleri.ts';
export { ALAN_TIPLERI, BAGLI_KAYNAKLAR, BAGLI_TUR, GIZLILIK_DERECELERI, KAYIT_DURUMLARI, MADDE_CEVAPLARI, OGE_TURLERI, SABLON_DURUMLARI, SAYFA_YONLERI, SUTUN_TURLERI };


const metin = (azami: number) => z.string().trim().min(1, 'Boş olamaz.').max(azami, `En çok ${azami} karakter.`);
const istege = (azami: number) => z.string().trim().max(azami, `En çok ${azami} karakter.`).nullish().transform((m) => (m ? m : null));
const anahtar = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Anahtar küçük harf, rakam ve tire.').max(40, 'En çok 40 karakter.');

// Öğe yalnız üstündeki bir öğe bu cevaplardan birini alınca görünür; bölüm başlığında bütün bölümü kapsar. Yoksa hep görünür.
const kosul = z.object({ oge: anahtar, degerler: z.array(metin(OGE_YAZI_SINIRI.secenek)).min(1, 'Koşulda en az bir cevap seçin.').max(SECENEK_EN_COK) }).nullish();
const ortak = { anahtar, baslik: metin(OGE_YAZI_SINIRI.baslik), ipucu: istege(OGE_YAZI_SINIRI.ipucu), kosul };
// 4102: yarım alan kâğıtta yanındaki yarım alanla aynı satıra oturur (iki sütunlu alan düzeni). Eski şablonlarda yoktur: yoksa tam satır.
const yarim = z.boolean().optional();

const alanOgesi = z.object({
  ...ortak,
  tur: z.literal('alan'),
  tip: z.enum(ALAN_TIPLERI),
  zorunlu: z.boolean().prefault(false),
  yarim,
  birim: istege(OGE_YAZI_SINIRI.birim),
  secenekler: z.array(metin(OGE_YAZI_SINIRI.secenek)).max(SECENEK_EN_COK, `En çok ${SECENEK_EN_COK} seçenek.`).prefault([]),
  // Hesaplanan sayı elle yazılmaz. Kaynak üstteki sayı alanı ya da tablonun adıyla seçilen sütunudur (sutun null: alanın kendisi).
  hesap: z.object({
    islem: z.enum(HESAP_ISLEMLERI),
    kaynaklar: z.array(z.object({ oge: anahtar, sutun: metin(OGE_YAZI_SINIRI.sutun).nullable() })).min(1, 'Hesaba girecek sayıları seçin.').max(HESAP_KAYNAGI_EN_COK, `Hesaba en çok ${HESAP_KAYNAGI_EN_COK} sayı girer.`),
  }).nullish(),
});
const bagliAlanOgesi = z.object({ ...ortak, tur: z.literal('bagli-alan'), kaynak: z.enum(BAGLI_KAYNAKLAR), zorunlu: z.boolean().prefault(false), yarim });
const kontrolMaddeleriOgesi = z.object({
  ...ortak,
  tur: z.literal('kontrol-maddeleri'),
  maddeler: z.array(metin(OGE_YAZI_SINIRI.madde)).min(1, 'En az bir madde.').max(MADDE_EN_COK, `En çok ${MADDE_EN_COK} madde.`),
  udVar: z.boolean().prefault(true),
});
const puanTablosuOgesi = z.object({
  ...ortak,
  tur: z.literal('puan-tablosu'),
  olcutler: z.array(z.object({ ad: metin(OGE_YAZI_SINIRI.olcut), agirlik: z.number().int().min(1).max(10) })).min(1).max(OGE_YAZI_SINIRI.olcutSayisi),
  olcek: z.number().int().min(3).max(10).prefault(5),
  esik: z.number().min(0).nullish().transform((e) => e ?? null),
});
const tabloOgesi = z.object({
  ...ortak,
  tur: z.literal('tablo'),
  sutunlar: z.array(z.object({ ad: metin(OGE_YAZI_SINIRI.sutun), tur: z.enum(SUTUN_TURLERI) })).min(1).max(SUTUN_EN_COK, `En çok ${SUTUN_EN_COK} sütun.`),
  satirEnCok: z.number().int().min(1).max(200).prefault(50),
  // Kâğıtta basılı satırlar: dolu hücre değişmez, boş hücre doldurulur. bosSatir kâğıttaki boş satır sayısıdır.
  sabitSatirlar: z.array(z.array(z.string().max(OGE_YAZI_SINIRI.hucre))).max(OGE_YAZI_SINIRI.basiliSatir, `En çok ${OGE_YAZI_SINIRI.basiliSatir} basılı satır.`).optional(),
  bosSatir: z.number().int().min(0).max(100).optional(),
}).refine((t) => (t.sabitSatirlar ?? []).every((s) => s.length === t.sutunlar.length), { message: 'Basılı satır sütun sayısına uymuyor.', path: ['sabitSatirlar'] })
  .refine((t) => (t.sabitSatirlar ?? []).length <= t.satirEnCok, { message: 'Basılı satır satır sınırını aşıyor.', path: ['sabitSatirlar'] });
const faaliyetTablosuOgesi = z.object({ ...ortak, tur: z.literal('faaliyet-tablosu') });
const sabitMetinOgesi = z.object({ ...ortak, tur: z.literal('sabit-metin'), metin: metin(OGE_YAZI_SINIRI.metin) });
const ekOgesi = z.object({ ...ortak, tur: z.literal('ek'), enCok: z.number().int().min(1).max(10).prefault(3), zorunlu: z.boolean().optional() });
// 4102: bölüm başlığı numaralıdır ("1.", "2."); ardındaki öğeler o bölümün içinde numaralanır ("1.1"). Cevap almaz.
const bolumBasligiOgesi = z.object({ ...ortak, tur: z.literal('bolum-basligi') });
// 4102: rol adlı imza kutuları (Hazırlayan, Kontrol eden, Onaylayan...); kâğıtta elle imzalanır, cevap almaz.
const imzaKutulariOgesi = z.object({ ...ortak, tur: z.literal('imza-kutulari'), roller: z.array(metin(OGE_YAZI_SINIRI.rol)).min(1, 'En az bir imza.').max(OGE_YAZI_SINIRI.rolSayisi, `En çok ${OGE_YAZI_SINIRI.rolSayisi} imza.`) });
// Birleşik hücreli ızgara. Listede olmayan yer tek hücrelik doldurulan alandır (formlar-izgara.ts).
const izgaraOgesi = z.object({
  ...ortak,
  tur: z.literal('izgara'),
  satir: z.number().int().min(1).max(IZGARA_SATIR_EN_COK),
  sutun: z.number().int().min(1).max(IZGARA_SUTUN_EN_COK),
  hucreler: z.array(z.object({
    s: z.number().int().min(0), k: z.number().int().min(0), ss: z.number().int().min(1).prefault(1), ks: z.number().int().min(1).prefault(1),
    rol: z.enum(IZGARA_ROLLERI), metin: istege(1000),
  })).max(IZGARA_SATIR_EN_COK * IZGARA_SUTUN_EN_COK),
}).superRefine((i, b) => { const hata = izgaraHatasi(i); if (hata !== null) b.addIssue({ code: 'custom', message: hata, path: ['hucreler'] }); });

export const ogeSemasi = z.discriminatedUnion('tur', [
  alanOgesi, bagliAlanOgesi, kontrolMaddeleriOgesi, puanTablosuOgesi, tabloOgesi, faaliyetTablosuOgesi, sabitMetinOgesi, ekOgesi,
  bolumBasligiOgesi, imzaKutulariOgesi, izgaraOgesi,
]);
export type Oge = z.output<typeof ogeSemasi>;
export type OgeTuru = Oge['tur'];

// Gizlilik derecesi kâğıt başlığına basılır; içerikle birlikte revizyona girer, doldurulan form kendi revizyonunun derecesini taşır.
// Eski şablonlarda yoktur: yoksa başlıkta satır çıkmaz.
export const sablonIcerigiSemasi = z.object({
  ogeler: z.array(ogeSemasi).max(OGE_EN_COK, `En çok ${OGE_EN_COK} öğe.`),
  gizlilik: z.enum(GIZLILIK_DERECELERI).nullish(),
  // Yoksa A4.
  kagit: z.enum(KAGIT_BOYLARI).optional(),
});
export type SablonIcerigi = z.output<typeof sablonIcerigiSemasi>;

// Rol listesi boşsa işlemi olan herkes doldurur ya da onaylar; doluysa yalnız o roller.
export const sablonBilgisiSemasi = z.object({
  kod: metin(40),
  ad: metin(120),
  // 4102: bölüm yönetilen listedendir; şablonun kategori yazısı bölüm adının kopyasıdır.
  kategoriId: z.number().int().positive(),
  yon: z.enum(SAYFA_YONLERI).prefault('dikey'),
  dolduranRoller: z.array(z.number().int().positive()).max(60).prefault([]),
  onaylayanRoller: z.array(z.number().int().positive()).max(60).prefault([]),
  // 4893: dolduran, onaylayabilen ve yönetici doldurulan formu her zaman okur; bunlar ancak genişletir. Boş liste kimseye açmaz.
  herkesGorur: z.boolean().prefault(false),
  gorenRoller: z.array(z.number().int().positive()).max(60).prefault([]),
  // Kişisel bilgi taşıyan form onaylayanı seçilmeden yayımlanmaz. Verilmezse formdaki değer kalır.
  kisisel: z.boolean().optional(),
});
// Hazır formun kâğıttaki revizyonu: ilk yayım bu no ve tarihle önerilir.
const asilRevizyon = { asilRevNo: z.string().nullable(), asilRevTarihi: z.iso.date().nullable() };

export const sablonKaydetGovdesi = z.object({
  bilgi: sablonBilgisiSemasi,
  icerik: sablonIcerigiSemasi,
  ...beklenenSurum,
});
// 4102-3: her yeni revizyon değişiklik özetiyle yayınlanır.
export const sablonYayinlaGovdesi = z.object({ revNo: metin(10), revTarihi: z.iso.date(), ozet: metin(500), ...beklenenSurum });

export const sablonOzetiSemasi = z.object({
  id: z.number().int(),
  kod: z.string(),
  ad: z.string(),
  kategori: z.string(),
  kategoriId: z.number().int().nullable(),
  durum: z.enum(SABLON_DURUMLARI),
  yon: z.enum(SAYFA_YONLERI),
  revNo: z.string().nullable(),
  revTarihi: z.iso.date().nullable(),
  guncelleme: zamanSemasi.nullable(),
  surum: surumSemasi,
  // Yalnız yayındakiler listesinde: okuyan kişi bu formu doldurabilir mi ("Form ekle" yalnız bunları gösterir).
  doldurulur: z.boolean().optional(),
  // Yalnız tasarım listesinde: topluca yayımlamada formu neyin durduracağı.
  tasarim: z.object({ kisisel: z.boolean(), onaylayanVar: z.boolean(), bosHucre: z.number().int(), ...asilRevizyon }).optional(),
});
export type SablonOzeti = z.output<typeof sablonOzetiSemasi>;

// ---- Kayıt ----
const bagliDeger = z.object({ id: z.number().int(), ad: z.string().max(200) });
export const ogeCevabiSemasi = z.union([
  z.object({ deger: z.string().max(4000).nullable() }),
  z.object({ bagli: bagliDeger.nullable() }),
  z.object({ maddeler: z.array(z.object({ cevap: z.enum(MADDE_CEVAPLARI).nullable(), aciklama: istege(500) })) }),
  z.object({ puanlar: z.array(z.number().int().nullable()) }),
  z.object({ satirlar: z.array(z.array(z.string().max(300))) }),
  // Izgara: "satır-sütun" (0'dan) anahtarıyla yalnız dolu hücreler.
  z.object({ hucreler: z.record(z.string().regex(/^\d{1,3}-\d{1,2}$/), z.string().max(500)) }),
  // Sorumlunun adı seçim anındaki kopyadır (bağlı alan gibi); kâğıtta ve PDF'te kişi listesi okunmadan görünür.
  z.object({ faaliyetler: z.array(z.object({
    faaliyet: metin(300), sorumluId: z.number().int().nullable(), sorumluAd: z.string().max(200).nullable().optional(),
    termin: z.iso.date().nullable(), durum: z.enum(['acik', 'tamam']),
  })) }),
  // Ek cevapla yazılmaz (4886 D2b): dosya kendi ucundan bağlanır, kayıtta `ekler` alanından okunur.
  z.object({ ekler: z.array(z.number().int()) }),
]);
export type OgeCevabi = z.output<typeof ogeCevabiSemasi>;

export const kayitYazGovdesi = z.object({
  cevaplar: z.record(anahtar, ogeCevabiSemasi),
  ...beklenenSurum,
});
export const kayitGeriGonderGovdesi = z.object({ neden: metin(500), ...beklenenSurum });

// ---- Cevaplar ----
export const sablonListesiCevabi = z.object({ sablonlar: z.array(sablonOzetiSemasi) });
export type SablonListesiCevabi = z.output<typeof sablonListesiCevabi>;

export const revizyonSemasi = z.object({
  id: z.number().int(),
  revNo: z.string(),
  revTarihi: z.iso.date(),
  yayinlayan: z.string().nullable(),
  zaman: zamanSemasi,
  // Özet sütunundan önce yayınlanan revizyonlarda boştur.
  ozet: z.string().nullable(),
});

// Tasarlayıcının okuduğu: şablon bilgisi, düzenlenen taslak ve yayınlanmış revizyonlar.
export const sablonTasarimCevabi = z.object({
  id: z.number().int(),
  bilgi: sablonBilgisiSemasi,
  durum: z.enum(SABLON_DURUMLARI),
  icerik: sablonIcerigiSemasi,
  revizyonlar: z.array(revizyonSemasi),
  asil: z.object(asilRevizyon).nullish(),
  // 4102-4: şablonun başladığı temel aile ya da türetildiği şablon revizyonu; eski şablonlarda yoktur.
  kaynak: z.discriminatedUnion('tur', [
    z.object({ tur: z.literal('temel'), anahtar: z.string(), ad: z.string() }),
    z.object({ tur: z.literal('sablon'), sablonId: z.number().int(), kod: z.string(), ad: z.string(), revNo: z.string() }),
  ]).nullish(),
  surum: surumSemasi,
});
export type SablonTasarimCevabi = z.output<typeof sablonTasarimCevabi>;

// Doldurulacak şablon: son yayınlanan revizyonun değişmez kopyası. Başlık bu bilgiden ve kurum logosundan çizilir.
export const yayinlanmisSablonCevabi = z.object({
  sablonId: z.number().int(),
  surumId: z.number().int(),
  kod: z.string(),
  ad: z.string(),
  kategori: z.string(),
  yon: z.enum(SAYFA_YONLERI),
  revNo: z.string(),
  revTarihi: z.iso.date(),
  icerik: sablonIcerigiSemasi,
});
export type YayinlanmisSablonCevabi = z.output<typeof yayinlanmisSablonCevabi>;

// ---- Kayıt cevapları ----
const kisiAdi = z.object({ id: z.number().int(), ad: z.string() }).nullable();

// Genel aramanın kayıt türleri enum olarak: denetim defterinin gizli alan maskesi z.custom'u tanımaz.
const kayitTuruSemasi = z.enum(KAYIT_TURU_SIRASI as readonly KayitTuru[] as [KayitTuru, ...KayitTuru[]], { error: 'Kayıt türü tanınmıyor.' });

// Kayda bağlı form: başka modülün kaydından açılan form o kaydı anar. Tür genel aramanın kayıt türü, ad o anki kopya.
// Uygunsuzluğun kimliği metindir, öteki kayıtlarınki sayı.
const baglamKimligi = z.string().trim().min(1, 'Boş olamaz.').max(200, 'En çok 200 karakter.');
export const baglamSemasi = z.union([
  z.object({ tur: kayitTuruSemasi.exclude(['ncr']), id: z.number().int().positive().max(2147483647), ad: metin(200) }),
  z.object({ tur: z.literal('ncr'), kimlik: baglamKimligi, ad: metin(200) }),
]);
export type KayitBaglami = z.output<typeof baglamSemasi>;

export const kayitOzetiSemasi = z.object({
  id: z.number().int(),
  no: z.string(),
  sablonId: z.number().int(),
  kod: z.string(),
  ad: z.string(),
  revNo: z.string(),
  durum: z.enum(KAYIT_DURUMLARI),
  hazirlayan: kisiAdi,
  olusturma: zamanSemasi,
  guncelleme: zamanSemasi.nullable(),
  baglam: baglamSemasi.nullable(),
});
export type KayitOzeti = z.output<typeof kayitOzetiSemasi>;
export const kayitListesiCevabi = z.object({ kayitlar: z.array(kayitOzetiSemasi), dahaVar: z.boolean() });
export type KayitListesiCevabi = z.output<typeof kayitListesiCevabi>;
export const kayitListesiSorgusu = z.object({
  sablonId: z.coerce.number<number>().int().positive().max(2147483647).optional(),
  durum: z.enum(KAYIT_DURUMLARI).optional(),
  baglamTur: kayitTuruSemasi.optional(),
  baglamId: z.coerce.number<number>().int().positive().max(2147483647).optional(),
  baglamKimlik: baglamKimligi.optional(),
}).refine((s) => (s.baglamTur === undefined ? s.baglamId === undefined && s.baglamKimlik === undefined : (s.baglamId === undefined) !== (s.baglamKimlik === undefined)),
  { message: 'Bağlam türü ve kimliği birlikte verilir.', path: ['baglamId'] });

// Forma eklenen dosyalar, öğenin anahtarıyla. Kaydın sürümünü değiştirmez: yazılmamış cevaplar varken de eklenir.
const formEkiSemasi = z.object({
  ozet: dosyaOzeti, ad: z.string(), boyut: z.number().int().positive(), tur: z.enum(FORM_EKI_TURLERI), ekleyen: kisiAdi, zaman: zamanSemasi,
});
export type FormEki = z.output<typeof formEkiSemasi>;
export const formEkleriCevabi = z.object({
  ekler: z.record(z.string(), z.array(formEkiSemasi)),
  // Form ilk kez onaya gittikten sonra eklenen ve silinenler, eskiden yeniye: onaylayan neyin değiştiğini görür.
  ekGecmisi: z.array(z.object({ olay: z.enum(['ek-ekledi', 'ek-sildi']), oge: z.string(), ad: z.string(), kisi: kisiAdi, zaman: zamanSemasi })),
});
export type FormEkleriCevabi = z.output<typeof formEkleriCevabi>;
export const formEkiGovdesi = z.object({ oge: anahtar, ozet: dosyaOzeti, ad: metin(120) });
export type FormEkiVerisi = z.output<typeof formEkiGovdesi>;
export const formEkiParametresi = z.object({ id: z.coerce.number<number>().int().positive().max(2147483647), oge: anahtar, ozet: dosyaOzeti });

// Kayıt hangi revizyonla açıldıysa o revizyonun içeriğiyle gelir; şablon sonra değişse de form aynı kalır.
export const kayitCevabi = z.object({
  id: z.number().int(),
  no: z.string(),
  durum: z.enum(KAYIT_DURUMLARI),
  sablon: yayinlanmisSablonCevabi,
  cevaplar: z.record(z.string(), ogeCevabiSemasi),
  ...formEkleriCevabi.shape,
  // Ölçüm tablosunun satır sonuçları sunucuda hesaplanır (tablo anahtarı -> satır başına KABUL/RED/boş).
  olcumSonuclari: z.record(z.string(), z.array(z.enum(['KABUL', 'RED']).nullable())),
  hazirlayan: kisiAdi,
  olusturma: zamanSemasi,
  guncelleme: zamanSemasi.nullable(),
  onaylayan: kisiAdi,
  onayZamani: zamanSemasi.nullable(),
  // Bu kişi şimdi yazabilir mi; ekran düğmeleri buna göre, sunucu yine kendisi denetler.
  yazabilir: z.boolean(),
  // Bu kişi şimdi onaylayabilir ya da geri gönderebilir mi (işlem, şablonun onaylayan rolleri, kendi hazırladığı değil).
  onaylayabilir: z.boolean(),
  // Geri gönderilmiş formda son geri gönderme: hazırlayan neyi düzelteceğini görür.
  geriGonderme: z.object({ neden: z.string().nullable(), kisi: kisiAdi, zaman: zamanSemasi }).nullable(),
  baglam: baglamSemasi.nullable(),
  surum: surumSemasi,
});
export type KayitCevabi = z.output<typeof kayitCevabi>;
// 4016-3 b: dolduran, açık taslağında şablondaki bağlı alan (ya da faaliyet sorumlusu) için kaydı yalnız kod ve adıyla seçer.
export const secimAraSorgusu = z.object({ oge: anahtar, q: z.string().trim().min(2, 'En az iki harf.').max(60) });
export const secimAraCevabi = z.object({
  sonuclar: z.array(z.object({ id: z.number().int(), ad: z.string(), aciklama: z.string().nullable() })),
});
export type SecimAraCevabi = z.output<typeof secimAraCevabi>;

export const kayitAcGovdesi = z.object({ baglam: baglamSemasi.optional() });
export type KayitAcVerisi = z.output<typeof kayitAcGovdesi>;
export type KayitYazVerisi = z.output<typeof kayitYazGovdesi>;
export type KayitGeriGonderVerisi = z.output<typeof kayitGeriGonderGovdesi>;
export const kayitOnaylaGovdesi = z.object({ ...beklenenSurum });

// 4102: doküman no boş bırakılırsa sunucu bölümün sıradaki numarasını verir.
// 4102-4: yeni şablon boş, bir temel şablon ailesinden ya da başka şablonun son yayınlanmış revizyonundan (türetme) başlar.
export const sablonKaynagiSemasi = z.discriminatedUnion('tur', [
  z.object({ tur: z.literal('temel'), anahtar }),
  z.object({ tur: z.literal('sablon'), sablonId: z.number().int().positive().max(2147483647) }),
]);
export const sablonEkleGovdesi = z.object({
  bilgi: sablonBilgisiSemasi.extend({ kod: z.string().trim().max(40, 'En çok 40 karakter.').prefault('') }),
  kaynak: sablonKaynagiSemasi.nullish().transform((k) => k ?? null),
});
// Hazır form paketinden alma: her form ayrı istektir, biri ötekini durdurmaz. Var olan numaranın üstüne yazılmaz.
export const sablonAlGovdesi = z.object({
  kod: metin(40),
  ad: metin(120),
  bolumKodu: z.lazy(() => bolumKoduSemasi),
  bolumAdi: metin(60),
  yon: z.enum(SAYFA_YONLERI),
  revNo: istege(10),
  revTarihi: z.iso.date().nullable(),
  icerik: sablonIcerigiSemasi,
});
export type SablonAlVerisi = z.output<typeof sablonAlGovdesi>;
export const sablonAlCevabi = z.object({
  durum: z.enum(['alindi', 'vardi']),
  id: z.number().int(),
  // Bölüm paketteki kod ve adla birebir değilse ya da form başka numarayla duruyorsa söylenir.
  not: z.string().nullable(),
});
export type SablonAlCevabi = z.output<typeof sablonAlCevabi>;
export const formAraSorgusu = z.object({ q: z.string().trim().min(2, 'En az iki harf.').max(60) });
export const formAraCevabi = z.object({ eslesenler: z.array(z.object({ id: z.number().int(), yazi: z.string() })) });
export type FormAraCevabi = z.output<typeof formAraCevabi>;
export const tasarimRolleriCevabi = z.object({ roller: z.array(z.object({ id: z.number().int(), ad: z.string() })) });
export type TasarimRolleriCevabi = z.output<typeof tasarimRolleriCevabi>;
export const temelSablonlarCevabi = z.object({
  sablonlar: z.array(z.object({ anahtar: z.string(), ad: z.string(), aciklama: z.string(), yon: z.enum(SAYFA_YONLERI), icerik: sablonIcerigiSemasi })),
});
export type TemelSablonlarCevabi = z.output<typeof temelSablonlarCevabi>;
export const sablonArsivleGovdesi = z.object({ ...beklenenSurum });
export const idParametresi = z.object({ id: z.coerce.number<number>().int().positive().max(2147483647) });
// 4102-3: tasarlayıcı eski bir revizyonu kâğıt olarak açar; revizyon o şablonun olmalıdır.
export const revizyonParametresi = idParametresi.extend({ revId: z.coerce.number<number>().int().positive().max(2147483647) });

export type SablonBilgisi = z.output<typeof sablonBilgisiSemasi>;
export type SablonKaydetVerisi = z.output<typeof sablonKaydetGovdesi>;
export type SablonYayinlaVerisi = z.output<typeof sablonYayinlaGovdesi>;
export type SablonEkleVerisi = z.output<typeof sablonEkleGovdesi>;

// ---- 4102: bölümler ve form numarası ----
// Bölüm kodu ve şirket öneki numaranın parçasıdır (<önek>.<kod>.FR.<NNN>); Türkçe büyük harf ve rakam.
const buyukKod = (en: number, ileti: string) => z.string().trim().transform((m) => m.toLocaleUpperCase('tr'))
  .pipe(z.string().regex(new RegExp(`^[A-ZÇĞİÖŞÜ0-9]{${en === 6 ? '2,6' : '1,10'}}$`), ileti));
export const BOLUM_KODU_ILETISI = 'Kod 2-6 büyük harf ya da rakam.';
export const ONEK_ILETISI = 'Önek en çok 10 büyük harf ya da rakam.';
export const bolumKoduSemasi = buyukKod(6, BOLUM_KODU_ILETISI);

export const kategoriSemasi = z.object({
  id: z.number().int(),
  kod: z.string(),
  ad: z.string(),
  sablonSayisi: z.number().int(),
  surum: surumSemasi,
});
export type Kategori = z.output<typeof kategoriSemasi>;
export const kategorilerCevabi = z.object({ kategoriler: z.array(kategoriSemasi) });
export type KategorilerCevabi = z.output<typeof kategorilerCevabi>;
export const kategoriEkleGovdesi = z.object({ kod: bolumKoduSemasi, ad: metin(60) });
export const kategoriKaydetGovdesi = z.object({ kod: bolumKoduSemasi, ad: metin(60), ...beklenenSurum });
export type KategoriEkleVerisi = z.output<typeof kategoriEkleGovdesi>;
export type KategoriKaydetVerisi = z.output<typeof kategoriKaydetGovdesi>;

export const numaraSorgusu = z.object({ kategoriId: z.coerce.number<number>().int().positive().max(2147483647) });
export const numaraCevabi = z.object({ numara: z.string() });
export type NumaraCevabi = z.output<typeof numaraCevabi>;

export const formAyariCevabi = z.object({ numaraOneki: z.string().nullable(), surum: surumSemasi });
export type FormAyariCevabi = z.output<typeof formAyariCevabi>;
export const formAyariGovdesi = z.object({
  numaraOneki: z.union([buyukKod(10, ONEK_ILETISI), z.literal('').transform(() => null), z.null()]),
  ...beklenenSurum,
});
export type FormAyariVerisi = z.output<typeof formAyariGovdesi>;
// 4102-5: yayınlanan son revizyonun PDF'i Ortak Dosyalar > Form şablonları > <bölüm> klasörüne; özet, kişinin yüklediği içeriğindir.
export const ortakDosyaGovdesi = z.object({ ozet: z.string().regex(/^[0-9a-f]{64}$/) });
export const ortakDosyaCevabi = z.object({ klasorId: z.number().int(), dosyaAdi: z.string(), surumSirasi: z.number().int() });
export type OrtakDosyaCevabi = z.output<typeof ortakDosyaCevabi>;
