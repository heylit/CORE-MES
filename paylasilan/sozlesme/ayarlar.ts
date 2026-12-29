import { z } from 'zod';
import { agAraligiHatasi } from '../ag-araligi.ts';
import { FIRMA_ADI_EN_UZUN, FIRMA_KODU_ILETISI, firmaKoduGecerliMi } from '../firma-kodu.ts';
import { METIN_BICIMLERI } from '../ayar-tanimi.ts';
import type { AyarTanimi } from '../ayar-tanimi.ts';
import { gizli } from '../gizli.ts';
import { istekKimligiMi } from '../istek-kimligi.ts';
import { enUzunNumara, kalipHatasi } from '../numara.ts';
import { kayitIziSemasi } from '../kayit-izi.ts';
import { beklenenSurum, surumSemasi } from '../surum.ts';
import { lsv2ListesiHatasi } from '../lsv2-makineleri.ts';
import { mesaiPenceresiHatasi, rolKodlariHatasi } from '../mesai-penceresi.ts';
import { tarihAraligiHatasi } from '../tarih-araligi.ts';
import { SIFIRLAMA_ONAY_METNI, TEMIZLIK_EN_COK_KOK, TEMIZLIK_ONAY_METNI, TEMIZLIK_TURLERI } from '../veri-temizleme.ts';
import { zamanSemasi } from '../zaman.ts';

export const SAYI_ONDALIK_EN_COK = 6;

// Kesir basamağı sayısı ondalık sınırını aşmıyorsa değer o basamağa yuvarlanınca değişmez.
const basamakUyar = (deger: number, ondalik: number): boolean => Number(deger.toFixed(ondalik)) === deger;

const sayiBicimi = (deger: number, ondalik: number): string =>
  deger.toLocaleString('tr-TR', { maximumFractionDigits: ondalik });

export function uzunKalipReddi(kalip: string, enUzun: number): string | null {
  const uzunluk = enUzunNumara(kalip);
  return uzunluk === null || uzunluk <= enUzun ? null
    : `Bu kalıpla numara ${uzunluk} karaktere çıkabilir; en çok ${enUzun} olabilir. {YYYY} yerine {YY} ya da daha kısa önek kullanın.`;
}

// Yazılan ve saklanan değer tanımın türü ve sınırlarıyla doğrulanır; yeni tür buraya şemasıyla girer.
export function ayarDegerSemasi(tanim: AyarTanimi): z.ZodType<boolean | number | string | null> {
  if (tanim.tur === 'numara') {
    const { alanlar } = tanim;
    return z
      .string({ error: (s) => (s.input === undefined ? 'Değer zorunlu.' : 'Bu ayar numara kalıbıdır.') })
      .superRefine((kalip, ctx) => {
        const hata = kalipHatasi(kalip, alanlar);
        if (hata !== null) { ctx.addIssue({ code: z.ZodIssueCode.custom, message: hata }); return; }
        const uzun = tanim.enUzun === undefined ? null : uzunKalipReddi(kalip, tanim.enUzun);
        if (uzun !== null) ctx.addIssue({ code: z.ZodIssueCode.custom, message: uzun });
      });
  }
  if (tanim.tur === 'secim') {
    const degerler = tanim.secenekler.map((s) => s.deger);
    return z
      .string({ error: (s) => (s.input === undefined ? 'Değer zorunlu.' : 'Bu ayar listedeki seçeneklerden biri olabilir.') })
      .refine((d) => degerler.includes(d), 'Bu değer listede yok.');
  }
  if (tanim.tur === 'boolean') {
    return z.boolean({ error: (s) => (s.input === undefined ? 'Değer zorunlu.' : 'Bu ayar yalnız açık ya da kapalı olabilir.') });
  }
  if (tanim.tur === 'metin') {
    // Baştaki ve sondaki boşluk saklanmaz: aynı görünen iki metin ayrı değer sayılmasın.
    const { bicim, bosOlabilir } = tanim;
    return z
      .string({ error: (s) => (s.input === undefined ? 'Değer zorunlu.' : 'Bu ayar yalnız metin olabilir.') })
      .trim()
      .min(bosOlabilir === true ? 0 : 1, 'Metin boş olamaz.')
      .max(tanim.enUzun, `En çok ${String(tanim.enUzun)} karakter olabilir.`)
      .superRefine((metin, ctx) => {
        const hata = bicim === 'ag-araligi' ? agAraligiHatasi(metin) : bicim === 'tarih-araligi' ? tarihAraligiHatasi(metin)
          : bicim === 'lsv2-makineleri' ? lsv2ListesiHatasi(metin) : bicim === 'mesai-penceresi' ? mesaiPenceresiHatasi(metin)
            : bicim === 'rol-kodlari' ? rolKodlariHatasi(metin) : null;
        if (hata !== null) ctx.addIssue({ code: z.ZodIssueCode.custom, message: hata });
      });
  }
  const { enAz, enCok, ondalik } = tanim;
  return z
    .number({ error: (s) => (s.input === undefined ? 'Değer zorunlu; boş bırakmak için null gönderin.' : 'Bu ayar sayı ya da boş olabilir.') })
    .finite('Bu ayar sayı ya da boş olabilir.')
    .min(enAz, `En az ${sayiBicimi(enAz, ondalik)} olabilir.`)
    .max(enCok, `En çok ${sayiBicimi(enCok, ondalik)} olabilir.`)
    .refine((d) => basamakUyar(d, ondalik), ondalik === 0 ? 'Tam sayı olmalı.' : `En çok ${ondalik} ondalık basamak olabilir.`)
    .nullable();
}

export const ayarParametresi = z.object({ anahtar: z.string().max(80) });

// Değerin türü anahtara bağlıdır; gövde şeması onu bilemez, tanıma göre serviste doğrulanır.
// `beklenen`: ekranın gördüğü değer (ayarın sürümü yerine). Saklanan değer ondan farklıysa komut 409 alır; iki yönetici
// birbirinin değişikliğini habersiz ezmez. Verilmezse denetlenmez (betik ve başka modülün testi gibi değeri bilmeyen çağıran).
export const ayarDegistirGovdesi = z.object({ deger: z.unknown(), beklenen: z.unknown().optional() });

