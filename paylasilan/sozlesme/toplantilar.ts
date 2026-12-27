import { z } from 'zod';
import { kayitIziSemasi } from '../kayit-izi.ts';
import { beklenenSurum, surumSemasi } from '../surum.ts';
import { tesisGunu } from '../tesis-zamani.ts';
import { tarihSemasi, zamanSemasi } from '../zaman.ts';
import {
  AKSIYON_DURUMLARI, GIRDI_BLOKLARI, GUNDEM_EN_COK, ILGILI_EN_COK, ILGILI_KAYIT_TURLERI, KATILIM_DURUMLARI, KATILIMCI_EN_COK, KONU_TURLERI, TOPLANTI_DURUMLARI, TOPLANTI_KAPSAMLARI, TOPLANTI_SABLONLARI,
  TOPLANTI_TURLERI,
} from './toplanti-sabitleri.ts';
import { rfqMaddeAnahtariSemasi, rfqMaddesiSemasi } from './siparisler-rfq-formu.ts';

// Toplantılar (3448, onay a; 3842 a şablon ve tutanak): toplantı, katılımcılar, gündem, notlar, kararlar ve aksiyonlar. Açma ve değiştirme `toplantilar.yaz`;
// düzenleyen ve katılımcı kendi toplantısını görür, bütün toplantıları `toplantilar.oku` görür (3448-2 a).

export {
  TOPLANTI_TURLERI, TOPLANTI_TUR_ADLARI, TOPLANTI_DURUMLARI, TOPLANTI_DURUM_ADLARI, KONU_TURLERI, KONU_TUR_ADLARI, AKSIYON_DURUMLARI, AKSIYON_DURUM_ADLARI, TOPLANTI_KAPSAMLARI, KATILIMCI_EN_COK, GUNDEM_EN_COK,
  TOPLANTI_SABLONLARI, SABLON_TANIMLARI, GIRDI_BLOKLARI, GIRDI_BLOK_ADLARI, KATILIM_DURUMLARI, KATILIM_DURUM_ADLARI,
  ILGILI_KAYIT_TURLERI, ILGILI_KAYIT_TUR_ADLARI, ILGILI_EN_COK,
} from './toplanti-sabitleri.ts';
export type { ToplantiTuru, ToplantiDurumu, KonuTuru, AksiyonDurumu, ToplantiKapsami, ToplantiSablonu, GirdiBlogu, KatilimDurumu, SablonTanimi, IlgiliKayitTuru } from './toplanti-sabitleri.ts';

const KIMLIK = z.number().int().positive().max(2147483647);
const kimlikParametresi = z.coerce.number<number>().int().positive().max(2147483647);
export const toplantiParametresi = z.object({ id: kimlikParametresi });
export const aksiyonParametresi = z.object({ id: kimlikParametresi, aksiyonId: kimlikParametresi });
export const notParametresi = z.object({ id: kimlikParametresi, notId: kimlikParametresi });
export const gundemParametresi = z.object({ id: kimlikParametresi, sira: kimlikParametresi });

const zorunluMetin = (en: number, bos: string) => z.string().trim().min(1, bos).max(en, `En çok ${String(en)} karakter olur.`);
const istegeBagli = (en: number) => z.preprocess(
  (d) => (typeof d === 'string' && d.trim() === '' ? null : d),
  z.string().trim().max(en, `En çok ${String(en)} karakter olur.`).nullable().prefault(null),
);

const ilgiliGovdesi = z.object({ tur: z.enum(ILGILI_KAYIT_TURLERI), id: KIMLIK });
// Konu toplantının ana ilgili kaydıdır (4142); serbest konuda bağ yoktur.
const konuGovdesi = z.discriminatedUnion('tur', [z.object({ tur: z.literal('serbest') }), ilgiliGovdesi]);
export type KonuGovdesi = z.output<typeof konuGovdesi>;
// Değiştirmede okuyanın göremediği ana kayıt "gizli" diye gelir ve olduğu gibi kalır (görmediği kaydı kaldıramaz, değiştiremez).
const konuDegistirGovdesi = z.discriminatedUnion('tur', [z.object({ tur: z.literal('serbest') }), z.object({ tur: z.literal('gizli') }), ilgiliGovdesi]);
export type KonuDegistirGovdesi = z.output<typeof konuDegistirGovdesi>;
export type IlgiliGovdesi = z.output<typeof ilgiliGovdesi>;
const ilgiliAnahtari = (i: { tur: string; id: number }): string => `${i.tur}:${String(i.id)}`;

const gundemMetni = zorunluMetin(300, 'Gündem maddesi boş olamaz.');
const gundemMaddesiGovdesi = z.union([
  gundemMetni.transform((metin) => ({ metin, rfqMadde: null })),
  z.object({ metin: gundemMetni, rfqMadde: rfqMaddeAnahtariSemasi.nullable().prefault(null) }),
]);

const katilimciGovdesi = z.object({ kisiId: KIMLIK, zorunlu: z.boolean() });

const toplantiAlanlari = {
  baslik: zorunluMetin(200, 'Başlık zorunlu.'),
  tur: z.enum(TOPLANTI_TURLERI),
  baslangic: zamanSemasi,
  bitis: zamanSemasi,
  yer: istegeBagli(120),
  konu: konuGovdesi,
  // 4142 (md1 a): ana kayıt dışındaki ilgili kayıtlar, sırasıyla. Okuyanın göremediği eski kayıtlar değiştirmede sunucuda korunur.
  ilgililer: z.array(ilgiliGovdesi).max(ILGILI_EN_COK - 1, `En çok ${String(ILGILI_EN_COK)} ilgili kayıt olur.`).prefault([])
    .refine((l) => new Set(l.map(ilgiliAnahtari)).size === l.length, 'Aynı kayıt iki kez eklenemez.'),
  katilimcilar: z.array(katilimciGovdesi).max(KATILIMCI_EN_COK, `En çok ${String(KATILIMCI_EN_COK)} katılımcı olur.`)
    .refine((l) => new Set(l.map((k) => k.kisiId)).size === l.length, 'Aynı kişi iki kez eklenemez.'),
  // 4057 a: madde düz metin ya da RFQ maddesine bağlı ({ metin, rfqMadde }); bağ yalnız RFQ konulu toplantıda olur (serviste).
  gundem: z.array(gundemMaddesiGovdesi).max(GUNDEM_EN_COK, `En çok ${String(GUNDEM_EN_COK)} gündem maddesi olur.`),
  // 3842 a: tür şablonu; şablonsuz toplantıda null.
  sablon: z.enum(TOPLANTI_SABLONLARI).nullable().prefault(null),
  // E-posta kanalı sistemde kapalıysa yok sayılır (ADR 0015 md 5).
  epostaGonder: z.boolean().prefault(true),
};
const sureDogru = (g: { baslangic: string; bitis: string }) => Date.parse(g.bitis) > Date.parse(g.baslangic);
const SURE_HATASI = { message: 'Bitiş başlangıçtan sonra olmalı.', path: ['bitis'] };
// Öteki ilgili kayıtlar ana kayıt varken olur ve ana kaydı tekrar etmez.
const ilgiliDogru = (g: { konu: KonuDegistirGovdesi; ilgililer: readonly IlgiliGovdesi[] }) => {
  const { konu } = g;
  if (g.ilgililer.length === 0 || konu.tur === 'gizli') return true;
  return konu.tur !== 'serbest' && !g.ilgililer.some((i) => ilgiliAnahtari(i) === ilgiliAnahtari(konu));
};
const ILGILI_HATASI = { message: 'İlgili kayıt ana kayıtla birlikte ve ondan ayrı seçilir.', path: ['ilgililer'] };
export const toplantiAcGovdesi = z.object(toplantiAlanlari).refine(sureDogru, SURE_HATASI).refine(ilgiliDogru, ILGILI_HATASI);
export const toplantiDegistirGovdesi = z.object({ ...toplantiAlanlari, konu: konuDegistirGovdesi, ...beklenenSurum }).refine(sureDogru, SURE_HATASI).refine(ilgiliDogru, ILGILI_HATASI);
export const toplantiIptalGovdesi = z.object({ neden: zorunluMetin(300, 'İptal nedeni zorunlu.'), ...beklenenSurum });
export const toplantiYapildiGovdesi = z.object({ ...beklenenSurum });
// Gündem maddesinin sırası (1'den); null: genel (maddeye bağlı değil).
const gundemSirasi = z.number().int().min(1).max(GUNDEM_EN_COK).nullable().prefault(null);
export const kararEkleGovdesi = z.object({ metin: zorunluMetin(1000, 'Karar boş olamaz.'), gundemSira: gundemSirasi });
export const aksiyonEkleGovdesi = z.object({ metin: zorunluMetin(200, 'Aksiyon boş olamaz.'), sorumluKisiId: KIMLIK, sonTarih: tarihSemasi, gundemSira: gundemSirasi });
export const notEkleGovdesi = z.object({ metin: zorunluMetin(1000, 'Not boş olamaz.'), gundemSira: gundemSirasi });
export const notDegistirGovdesi = z.object({ metin: zorunluMetin(1000, 'Not boş olamaz.'), ...beklenenSurum });
export const notSilGovdesi = z.object({ ...beklenenSurum });
// 4057 a: gündem maddesinin bağlı olduğu RFQ alanı toplantıdan yazılır; RFQ'ya kaydolur, tutanağa o maddeye not düşer.
export const rfqMaddeYazGovdesi = z.object({
  deger: z.string().trim().max(500, 'En çok 500 karakter olur.').nullish().transform((d) => (d ? d : null)),
  not: z.string().trim().max(500, 'En çok 500 karakter olur.').nullish().transform((d) => (d ? d : null)),
  // Kullanıcının formu açarken gördüğü değer: arada RFQ'da aynı alan değiştiyse yazma reddedilir (alan düzeyinde; diğer maddeler etkilenmez).
  beklenen: z.object({ deger: z.string().max(500).nullable(), not: z.string().max(500).nullable() }),
});
// Katılım durumu; null işareti kaldırır.
export const katilimGovdesi = z.object({ kisiId: KIMLIK, katilim: z.enum(KATILIM_DURUMLARI).nullable() });
export const aksiyonDurumGovdesi = z.object({ durum: z.enum(AKSIYON_DURUMLARI), ...beklenenSurum });
export const aksiyonGorevGovdesi = z.object({ ...beklenenSurum });