// Saklanan değer tanımın türüne uymuyorsa `gecersiz` gelir ve değer null'dur; üstüne yazmak onarır.
// `degistirenEkran`: başka kayıtlarla birlikte değişen ayar burada yalnız okunur; değiştiren ekranın adı gelir.
// `varsayilan`: koddaki tanımın değeridir, kayıtlı değer değildir; ekran değiştirilmiş ayarı bununla bulur ve geri döndürür.
const ayarOrtak = {
  anahtar: z.string(), baslik: z.string(), aciklama: z.string(), gecersiz: z.literal(true).optional(), degistirenEkran: z.string().optional(),
};

export const ayarSemasi = z
  .discriminatedUnion('tur', [
    z.object({ ...ayarOrtak, tur: z.literal('boolean'), deger: z.boolean().nullable(), varsayilan: z.boolean().optional() }),
    z.object({
      ...ayarOrtak,
      tur: z.literal('sayi'),
      deger: z.number().finite().nullable(),
      varsayilan: z.number().finite().nullable().optional(),
      enAz: z.number().finite(),
      enCok: z.number().finite(),
      ondalik: z.number().int().min(0).max(SAYI_ONDALIK_EN_COK),
      bicim: z.literal('kisi').optional(),
    }),
    z.object({
      ...ayarOrtak, tur: z.literal('metin'), deger: z.string().nullable(), varsayilan: z.string().optional(), enUzun: z.number().int().positive(),
      bosOlabilir: z.literal(true).optional(), bicim: z.enum(METIN_BICIMLERI).optional(),
    }),
    // Değer kalıptır; alanlar kalıpta kullanılabilen belge alanlarıdır (zaman alanları ve sayaç her belgede vardır).
    z.object({ ...ayarOrtak, tur: z.literal('numara'), deger: z.string().nullable(), varsayilan: z.string().optional(), alanlar: z.array(z.string()) }),
    z.object({
      ...ayarOrtak, tur: z.literal('secim'), deger: z.string().nullable(), varsayilan: z.string().optional(), secenekler: z.array(z.object({ deger: z.string(), etiket: z.string() })),
    }),
  ])
  // Açık-kapalı, metin, numara ve seçim ayarının boş değeri yoktur; null yalnız okunamayan saklanan değerdir.
  .refine((ayar) => ayar.tur === 'sayi' || ayar.deger !== null || ayar.gecersiz === true, { path: ['deger'], message: 'Değer zorunlu.' });

export const ayarlarCevabi = z.object({ ayarlar: z.array(ayarSemasi) });

// 3747: numara kalıplarının bu dönemdeki sayaçları. Dönem kayıtlı kalıptan ve atölyenin saatinden çıkar; firmasız kalıpta firmaKodu null.
// Sayaç verilen son sıradır: çakışan numara atlanınca da ilerler, son verilen numarayla aynı olmayabilir. Hiç numara verilmemiş
// kalıbın sayaç listesi boştur.
export const numaraSayaclariCevabi = z.object({
  yil: z.number().int(),
  ay: z.number().int().min(1).max(12),
  numaralar: z.array(z.object({
    anahtar: z.string(),
    modul: z.string(),
    sifirlanma: z.enum(['ay', 'yil', 'hep']),
    sayaclar: z.array(z.object({ firmaKodu: z.string().nullable(), sonSira: z.number().int().positive() })),
  })),
});
export type NumaraSayaclariCevabi = z.output<typeof numaraSayaclariCevabi>;

// Kapalı sayfa yolları (KAPATILABILIR_YOLLAR'dan); boş liste her sayfanın açık olduğudur.
export const kapaliSayfalarCevabi = z.object({ kapali: z.array(z.string()) });
// Yazma tek sayfadır: eski ya da yarım yüklenmiş liste gönderen ekran öteki sayfaları açıp kapatamaz.
export const kapaliSayfalarGovdesi = z.object({ yol: z.string().max(200), kapali: z.boolean() });
export type KapaliSayfalarCevabi = z.output<typeof kapaliSayfalarCevabi>;
export type KapaliSayfalarGovdesi = z.input<typeof kapaliSayfalarGovdesi>;

// İş akışları (3874 a): yöneticinin Akış haritası'nda düzenlediği akışlar. null: koddaki varsayılan akışlar geçer.
// Tanım yetki vermez: kişi adımı yalnız sayfası kendisine açıksa görür. Simgeyi tanımayan istemci yedek simge çizer.
const akisSimgesi = z.string().regex(/^[a-z][a-z0-9-]{0,29}$/, 'Simge adı geçersiz.');
export const isAkisiAdimiSemasi = z.object({
  yol: z.string().max(200).regex(/^\/[a-z0-9/-]*$/, 'Adım bir sayfa yolu olmalı.'),
  ad: z.string().trim().min(1, 'Adım adı boş olamaz.').max(30, 'Adım adı en çok 30 karakter.'),
  simge: akisSimgesi,
});
export const isAkisiSemasi = z.object({
  anahtar: z.string().regex(/^[a-z0-9-]{1,40}$/),
  ad: z.string().trim().min(1, 'Akış adı boş olamaz.').max(40, 'Akış adı en çok 40 karakter.'),
  simge: akisSimgesi,
  adimlar: z.array(isAkisiAdimiSemasi).min(2, 'Akışta en az iki adım olmalı.').max(12, 'Akışta en çok 12 adım olur.'),
});
export const isAkislariCevabi = z.object({ akislar: z.array(isAkisiSemasi).nullable() });
// Tüm liste birlikte yazılır; beklenen, ekranın okuduğu listedir (başka yönetici arada kaydettiyse 409). null varsayılana döner.
export const isAkislariGovdesi = z.object({
  akislar: z.array(isAkisiSemasi).max(12, 'En çok 12 akış olur.').nullable(),
  beklenen: z.array(isAkisiSemasi).nullable(),
});
export type IsAkisiTanimi = z.output<typeof isAkisiSemasi>;
export type IsAkislariCevabi = z.output<typeof isAkislariCevabi>;
export type IsAkislariGovdesi = z.input<typeof isAkislariGovdesi>;