// 4057 a: RFQ sayfasından seçilen maddeler (/toplantilar/yeni?rfq=&madde=) yeni toplantının gündemine bu okumayla gelir; okuyamayana boş.
export const rfqMaddeSorgusu = z.object({
  rfq: z.coerce.number().int().positive().max(2147483647),
  madde: z.preprocess((m) => (m === undefined ? [] : Array.isArray(m) ? m : [m]), z.array(rfqMaddeAnahtariSemasi).max(GUNDEM_EN_COK)),
});
export const rfqMaddeleriCevabi = z.object({ maddeler: z.array(rfqMaddesiSemasi) });
export type RfqMaddeleriCevabi = z.output<typeof rfqMaddeleriCevabi>;
// Aynı saatte başka toplantısı olan kişi ve dolu yer (TOP-30). Yalnız ad ve saat döner; öteki toplantının başlığı ve kimliği dönmez.
export const cakismaSorgusu = z.object({
  baslangic: zamanSemasi,
  bitis: zamanSemasi,
  yer: z.string().trim().max(120).prefault(''),
  kisi: z.preprocess((k) => (k === undefined ? [] : Array.isArray(k) ? k : [k]), z.array(z.coerce.number().int().positive().max(2147483647)).max(KATILIMCI_EN_COK)),
  // Değiştirilen toplantı kendisiyle çakışmaz.
  toplanti: z.coerce.number().int().positive().max(2147483647).optional(),
}).refine((g) => Date.parse(g.bitis) > Date.parse(g.baslangic), { path: ['bitis'], error: 'Bitiş başlangıçtan sonra olmalı.' })
  // Toplantı tek günlüktür; geniş aralıkla kişinin aylık doluluğu okunmasın.
  .refine((g) => tesisGunu(Date.parse(g.baslangic)) === tesisGunu(Date.parse(g.bitis)), { path: ['bitis'], error: 'Başlangıç ve bitiş aynı gün olmalı.' });