export type Ayar = z.output<typeof ayarSemasi>;

// Girişten sonraki karşılama: her oturum okur, kabuk çizer. Kapalıyken metin yine gelir; çizilmez.
const saat = z.number().int().min(0).max(23);
const isoGun = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const tarihAraligi = z.object({ bas: isoGun, bit: isoGun });
export const karsilamaCevabi = z.object({
  acik: z.boolean(),
  metin: z.string(),
  geceMetni: z.string(),
  gunduzBaslangic: saat,
  geceBaslangic: saat,
  // Kart 2232 (kullanıcı kararı R3): günün sözü ve özel gün notu kurum genelinde açılıp kapanır.
  sozAcik: z.boolean(),
  gunNotuAcik: z.boolean(),
  // Dini bayramların bu yılki günleri (ISO); yönetici her yıl girer, girilmemiş ya da okunamayan aralık null'dur.
  ramazanBayrami: tarihAraligi.nullable(),
  kurbanBayrami: tarihAraligi.nullable(),
});
export type KarsilamaCevabi = z.output<typeof karsilamaCevabi>;

// Hareket dili ve açılış (kullanıcı isteği 2026-10-14): her oturum okur, kabuk uygular. Cihazın performans modu ikisini de
// geçersiz kılar (istemcide); ayar kurumun seçimidir.
// kapali: geçiş, animasyon, cam bulanıklığı ve açılış gösterisi hiç yok (kullanıcı isteği 2026-10-15, takılmayı ayırmak için).
export const HAREKET_SEVIYELERI = ['kapali', 'sade', 'orta', 'cesur', 'ultra'] as const;
export const ACILIS_TURLERI = ['yok', 'tezgah', 'talas', 'lazer', 'cmm', 'dokum', '3b', 'rastgele'] as const;
export const GECIS_HIZLARI = ['hizli', 'normal', 'yavas'] as const;
// Ayar anahtarı `kabuk.etki-<ad>`; istemcideki liste (ortak/veri/etki.ts) bununla aynıdır.
export const ETKILER = ['grafik-hareket', 'deger-balonu', 'dalga', 'pencere-kayma', 'pencere-cekme', 'sekme-cizgi', 'menu-gecis', 'bildirim-kayma', 'tablo-iskelet', 'kopyala', 'canli-vurgu', 'yukleme-cizgisi', 'hata-odagi', 'toplu-islem', 'kisayol-yardimi', 'kaydedildi', 'yapiskan-baslik', 'takilma-korumasi'] as const;
export type Etki = (typeof ETKILER)[number];
export const gorunumCevabi = z.object({
  hareket: z.enum(HAREKET_SEVIYELERI),
  acilis: z.enum(ACILIS_TURLERI),
  // Saniye; ayar boşsa gösteri kendi süresiyle oynar.
  acilisSuresi: z.number().min(0.5).max(5).nullable(),
  gecisHizi: z.enum(GECIS_HIZLARI),
  // Etkileşim etkileri (kart 2086): her biri kurumca kapatılabilir; true açık. Sunucu hep yazar; alan yoksa (eski sunucu)
  // istemci hepsini açık sayar.
  etkiler: z.object({
    'grafik-hareket': z.boolean(), 'deger-balonu': z.boolean(), dalga: z.boolean(),
    'pencere-kayma': z.boolean(), 'pencere-cekme': z.boolean(), 'sekme-cizgi': z.boolean(), 'menu-gecis': z.boolean(), 'bildirim-kayma': z.boolean(), 'tablo-iskelet': z.boolean(), 'kopyala': z.boolean(), 'canli-vurgu': z.boolean(), 'yukleme-cizgisi': z.boolean(), 'hata-odagi': z.boolean(), 'toplu-islem': z.boolean(), 'kisayol-yardimi': z.boolean(), 'kaydedildi': z.boolean(), 'yapiskan-baslik': z.boolean(), 'takilma-korumasi': z.boolean(),
  }).optional(),
});
export type GorunumCevabi = z.output<typeof gorunumCevabi>;
export type HareketSeviyesi = (typeof HAREKET_SEVIYELERI)[number];
export type AcilisTuru = (typeof ACILIS_TURLERI)[number];
export type GecisHizi = (typeof GECIS_HIZLARI)[number];

// Kurumun adı: her oturum okur; modül başlıkları ve belgeler bununla yazılır.
export const kurumCevabi = z.object({ ad: z.string() });
export type KurumCevabi = z.output<typeof kurumCevabi>;
// Giriş ekranının açılış sesi (kartlar 2175, 2230b): oturumsuz okunur, cevapta yalnız açık/kapalı ve ses düzeyi vardır.
export const girisSesiCevabi = z.object({ acik: z.boolean(), duzey: z.number().min(0).max(100) });
export type GirisSesiCevabi = z.output<typeof girisSesiCevabi>;
export type AyarlarCevabi = z.output<typeof ayarlarCevabi>;
export type AyarDegistirGovdesi = z.input<typeof ayarDegistirGovdesi>;

// Kurum logosu kabuğun sol üstünde durur. Resim veri adresi olarak ayar deposunda saklanır (dosya dizini, göç yok);
// sınır, denetim kaydına tam giren gövdeyi küçük tutar. SVG alınmaz: betik taşıyabilen biçim kabuğa girmez.
export const KURUM_LOGOSU_EN_COK = 200_000;
const LOGO_BICIMI = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
export const kurumLogosuSemasi = z
  .string()
  .max(KURUM_LOGOSU_EN_COK, 'Logo en çok 140 KB olabilir.')
  .regex(LOGO_BICIMI, 'Logo PNG, JPEG ya da WebP olmalı.');