export const cakismaCevabi = z.object({
  cakismalar: z.array(z.object({ tur: z.enum(['kisi', 'yer']), ad: z.string(), baslangic: zamanSemasi, bitis: zamanSemasi })),
});
export type CakismaCevabi = z.output<typeof cakismaCevabi>;
export const toplantiListeSorgusu = z.object({ kapsam: z.enum(TOPLANTI_KAPSAMLARI).prefault('yaklasan') });
export const konuAramaSorgusu = z.object({
  tur: z.enum(ILGILI_KAYIT_TURLERI),
  q: z.string().trim().max(60).prefault(''),
  // 3904-3: /toplantilar/yeni?rfq= tek RFQ'yu kimliğiyle okur; yalnız RFQ konusunda.
  id: z.coerce.number().int().positive().optional(),
}).refine((s) => s.id === undefined || s.tur === 'rfq', { message: 'Kimlikle arama yalnız RFQ konusunda yapılır.', path: ['id'] });

const kisiSemasi = z.object({ id: z.number().int(), ad: z.string() });
export const konuSemasi = z.object({
  tur: z.enum(ILGILI_KAYIT_TURLERI),
  id: z.number().int(),
  // Belge numarası ya da kodu (proje kodu, emir no, firma kodu, RFQ no); kodu olmayan firmada null.
  no: z.string().nullable(),
  ad: z.string().nullable(),
  durum: z.string().nullable(),
  // Emrin teslim tarihi; öteki konularda null.
  tarih: tarihSemasi.nullable(),
});
export type ToplantiKonusu = z.output<typeof konuSemasi>;
// 4142: toplantının ilgili kayıtları, ana kayıt başta. Okuyanın göremediği kayıtta (RFQ, sipariş, malzeme okuma işlemi yok) yalnız tür
// gelir: kimlik, no ve ad null ("Kayıt gizli").
export const ilgiliKayitSemasi = konuSemasi.extend({ id: z.number().int().nullable(), ana: z.boolean() });
export type ToplantiIlgiliKaydi = z.output<typeof ilgiliKayitSemasi>;

export const toplantiOzetiSemasi = z.object({
  id: z.number().int(),
  baslik: z.string(),
  tur: z.enum(TOPLANTI_TURLERI),
  sablon: z.enum(TOPLANTI_SABLONLARI).nullable(),
  baslangic: zamanSemasi,
  bitis: zamanSemasi,
  yer: z.string().nullable(),
  durum: z.enum(TOPLANTI_DURUMLARI),
  duzenleyen: kisiSemasi,
  konuTuru: z.enum(KONU_TURLERI),
  // 4142-3: listede ilgili kayıt sütunu ve tür çipleri; ana kayıt başta, gizli kayıt ayrıntıdaki gibi yalnız türüyle gelir.
  ilgililer: z.array(ilgiliKayitSemasi),
  katilimciSayisi: z.number().int().nonnegative(),
  acikAksiyon: z.number().int().nonnegative(),
  iz: kayitIziSemasi.optional(),
});
export type ToplantiOzeti = z.output<typeof toplantiOzetiSemasi>;
// izinler: ekranın düğmeleri; eposta, davet e-postası şu an giderse true (seçenek yalnız o zaman görünür).
export const toplantiListesiCevabi = z.object({
  toplantilar: z.array(toplantiOzetiSemasi),
  izinler: z.object({ yaz: z.boolean(), eposta: z.boolean() }),
});
export type ToplantiListesiCevabi = z.output<typeof toplantiListesiCevabi>;

export const aksiyonSemasi = z.object({
  id: z.number().int(),
  metin: z.string(),
  sorumlu: kisiSemasi,
  sonTarih: tarihSemasi,
  gundemSira: z.number().int().nullable(),
  durum: z.enum(AKSIYON_DURUMLARI),
  // Aksiyondan açılan görev; yoksa null. toplantidanAcilir: bitmiş görev aksiyonla birlikte yeniden açılır (projesiz görev).
  gorev: z.object({ id: z.number().int(), durum: z.string(), toplantidanAcilir: z.boolean() }).nullable(),
  // Okuyan "Bitti" yapabilir: düzenleme işlemi olan ya da aksiyonun sorumlusu (sunucu kararı).
  bitirebilir: z.boolean(),
  surum: surumSemasi,
});
export type ToplantiAksiyonu = z.output<typeof aksiyonSemasi>;