// null: logo yok (kaldırıldı ya da hiç yüklenmedi).
export const kurumLogosuCevabi = z.object({ logo: kurumLogosuSemasi.nullable() });
export const kurumLogosuGovdesi = z.object({ logo: kurumLogosuSemasi.nullable() });

export type KurumLogosuCevabi = z.output<typeof kurumLogosuCevabi>;
export type KurumLogosuGovdesi = z.input<typeof kurumLogosuGovdesi>;

// Güncelleme paketi (kart #870): internete kapalı sunucuya ayarlardan yüklenir, imzası doğrulanır.
// Kanal paketi alır ve saklar; uygulamayı güncelleyici yapar (kart #1210). Sınırlar sabittir; değiştirmek kod ve karar ister.
export const GUNCELLEME_PARCASI = 512 * 1024;
// 300 MB: paket ~174 MB (09.11) ve büyüyor; güncelleyici paketi bütün belleğe okur, sunucu belleği bilinene kadar sınır ölçülü (2419).
export const AZAMI_GUNCELLEME = 300 * 1024 * 1024;
export const AZAMI_GUNCELLEME_PARCA_SAYISI = AZAMI_GUNCELLEME / GUNCELLEME_PARCASI;

// Kimliği istemci üretir (UUID); yükleme onu açan kişiye aittir.
export const guncellemeYuklemeParametresi = z.object({
  kimlik: z.string().refine(istekKimligiMi, 'Yükleme kimliği UUID olmalı.').transform((k) => k.toLowerCase()),
});
export const guncellemeParcasiGovdesi = z.object({
  boyut: z.number().int().positive().max(AZAMI_GUNCELLEME, 'Paket en çok 300 MB olabilir.'),
  sira: z.number().int().nonnegative().max(AZAMI_GUNCELLEME_PARCA_SAYISI - 1),
  veri: z.string().min(1).max(Math.ceil(GUNCELLEME_PARCASI / 3) * 4).regex(/^[A-Za-z0-9+/]*={0,2}$/, 'Parça base64 olmalı.'),
});
export const guncellemeParcasiCevabi = z.object({ alinan: z.number().int().nonnegative(), toplam: z.number().int().positive() });

// Paket hazırlanırken alınan bilinen açık taraması (2163, 2160-5 b): yalnız seviye sayıları. Paket ve açık adı taşınmaz; depo açık.
// canli: sunucuda çalışan üretim paketleri; tum: geliştirme araçları dahil bütün ağaç. Tarama çalışmazsa paket yine yazılır (2163-1 a).
const taramaSayisi = z.number().int().nonnegative();
export const paketTaramaSayilari = z.object({ kritik: taramaSayisi, yuksek: taramaSayisi, orta: taramaSayisi, dusuk: taramaSayisi });
export const paketTaramasiSemasi = z.discriminatedUnion('durum', [
  z.object({ durum: z.literal('tamam'), zaman: zamanSemasi, canli: paketTaramaSayilari, tum: paketTaramaSayilari }),
  z.object({ durum: z.literal('yapilamadi'), zaman: zamanSemasi }),
]);
export type PaketTaramaSayilari = z.output<typeof paketTaramaSayilari>;
export type PaketTaramasi = z.output<typeof paketTaramasiSemasi>;

// Paketin imzalı bildirimi: sürüm, commit, derleme zamanı, içindeki göçler. Doğrulanmamış paket listeye girmez.
export const guncellemePaketiSemasi = z.object({
  surum: z.string(),
  commit: z.string().regex(/^[0-9a-f]{40}$/),
  tarih: zamanSemasi,
  gocler: z.array(z.string()),
  not: z.string().nullable(),
  // Kart #886'dan önceki paketlerin bildiriminde yoktur.
  degisiklikler: z.array(z.string()).prefault([]),
  // degisiklikler'in başladığı yayın; ilk yayında ve 1065'ten önceki paketlerde null.
  oncekiYayin: z.string().nullable().prefault(null),
  // 2163'ten önceki paketlerde yoktur: ekranda "Tarama yok".
  tarama: paketTaramasiSemasi.nullable().prefault(null),
  boyut: z.number().int().positive(),
  yukleyenId: z.number().int(),
  yuklenme: zamanSemasi,
});
// kanal: acik ya da neden kapalı olduğu. Kapalı kanalda liste boştur; yükleme reddedilir.
export const GUNCELLEME_KANAL_DURUMLARI = ['acik', 'dizin-yok', 'anahtar-yok', 'anahtar-gecersiz'] as const;
// Paketi uygulama (kart #1210): uygulamayı sunucunun dışındaki güncelleyici yapar. guncelleyici false ise sunucu onunla
// açılmamıştır, Uygula reddedilir. uygulanamaz: paketin neden uygulanamadığı (çalışan sürüm, geri gitme); null ise uygulanabilir.
// atlama: değişiklik listesi çalışan sürümden başlamıyorsa aradaki yayınların listede olmadığını söyler; null ise liste tamdır.
export const guncellemeListePaketi = guncellemePaketiSemasi.extend({
  uygulanamaz: z.string().nullable(), silinemez: z.string().nullable(), atlama: z.string().nullable(),
});
// Güncelleyicinin kurduğu sürüm klasörü. surum ve tarih, paketi hâlâ duruyorsa onun bildiriminden gelir; yoksa null.
// silinemez: neden silinemediği (çalışan ya da kuruluyor); null ise silinebilir.
export const guncellemeKuruluSurum = z.object({
  commit: z.string().regex(/^[0-9a-f]{40}$/),
  surum: z.string().nullable(),
  tarih: zamanSemasi.nullable(),
  calisan: z.boolean(),
  silinemez: z.string().nullable(),
});
export const GUNCELLEME_UYGULAMA_SONUCLARI = ['kuruldu', 'geri-alindi', 'basarisiz'] as const;
export const guncellemeUygulamaSonucu = z.object({
  commit: z.string().regex(/^[0-9a-f]{40}$/),
  surum: z.string(),
  sonuc: z.enum(GUNCELLEME_UYGULAMA_SONUCLARI),
  adim: z.string().nullable(),
  hata: z.string().nullable(),
  baslangic: zamanSemasi,
  bitis: zamanSemasi,
});
// Uygulama geçmişinin bir satırı: sonuç ve uygulamadan önce çalışan sürüm (yayın adı, yoksa commit; ilk kurulumda bilinmeyebilir).
export const guncellemeGecmisKaydi = guncellemeUygulamaSonucu.extend({ onceki: z.string().nullable() });
export const guncellemeUygulamaIstegi = z.object({ commit: z.string().regex(/^[0-9a-f]{40}$/), isteyenId: z.number().int(), istenme: zamanSemasi });
export const guncellemePaketleriCevabi = z.object({
  kanal: z.enum(GUNCELLEME_KANAL_DURUMLARI),
  paketler: z.array(guncellemeListePaketi),
  guncelleyici: z.boolean(),
  calisan: z.object({ commit: z.string().nullable(), surum: z.string().nullable(), tarih: zamanSemasi.nullable() }),
  // Güncelleyicinin henüz almadığı istek; varken yeni istek reddedilir.
  bekleyen: guncellemeUygulamaIstegi.nullable(),
  // Güncelleyicinin aldığı ve şu an uyguladığı istek.
  uygulaniyor: guncellemeUygulamaIstegi.nullable(),
  surumler: z.array(guncellemeKuruluSurum),
  sonUygulama: guncellemeUygulamaSonucu.nullable(),
  // Yeniden eskiye; sunucudaki dosyadaki son GUNCELLEME_GECMISI_EN_COK kayıt.
  gecmis: z.array(guncellemeGecmisKaydi),
  // Güncelleyicinin kurmadan önce yedek alacağı klasör (seçilen, yoksa TMIV2_YEDEK_DIZINI); klasör sunucuda yoksa Uygula reddedilir.
  yedek: z.object({ dizin: z.string().nullable(), hazir: z.boolean() }),
});
export const guncellemeUygulaParametresi = z.object({ commit: z.string().regex(/^[0-9a-f]{40}$/, 'Commit 40 haneli olmalı.') });
export const guncellemeSilCevabi = z.object({ commit: z.string().regex(/^[0-9a-f]{40}$/) });