export const toplantiSemasi = z.object({
  id: z.number().int(),
  baslik: z.string(),
  tur: z.enum(TOPLANTI_TURLERI),
  sablon: z.enum(TOPLANTI_SABLONLARI).nullable(),
  baslangic: zamanSemasi,
  bitis: zamanSemasi,
  yer: z.string().nullable(),
  durum: z.enum(TOPLANTI_DURUMLARI),
  iptalNedeni: z.string().nullable(),
  duzenleyen: kisiSemasi,
  konuTuru: z.enum(KONU_TURLERI),
  konu: konuSemasi.nullable(),
  ilgililer: z.array(ilgiliKayitSemasi),
  katilimcilar: z.array(z.object({ kisiId: z.number().int(), ad: z.string(), zorunlu: z.boolean(), katilim: z.enum(KATILIM_DURUMLARI).nullable() })),
  gundem: z.array(z.string()),
  // 4057 a: gündem sırasıyla RFQ bağı. rfq: maddenin RFQ'daki güncel hali (okuyamayana ya da madde artık yoksa null); yazabilir: okuyan bu
  // alanı toplantıdan yazabilir (toplantilar.yaz, maddenin RFQ yetkisi, açık tutanak ve RFQ durumu).
  gundemMaddeleri: z.array(z.object({
    sira: z.number().int(), metin: z.string(), rfqMadde: z.string().nullable(), rfq: rfqMaddesiSemasi.nullable(), yazabilir: z.boolean(),
  })),
  kararlar: z.array(z.object({ id: z.number().int(), metin: z.string(), gundemSira: z.number().int().nullable(), yazan: kisiSemasi, yazildi: zamanSemasi })),
  // Tutanak notu; degistirebilir: okuyan yazarıdır ve toplantı kapanmamıştır.
  notlar: z.array(z.object({
    id: z.number().int(), metin: z.string(), gundemSira: z.number().int().nullable(), yazan: kisiSemasi, yazildi: zamanSemasi,
    degistirebilir: z.boolean(), surum: surumSemasi,
  })),
  aksiyonlar: z.array(aksiyonSemasi),
  // Okuyanın yapabildikleri (sunucu kararı; ekran düğmeyi buna göre gösterir). gorevAc: aksiyonu proje görevine çevirme (projeler.gorev-yaz).
  izinler: z.object({ yaz: z.boolean(), gorevAc: z.boolean() }),
  surum: surumSemasi,
});
export type Toplanti = z.output<typeof toplantiSemasi>;

// 3842 a: sistemden girdiler. Açık toplantıda canlı okunur; kapanınca anlık görüntü döner. Blok okuyanın yetkisi yoksa
// "yetkisiz", kaynak okunamazsa "okunamadi"; veri yoksa değer null (sıfır uydurulmaz).
const TONLAR = ['iyi', 'uyari', 'kotu', 'notr'] as const;
export const girdiBloguSemasi = z.object({
  kod: z.enum(GIRDI_BLOKLARI),
  durum: z.enum(['tamam', 'yetkisiz', 'okunamadi']),
  // Başlıktaki tek değer (ör. "%67"); yoksa null.
  ozet: z.string().nullable(),
  ton: z.enum(TONLAR),
  // mesaj: satır bir bilgi cümlesidir ("Duruş kaydı yok"), değer sütunu yoktur. Eski görüntüde alan yoktur.
  satirlar: z.array(z.object({ etiket: z.string(), deger: z.string().nullable(), ton: z.enum(TONLAR), mesaj: z.boolean().optional() })),
});
export type GirdiBloguVerisi = z.output<typeof girdiBloguSemasi>;
export const girdilerCevabi = z.object({
  kaynak: z.enum(['canli', 'goruntu', 'yok']),
  // Okunan an (canlı) ya da kapanış anı (görüntü); şablonsuz toplantıda null.
  alindi: zamanSemasi.nullable(),
  // Verilerin ait olduğu gün: Üretim GG'de dün, devir-teslimde toplantı günü; şablonsuzda null.
  gun: tarihSemasi.nullable(),
  bloklar: z.array(girdiBloguSemasi),
});
export type GirdilerCevabi = z.output<typeof girdilerCevabi>;

export const konuAramaCevabi = z.object({
  sonuclar: z.array(z.object({ id: z.number().int(), kod: z.string(), ad: z.string(), aktif: z.boolean(), ust: z.null() })),
  dahaVar: z.boolean(),
});