export type GuncellemeParcasiGovdesi = z.input<typeof guncellemeParcasiGovdesi>;
export type GuncellemeParcasiCevabi = z.output<typeof guncellemeParcasiCevabi>;
export type GuncellemePaketi = z.output<typeof guncellemePaketiSemasi>;
export type GuncellemePaketleriCevabi = z.output<typeof guncellemePaketleriCevabi>;
export type GuncellemeKanali = (typeof GUNCELLEME_KANAL_DURUMLARI)[number];
export type GuncellemeListePaketi = z.output<typeof guncellemeListePaketi>;
export type GuncellemeKuruluSurum = z.output<typeof guncellemeKuruluSurum>;
export type GuncellemeUygulamaIstegi = z.output<typeof guncellemeUygulamaIstegi>;
export type GuncellemeUygulamaSonucu = z.output<typeof guncellemeUygulamaSonucu>;
export type GuncellemeGecmisKaydi = z.output<typeof guncellemeGecmisKaydi>;
export const GUNCELLEME_GECMISI_EN_COK = 50;

// Sunucuyu ekrandan yeniden başlatma: sunucu kendini kapatır, bekçi (araclar/bekci.ts) yeniden açar ve .env yeniden okunur.
// "bekci": sunucunun üst süreçlerinde bekçi var mı; yoksa kapanan sunucu kendiliğinden açılmaz ve istek reddedilir.
export const BEKCI_DURUMLARI = ['var', 'yok', 'bilinmiyor'] as const;
export const sunucuSureciCevabi = z.object({
  bekci: z.enum(BEKCI_DURUMLARI),
  // Güncelleme istendi ya da kuruluyor: o bitmeden yeniden başlatma reddedilir.
  guncellemeSuruyor: z.boolean(),
  // Bu sunucu sürecinin açıldığı an; ekran yeniden açılışı bunun değişmesinden anlar.
  acilis: zamanSemasi,
});
export const yenidenBaslatCevabi = z.object({ istenme: zamanSemasi, acilis: zamanSemasi });
export type SunucuSureciCevabi = z.output<typeof sunucuSureciCevabi>;
export type YenidenBaslatCevabi = z.output<typeof yenidenBaslatCevabi>;
export type BekciDurumu = (typeof BEKCI_DURUMLARI)[number];

// Veritabanı yedeği (kart #1205): sunucu her gece pg_dump ile dosyaya alır, ayarlardan elle de alınır ve indirilir.
// Dosya adı veritabanı, UTC zamanı ve türü taşır; zaman adla okunur, dosya tarihine güvenilmez (kopyalanınca değişir).
export const YEDEK_TURLERI = ['gece', 'elle'] as const;
export const YEDEK_ADI = /^(tmiv2(?:_[a-z0-9_]+)?)-(\d{8}T\d{6}Z)-(gece|elle)\.dump$/;
export const yedekParametresi = z.object({ ad: z.string().max(120).regex(YEDEK_ADI, 'Yedek adı geçersiz.') });
// İndirme iki adımdır (kullanıcı kararı 145 a): izin komutu denetim kaydına düşer, indirme o izinle bir kez yapılır.
export const yedekIndirmeIzniCevabi = z.object({ izin: z.string() });
export const yedekIndirSorgusu = z.object({ izin: z.string().min(1).max(100) });
export const yedekSemasi = z.object({
  ad: z.string(),
  tur: z.enum(YEDEK_TURLERI),
  zaman: zamanSemasi,
  boyut: z.number().int().nonnegative(),
});
// Yedek klasörü ekrandan seçilir (kart #1205 eki); boş bırakılırsa sunucunun TMIV2_YEDEK_DIZINI değeri geçerlidir.
export const YEDEK_DIZINI_KAYNAKLARI = ['ayar', 'ortam'] as const;
export const YEDEK_DIZINI_EN_UZUN = 500;
export const yedekDiziniGovdesi = z.object({
  dizin: z.string().trim().min(1, 'Klasör yolu boş olamaz.').max(YEDEK_DIZINI_EN_UZUN, 'Klasör yolu en çok 500 karakter olabilir.').nullable(),
});
export const yedekDiziniCevabi = z.object({ dizin: z.string().nullable(), kaynak: z.enum(YEDEK_DIZINI_KAYNAKLARI).nullable() });
// durum: acik ya da neden kapalı olduğu. Kapalı durumda liste boştur; yedek alınmaz.
export const YEDEK_DURUMLARI = ['acik', 'dizin-yok', 'anahtar-yok'] as const;
// PostgreSQL sürüm denetimi (2305-1 b): sunucunun ana sürümü uygulamanın kendi bağlantısıyla (SELECT version()), pg_dump'ınki
// `--version` ile okunur. Ekrandan seçilmez, yalnız gösterilir. Okunamayan değer null'dır; uyumlu yalnız ikisi okunup ana sürümleri
// eşitse true'dur, değilse yedek alınmaz ve neden ileti'de yazar.
export const pgSurumuSemasi = z.object({
  sunucu: z.number().int().positive().nullable(),
  sunucuMetni: z.string().nullable(),
  pgDump: z.number().int().positive().nullable(),
  pgDumpYolu: z.string().nullable(),
  uyumlu: z.boolean(),
  ileti: z.string().nullable(),
});
export const yedekListesi = z.object({
  durum: z.enum(YEDEK_DURUMLARI),
  // Gece yedeğinin tesis saati ve saklama kuralı; ekran bunları açıklamada yazar.
  saat: z.number().int(),
  saklamaGun: z.number().int(),
  enAzKalan: z.number().int(),
  // Bu süreçte süren yedek; yoksa null.
  suruyor: z.object({ tur: z.enum(YEDEK_TURLERI), baslangic: zamanSemasi }).nullable(),
  // Bu süreçteki son başarısız yedek; sonra başarılı yedek alındıysa null.
  sonHata: z.object({ zaman: zamanSemasi, ileti: z.string() }).nullable(),
  yedekler: z.array(yedekSemasi),
  // Geçerli klasör ve nereden geldiği: ekranda seçilen (ayar) ya da sunucu ortamı (TMIV2_YEDEK_DIZINI); ikisi de yoksa null.
  dizin: z.string().nullable(),
  kaynak: z.enum(YEDEK_DIZINI_KAYNAKLARI).nullable(),
  // Denetlenmediyse (veritabanı bağlantısı verilmeden listelendi) null; alanı göndermeyen sunucuda yok.
  pgSurumu: pgSurumuSemasi.nullable().optional(),
});
// Yedeğin büyüyen veritabanıyla isteyeceği yer (kart 1763). Gereken: son yedeğin boyu çarpı saklamada aynı anda duran yedek sayısı;
// mevcut yedekler döndükçe yerini bıraktığı için karşılaştırma boş yer artı mevcut toplamla yapılır. Bilinmeyen değer null'dır.
export const yedekAlani = z.object({
  sonBoyut: z.number().int().nonnegative().nullable(),
  adet: z.number().int().positive(),
  gereken: z.number().int().nonnegative().nullable(),
  mevcut: z.number().int().nonnegative(),
  bosYer: z.number().int().nonnegative().nullable(),
  yetmiyor: z.boolean(),
});
// Ortak dosya deposu veritabanında durur ve her gece yedeğine girer: dolduğunda yedek de o kadar büyür.
export const dosyaDeposuDurumu = z.object({
  bayt: z.number().int().nonnegative(),
  sinir: z.number().int().positive(),
  uyari: z.boolean(),
});
export const yedeklerCevabi = yedekListesi.extend({ alan: yedekAlani.nullable(), dosyaDeposu: dosyaDeposuDurumu });
export const yedekAlCevabi = z.object({ baslangic: zamanSemasi });

export type YedekTuru = (typeof YEDEK_TURLERI)[number];
export type YedekDurumu = (typeof YEDEK_DURUMLARI)[number];
export type Yedek = z.output<typeof yedekSemasi>;
export type PgSurumu = z.output<typeof pgSurumuSemasi>;
export type YedekListesi = z.output<typeof yedekListesi>;
export type YedekAlani = z.output<typeof yedekAlani>;
export type DosyaDeposuDurumu = z.output<typeof dosyaDeposuDurumu>;
export type YedeklerCevabi = z.output<typeof yedeklerCevabi>;
export type YedekAlCevabi = z.output<typeof yedekAlCevabi>;
export type YedekIndirmeIzniCevabi = z.output<typeof yedekIndirmeIzniCevabi>;
export type YedekDiziniGovdesi = z.input<typeof yedekDiziniGovdesi>;
export type YedekDiziniCevabi = z.output<typeof yedekDiziniCevabi>;
export type YedekDiziniKaynagi = (typeof YEDEK_DIZINI_KAYNAKLARI)[number];

// Güncelleyicinin uygulama adımları, sırasıyla (araclar/guncelleyici.ts Adim). "durdur"dan sonra sunucu kapalıdır:
// yedek, göç ve açılış canlı okunamaz; ekran bunları sunucu yeniden açılınca sonuçtan işaretler.
export const GUNCELLEME_ADIMLARI = ['dogrula', 'hazirla', 'durdur', 'yedek', 'goc', 'acilis'] as const;
export const guncellemeIlerlemesiCevabi = z.object({
  // Güncelleyicinin şu an uyguladığı paket ve adımı; uygulama yoksa null.
  suren: z.object({
    commit: z.string().regex(/^[0-9a-f]{40}$/),
    surum: z.string(),
    adim: z.enum(GUNCELLEME_ADIMLARI),
    baslangic: zamanSemasi,
  }).nullable(),
});
export type GuncellemeAdimi = (typeof GUNCELLEME_ADIMLARI)[number];
export type GuncellemeIlerlemesiCevabi = z.output<typeof guncellemeIlerlemesiCevabi>;