export type ToplantiAcGovdesi = z.input<typeof toplantiAcGovdesi>;
export type ToplantiAcVerisi = z.output<typeof toplantiAcGovdesi>;
export type ToplantiDegistirGovdesi = z.input<typeof toplantiDegistirGovdesi>;
export type ToplantiDegistirVerisi = z.output<typeof toplantiDegistirGovdesi>;
export type ToplantiIptalGovdesi = z.input<typeof toplantiIptalGovdesi>;
export type KararEkleGovdesi = z.input<typeof kararEkleGovdesi>;
export type AksiyonEkleGovdesi = z.input<typeof aksiyonEkleGovdesi>;
export type AksiyonDurumGovdesi = z.input<typeof aksiyonDurumGovdesi>;
export type NotEkleGovdesi = z.input<typeof notEkleGovdesi>;
export type NotDegistirGovdesi = z.input<typeof notDegistirGovdesi>;
export type KatilimGovdesi = z.input<typeof katilimGovdesi>;
export type ToplantiNotu = Toplanti['notlar'][number];
export type ToplantiGundemMaddesi = Toplanti['gundemMaddeleri'][number];
export type RfqMaddeYazGovdesi = z.input<typeof rfqMaddeYazGovdesi>;
export type GundemMaddesiGovdesi = z.input<typeof gundemMaddesiGovdesi>;

// 4129-2: toplantıya ve gündem maddesine Çizim Merkezi'nden bağlanan teknik resim (PDF) ya da 3B model. Bağ yayındaki revizyondur ve
// sabit kalır; dosya Çizim Merkezi'nin revizyon ucundan okunur (belge-merkezi okuma işlemi). İşlemi olmayana liste "yetkisiz" döner.
export const TOPLANTI_CIZIM_TURLERI = ['pdf', 'step', 'iges', 'stl'] as const;
export type ToplantiCizimTuru = (typeof TOPLANTI_CIZIM_TURLERI)[number];
export const cizimParametresi = z.object({ id: kimlikParametresi, cizimId: kimlikParametresi });
export const cizimEkleGovdesi = z.object({ belgeId: KIMLIK, revizyonId: KIMLIK, gundemSira: gundemSirasi });
export const cizimSeciciSorgusu = z.object({ ara: z.string().trim().max(60).prefault('') });
const cizimOzetiSemasi = z.object({ belgeId: z.number().int(), revizyonId: z.number().int(), ad: z.string(), revKodu: z.string().nullable(), dosyaTuru: z.enum(TOPLANTI_CIZIM_TURLERI) });
export const toplantiCizimiSemasi = cizimOzetiSemasi.extend({
  id: z.number().int(),
  gundemSira: z.number().int().nullable(),
  ekleyen: kisiSemasi,
  eklendi: zamanSemasi,
  // Çizim Merkezi'nde şimdi yayında olan revizyon başkaysa onun kodu ("Yeni revizyon var"); yoksa null.
  yeniRevKodu: z.string().nullable(),
  // 4129-5: yapılmış toplantıda Ortak Dosyalar'a yazılan işaretli kopyanın son hali; yazılmadıysa null.
  kopya: z.object({ klasorId: z.number().int(), dosyaAdi: z.string(), yazildi: zamanSemasi }).nullable(),
});
export type ToplantiCizimi = z.output<typeof toplantiCizimiSemasi>;
export const toplantiCizimleriCevabi = z.object({
  durum: z.enum(['tamam', 'yetkisiz']),
  cizimler: z.array(toplantiCizimiSemasi),
  // ekle: çizim bağlayıp kaldırabilir (toplantilar.yaz, çizim okuma işlemi ve açık tutanak). kopyaYaz: yapılmış toplantıda
  // işaretli kopyayı yazabilir (toplantilar.yaz ve çizim okuma işlemi).
  izinler: z.object({ ekle: z.boolean(), kopyaYaz: z.boolean() }),
  // 4129-5: eksik kopya ekran açılınca yazılır; false ise (toplantı bu özellikten önce kapandı) yalnız düğmeyle yazılır.
  kopyaKendiliginden: z.boolean(),
});
export type ToplantiCizimleriCevabi = z.output<typeof toplantiCizimleriCevabi>;
// 4129-5: işaretli kopya; içerik dosya modülüne yüklenen PDF'in özetidir.
export const cizimKopyasiGovdesi = z.strictObject({ ozet: z.string().regex(/^[0-9a-f]{64}$/) });
export const cizimKopyasiCevabi = z.object({ cizimId: z.number().int(), klasorId: z.number().int(), dosyaAdi: z.string(), surumSirasi: z.number().int() });
export type CizimKopyasiCevabi = z.output<typeof cizimKopyasiCevabi>;
// Öneriler toplantının konusundan (üretim emrinin parçası); bulunanlar aramadan. Yalnız PDF ve 3B model gelir.
export const cizimSeciciCevabi = z.object({
  oneriler: z.array(cizimOzetiSemasi),
  bulunanlar: z.array(cizimOzetiSemasi),
});
export type CizimSeciciCevabi = z.output<typeof cizimSeciciCevabi>;
export type CizimEkleGovdesi = z.input<typeof cizimEkleGovdesi>;