// Deneme verisi temizleme (3395 a): kök kayıt önce "Deneme" işaretlenir, etkisi görülür, yedek alınır, sonra yalnız işaretli ve
// kilitsiz kökler bağlı kayıtlarıyla silinir. Yalnız bayraklı yönetici (ayarlar.veri-temizle hiçbir role verilmez).
const temizlikKoku = z.object({ tur: z.enum(TEMIZLIK_TURLERI), kimlik: z.number().int().positive() });
export type TemizlikKoku = z.output<typeof temizlikKoku>;
const temizlikSecimi = z.array(temizlikKoku).min(1).max(TEMIZLIK_EN_COK_KOK);

const GUN = /^\d{4}-\d{2}-\d{2}$/;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
export const temizlikAdaylariSorgusu = z.object({
  tur: z.enum(TEMIZLIK_TURLERI),
  baslangic: z.string().regex(GUN).optional(),
  bitis: z.string().regex(GUN).optional(),
  kisi: z.coerce.number().int().positive().optional(),
  isaret: z.enum(['isaretli', 'hepsi']).default('hepsi'),
});
export const temizlikAdayi = z.object({
  kimlik: z.number().int(),
  no: z.string(),
  ad: z.string().nullable(),
  acan: z.string(),
  acilis: zamanSemasi,
  durum: z.string(),
  isaretli: z.boolean(),
});
export type TemizlikAdayi = z.output<typeof temizlikAdayi>;
export const temizlikAdaylariCevabi = z.object({
  adaylar: z.array(temizlikAdayi),
  // Süzgece uyan bütün satırlar; liste en çok TEMIZLIK_EN_COK_KOK satır taşır.
  toplam: z.number().int().nonnegative(),
  kisiler: z.array(z.object({ id: z.number().int(), ad: z.string() })),
});
export type TemizlikAdaylariCevabi = z.output<typeof temizlikAdaylariCevabi>;

export const temizlikIsaretGovdesi = z.object({ secim: temizlikSecimi, isaretli: z.boolean() });
export const temizlikIsaretCevabi = z.object({ degisen: z.number().int().nonnegative() });

// Tek tarihle toplu sıfırlama (3395 ek): seçilen türlerde o gün dahil o güne kadar açılan bütün kökler. Önce hepsi işaretlenir;
// etki ve temizlik "o güne kadar işaretli kökler" kümesiyle yürür (seçim listesi gönderilmez).
const temizlikTarihi = z.object({
  bitis: z.string().regex(GUN, 'Tarih geçersiz.'),
  turler: z.array(z.enum(TEMIZLIK_TURLERI)).min(1, 'En az bir tür seçin.').max(TEMIZLIK_TURLERI.length),
});
export type TemizlikTarihi = z.output<typeof temizlikTarihi>;
// isaretli false: o güne kadar açılan köklerin işareti kalkar (yanlış tarihle işaretleme geri alınır).
export const temizlikTarihleIsaretGovdesi = temizlikTarihi.extend({ isaretli: z.boolean().default(true) });
export const temizlikTarihSayisiSorgusu = z.object({
  bitis: z.string().regex(GUN, 'Tarih geçersiz.'),
  turler: z.string().max(60).transform((metin, ctx) => {
    const sonuc = temizlikTarihi.shape.turler.safeParse(metin.split(','));
    if (!sonuc.success) { ctx.addIssue({ code: 'custom', message: 'Tür listesi geçersiz.' }); return z.NEVER; }
    return sonuc.data;
  }),
});
export const temizlikTarihSayisiCevabi = z.object({ toplam: z.number().int().nonnegative(), isaretli: z.number().int().nonnegative() });
export type TemizlikTarihSayisiCevabi = z.output<typeof temizlikTarihSayisiCevabi>;

// Etki okuması GET'tir: seçim "tur:kimlik" listesi olarak sorguda gelir.
export const temizlikEtkisiSorgusu = z.object({
  bitis: z.string().regex(GUN).optional(),
  turler: z.string().max(60).optional().transform((metin, ctx) => {
    if (metin === undefined) return undefined;
    const sonuc = temizlikTarihi.shape.turler.safeParse(metin.split(','));
    if (!sonuc.success) { ctx.addIssue({ code: 'custom', message: 'Tür listesi geçersiz.' }); return z.NEVER; }
    return sonuc.data;
  }),
  secim: z.string().max(20_000).optional().transform((metin, ctx) => {
    if (metin === undefined) return undefined;
    const kokler: TemizlikKoku[] = [];
    for (const parca of metin.split(',')) {
      const [tur, kimlik] = parca.split(':');
      const sonuc = temizlikKoku.safeParse({ tur, kimlik: Number(kimlik) });
      if (!sonuc.success) { ctx.addIssue({ code: 'custom', message: `Seçim geçersiz: ${parca}` }); return z.NEVER; }
      kokler.push(sonuc.data);
    }
    if (kokler.length > TEMIZLIK_EN_COK_KOK) { ctx.addIssue({ code: 'custom', message: `Bir seferde en çok ${TEMIZLIK_EN_COK_KOK} kayıt.` }); return z.NEVER; }
    return kokler;
  }),
}).superRefine((s, ctx) => {
  const tarihle = s.bitis !== undefined && s.turler !== undefined;
  if (tarihle === (s.secim !== undefined) || (s.bitis === undefined) !== (s.turler === undefined)) {
    ctx.addIssue({ code: 'custom', message: 'Ya seçim ya da tarih ve türler verilir.' });
  }
});
export const temizlikKokEtkisi = z.object({
  tur: z.enum(TEMIZLIK_TURLERI),
  kimlik: z.number().int(),
  no: z.string().nullable(),
  kilitler: z.array(z.string()),
  tablolar: z.record(z.string(), z.number().int()),
});
export const temizlikEtkisiCevabi = z.object({
  kokler: z.array(temizlikKokEtkisi),
  // Yalnız kilitsiz köklerin birleşik kümesi: tablo adı -> silinecek satır.
  tablolar: z.record(z.string(), z.number().int()),
  ozet: z.string(),
});
export type TemizlikEtkisiCevabi = z.output<typeof temizlikEtkisiCevabi>;

export const temizleGovdesi = z.object({
  secim: temizlikSecimi.optional(),
  tarih: temizlikTarihi.optional(),
  ozet: z.string().length(32),
  yedekAdi: z.string().max(120).regex(YEDEK_ADI, 'Yedek adı geçersiz.'),
  onay: z.literal(TEMIZLIK_ONAY_METNI, { message: `Onay için ${TEMIZLIK_ONAY_METNI} yazın.` }),
  parola: gizli(z.string().min(1, 'Parola zorunlu.').max(200)),
}).refine((g) => (g.secim === undefined) !== (g.tarih === undefined), { message: 'Ya seçim ya da tarih verilir.', path: ['secim'] });
export const temizleCevabi = z.object({
  tablolar: z.record(z.string(), z.number().int()),
  kokler: z.array(z.object({ tur: z.enum(TEMIZLIK_TURLERI), no: z.string().nullable() })),
  yedekAdi: z.string(),
});
export type TemizleCevabi = z.output<typeof temizleCevabi>;

// "Sıfırdan başla" (3426 a): seçenekler sorguda "1" ya da "0".
const bayrak = z.enum(['0', '1']).transform((x) => x === '1');
export const sifirlamaOzetiSorgusu = z.object({ kullanicilar: bayrak, tanimlar: bayrak });
export const sifirlamaOzetiCevabi = z.object({
  satirlar: z.array(z.object({ ad: z.string(), sayi: z.number().int().nonnegative() })),
  toplam: z.number().int().nonnegative(),
  // 3728: imza doğrulama anahtarının parmak izi; kodda anahtar yoksa null ve sıfırlama açılmaz.
  parmakIzi: z.string().nullable(),
});
export type SifirlamaOzetiCevabi = z.output<typeof sifirlamaOzetiCevabi>;
export const sifirlaGovdesi = z.object({
  kullanicilar: z.boolean(),
  tanimlar: z.boolean(),
  yedekAdi: z.string().max(120).regex(YEDEK_ADI, 'Yedek adı geçersiz.'),
  onay: z.literal(SIFIRLAMA_ONAY_METNI, { message: `Onay için ${SIFIRLAMA_ONAY_METNI} yazın.` }),
  parola: gizli(z.string().min(1, 'Parola zorunlu.').max(200)),
  // 3728: araçtan çıkan izin dosyası (istek metni ve imzası, base64); öteki alanları yok sayılır.
  izin: z.object({
    istek: z.string().min(1).max(2000).regex(BASE64, 'İzin dosyası bozuk.'),
    imza: z.string().min(1).max(200).regex(BASE64, 'İzin dosyası bozuk.'),
  }, { message: 'İzin dosyası gerekir.' }),
});
// Sunucunun ürettiği, kullanıcının imzalayacağı istek: metin aynen dosyaya yazılır.
export const sifirlamaIstegiCevabi = z.object({ metin: z.string(), sayi: z.string(), son: zamanSemasi, parmakIzi: z.string() });
export type SifirlamaIstegiCevabi = z.output<typeof sifirlamaIstegiCevabi>;
export const sifirlaCevabi = z.object({ toplam: z.number().int().nonnegative(), yedekAdi: z.string() });
export type SifirlaCevabi = z.output<typeof sifirlaCevabi>;

// 3399 a: kendi firmalarımızın kodu. Kod verildikten sonra değişmez; ad, varsayılan ve aktiflik değişir.
const firmaAdi = z.string().trim().min(1, 'Ad zorunlu.').max(FIRMA_ADI_EN_UZUN, `Ad en çok ${FIRMA_ADI_EN_UZUN} karakter olur.`);
export const firmaKoduSemasi = z.object({
  id: z.number().int(),
  kod: z.string(),
  ad: z.string(),
  varsayilan: z.boolean(),
  aktif: z.boolean(),
  surum: surumSemasi,
});
// `iz` yalnız listede vardır.
export const firmaKodlariCevabi = z.object({ firmaKodlari: z.array(firmaKoduSemasi.extend({ iz: kayitIziSemasi.optional() })) });
export const firmaKoduEkleGovdesi = z.object({
  kod: z.string().trim().toUpperCase().refine(firmaKoduGecerliMi, FIRMA_KODU_ILETISI),
  ad: firmaAdi,
  varsayilan: z.boolean().prefault(false),
});
export const firmaKoduDuzenleGovdesi = z.object({ ad: firmaAdi, varsayilan: z.boolean(), aktif: z.boolean(), ...beklenenSurum });
export const firmaKoduParametresi = z.object({ id: z.coerce.number<number>().int().positive().max(2147483647) });
// Kayıt gövdelerinde seçilen firma kodu; boş seçim null'dır (eski kayıt ya da kodsuz kurulum).
export const secilenFirmaKodu = z.string().trim().toUpperCase().refine(firmaKoduGecerliMi, FIRMA_KODU_ILETISI).nullable();
export type FirmaKodu = z.output<typeof firmaKoduSemasi>;
export type FirmaKodlariCevabi = z.output<typeof firmaKodlariCevabi>;
export type FirmaKoduSatiri = FirmaKodlariCevabi['firmaKodlari'][number];
export type FirmaKoduEkleGovdesi = z.output<typeof firmaKoduEkleGovdesi>;
export type FirmaKoduDuzenleGovdesi = z.output<typeof firmaKoduDuzenleGovdesi>;