// 4129-3: toplantıda teknik resim (PDF) üzerine işaret ve not. İşaret çizimi değiştirmez; koordinat sayfanın 1 ölçekli görünüm
// noktasındadır (ortak/cizim/isaret/sayfa.ts). Kurallar ekrandaki denetimin aynısıdır ve sunucuda da geçer (Risk 4129-1 N1): sonlu
// sayı, sayfa sınırı, renk listesi, yazı uzunluğu, en çok 500 nokta, ölçüsüz daire ve kısa ok yok. Renk tasarım değişkeninin adıdır.
export const TOPLANTI_ISARET_TURLERI = ['raptiye', 'ok', 'daire', 'cizgi', 'yazi'] as const;
export const TOPLANTI_ISARET_RENKLERI = ['stop', 'hazard', 'run', 'done', 'ink'] as const;
export const ISARET_KOORDINAT_SINIRI = 14400; // PDF'in en büyük sayfa kenarı (200 inç, 1 ölçekte nokta).
export const ISARET_EN_KISA = 4;
export const ISARET_YAZI_SINIRI = 200;
export const ISARET_NOKTA_SINIRI = 500;
export const ISARET_NOT_SINIRI = 1000;
const koordinat = z.number().finite('Yer geçersiz.').min(0, 'Yer sayfanın dışında.').max(ISARET_KOORDINAT_SINIRI, 'Yer sayfanın dışında.');
const renk = z.enum(TOPLANTI_ISARET_RENKLERI, 'Renk geçersiz.');
export const isaretSemasi = z.discriminatedUnion('tur', [
  z.object({ tur: z.literal('raptiye'), x: koordinat, y: koordinat, renk }),
  z.object({ tur: z.literal('ok'), x0: koordinat, y0: koordinat, x1: koordinat, y1: koordinat, renk })
    .refine((i) => Math.hypot(i.x1 - i.x0, i.y1 - i.y0) >= ISARET_EN_KISA, 'Ok çok kısa.'),
  z.object({ tur: z.literal('daire'), x: koordinat, y: koordinat, g: koordinat, y2: koordinat, renk })
    .refine((i) => i.g >= ISARET_EN_KISA && i.y2 >= ISARET_EN_KISA, 'Daire çok küçük.'),
  z.object({
    tur: z.literal('cizgi'),
    noktalar: z.array(z.tuple([koordinat, koordinat])).min(2, 'Çizgi çok kısa.').max(ISARET_NOKTA_SINIRI, `Çizgi en çok ${String(ISARET_NOKTA_SINIRI)} nokta olabilir.`),
    renk,
  }).refine((i) => i.noktalar.reduce((t, n, k) => (k === 0 ? 0 : t + Math.hypot(n[0] - i.noktalar[k - 1]![0], n[1] - i.noktalar[k - 1]![1])), 0) >= ISARET_EN_KISA, 'Çizgi çok kısa.'),
  z.object({ tur: z.literal('yazi'), x: koordinat, y: koordinat, metin: zorunluMetin(ISARET_YAZI_SINIRI, 'Yazı boş.'), renk }),
]);
export type ToplantiIsareti = z.output<typeof isaretSemasi>;
const isaretNotu = z.string().trim().max(ISARET_NOT_SINIRI, `En çok ${String(ISARET_NOT_SINIRI)} karakter olur.`).nullish().transform((d) => (d ? d : null));
// 4129-4: 3B modelde yüzeye raptiye. Nokta ve yüzey yönü modelin kendi koordinatındadır (STEP birimi); kamera notla saklanır, not
// seçilince model o açıya döner. Noktanın modelin kutusunda olması ekranda denetlenir (kutu sunucuda bilinmez); sunucu sonlu ve
// sınırlı sayı, sıfır olmayan yüzey yönü ve hedefin üstünde durmayan kamera ister (ortak/cizim/isaret/raptiye3b.ts ile aynı).
export const ISARET_3B_SINIRI = 1e7;
const eksen = z.number().finite('Yer geçersiz.').min(-ISARET_3B_SINIRI, 'Yer geçersiz.').max(ISARET_3B_SINIRI, 'Yer geçersiz.');
const vektor = z.tuple([eksen, eksen, eksen]);
const uzunluk = (v: readonly number[]): number => Math.hypot(...v);
export const ucBoyutSemasi = z.object({
  nokta: vektor,
  normal: vektor.refine((v) => uzunluk(v) > 1e-9, 'Yüzey yönü geçersiz.'),
  kamera: z.object({ konum: vektor, hedef: vektor }).refine((k) => uzunluk(k.konum.map((n, i) => n - k.hedef[i]!)) > 1e-9, 'Görüş açısı geçersiz.'),
});
export type UcBoyutluRaptiye = z.output<typeof ucBoyutSemasi>;
export const isaretParametresi = z.object({ id: kimlikParametresi, cizimId: kimlikParametresi, isaretId: kimlikParametresi });
// PDF işareti sayfa ve işaretle, 3B raptiye ucBoyut ile gelir; ikisi birden gelmez (tablonun pdf_ya_da_3b kısıtı).
export const isaretEkleGovdesi = z.union([
  z.strictObject({ sayfa: z.number().int().min(1).max(100000), isaret: isaretSemasi, not: isaretNotu }),
  z.strictObject({ ucBoyut: ucBoyutSemasi, not: isaretNotu }),
]);
export const isaretDegistirGovdesi = z.union([
  z.strictObject({ isaret: isaretSemasi, not: isaretNotu, ...beklenenSurum }),
  z.strictObject({ ucBoyut: ucBoyutSemasi, not: isaretNotu, ...beklenenSurum }),
]);
export const isaretSilGovdesi = z.object({ ...beklenenSurum });
export const toplantiIsaretiSemasi = z.object({
  id: z.number().int(),
  cizimId: z.number().int(),
  sayfa: z.number().int(),
  isaret: isaretSemasi,
  not: z.string().nullable(),
  yazan: kisiSemasi,
  yazildi: zamanSemasi,
  surum: surumSemasi,
  // Yazan kendi işaretini tutanak açıkken değiştirir ve siler (TOP-13 not kuralı).
  degistirebilir: z.boolean(),
});
export type ToplantiIsaretiKaydi = z.output<typeof toplantiIsaretiSemasi>;
export const toplantiRaptiye3BSemasi = z.object({
  id: z.number().int(),
  cizimId: z.number().int(),
  ucBoyut: ucBoyutSemasi,
  not: z.string().nullable(),
  yazan: kisiSemasi,
  yazildi: zamanSemasi,
  surum: surumSemasi,
  degistirebilir: z.boolean(),
});
export type ToplantiRaptiye3B = z.output<typeof toplantiRaptiye3BSemasi>;
export const toplantiIsaretleriCevabi = z.object({
  durum: z.enum(['tamam', 'yetkisiz']),
  // PDF işaretleri (teknik resim); 3B modelde boştur.
  isaretler: z.array(toplantiIsaretiSemasi),
  // 3B model raptiyeleri (4129-4), konma sırasıyla; PDF'te boştur.
  raptiyeler3B: z.array(toplantiRaptiye3BSemasi),
  // yaz: işaret ekler (toplantilar.yaz, çizim okuma işlemi ve açık tutanak).
  izinler: z.object({ yaz: z.boolean() }),
});
export type ToplantiIsaretleriCevabi = z.output<typeof toplantiIsaretleriCevabi>;
export type IsaretEkleGovdesi = z.input<typeof isaretEkleGovdesi>;
