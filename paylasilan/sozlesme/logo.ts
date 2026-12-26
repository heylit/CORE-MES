import { z } from 'zod';
import { ondalikMetinSemasi } from '../ondalik.ts';
import { tarihSemasi, zamanSemasi } from '../zaman.ts';
import { gidenBelgeKaydi } from './giden-belge-kaydi.ts';
import { LOGO_CRM_SINIRI } from './logo-gecisi-sabitleri.ts';

// Logo birim seti listesi (kart #207, LB6 c): köprüden okunan ve yönetici eliyle girilen kodlar.
// Köprüden liste hiç okunmadıysa elle girilen kod geçerlidir; okunduysa yalnız listede olan geçerlidir.
export const LOGO_BAGLANTI_DURUMLARI = ['kapali', 'acik', 'ortam-degiskeni-yok'] as const;

const kodSemasi = z.string().trim().min(1, 'Kod zorunlu.').max(40).regex(/^\S+$/, 'Kod boşluk taşımaz.');

export const birimSetleriCevabi = z.object({
  setler: z.array(z.object({
    kod: z.string(),
    ad: z.string().nullable(),
    elle: z.boolean(),
    kopruListesinde: z.boolean(),
    gecerli: z.boolean(),
  })),
  // Köprüden son liste okuma zamanı; hiç okunmadıysa null.
  sonOkuma: zamanSemasi.nullable(),
  baglanti: z.enum(LOGO_BAGLANTI_DURUMLARI),
});

export const birimSetiEkleGovdesi = z.object({
  kod: kodSemasi,
  ad: z.string().trim().min(1).max(80).nullable().prefault(null),
});
export const birimSetiParametresi = z.object({ kod: kodSemasi });
export const birimSetiCevabi = z.object({ kod: z.string() });

export type BirimSetleriCevabi = z.output<typeof birimSetleriCevabi>;
export type BirimSetiEkleGovdesi = z.input<typeof birimSetiEkleGovdesi>;
export type LogoBaglantiDurumu = (typeof LOGO_BAGLANTI_DURUMLARI)[number];

// Bağlantı hazırlığı ve canlı kontrol (Sistem Ayarları > Bağlantılar > Hazırlık). Anahtarın kendisi hiç dışarı çıkmaz.
// hazir: kod, ayar ve ortam tamam; kapali: ayar anahtarı kapalı; ayar-eksik: ortam değişkeni yok;
// baglanmadi: kod var, kaynağı olan modül henüz bağlanmadı; kodda-yok: bu akış yazılmadı.
export const BAGLANTI_AKIS_DURUMLARI = ['hazir', 'kapali', 'ayar-eksik', 'baglanmadi', 'kodda-yok'] as const;
export const LOGO_AKIS_YONLERI = ['tmi-logo', 'logo-tmi'] as const;

// 3314: çalışan yardımcının kaynak özeti paketteki kaynağınkiyle aynı mı. "eski": sürüm ucu yok; "bilinmiyor": ulaşılamadı ya da karşılaştırılamadı.
export const LOGO_YARDIMCI_SURUM_DURUMLARI = ['ayni', 'farkli', 'eski', 'bilinmiyor'] as const;
export const logoYardimciSurumu = z.object({
  durum: z.enum(LOGO_YARDIMCI_SURUM_DURUMLARI),
  ileti: z.string(),
  calisanOzet: z.string().nullable(),
  derlemeZamani: z.string().nullable(),
  pakettekiOzet: z.string().nullable(),
  sonBakis: zamanSemasi,
});
export type LogoYardimciSurumu = z.output<typeof logoYardimciSurumu>;

// 4148: Logo yardımcısının son kendiliğinden yenilenmesi (yeni sürümün ilk açılışında ya da paket sonrasında). Kayıt güncelleme
// klasöründeki dosyadadır; ileti neden ve ne yapılacağını söyler, parola ve anahtar taşımaz.
export const LOGO_YARDIMCI_YENILEME_SONUCLARI = ['yenilendi', 'atlandi', 'eskisine-donuldu', 'hata'] as const;
export const logoYardimciYenilemesi = z.object({
  zaman: zamanSemasi,
  sonuc: z.enum(LOGO_YARDIMCI_YENILEME_SONUCLARI),
  ileti: z.string(),
  // Yenilemeyi deneyen paketin sürüm adı; bilinmiyorsa null.
  surum: z.string().nullable(),
});
export type LogoYardimciYenilemesi = z.output<typeof logoYardimciYenilemesi>;

// 3698: yardımcının son "Logo oturumu açılamadı" cevabı (503). adim Connect, UserLogin ya da CompanyLogin; kod Logo'nun hata kodu (okunamadıysa
// null); aciklama yalnız kaynağı olan kod ve adım için doldurulur, başka kod düz kalır. Parola ve kullanıcı adı yardımcıda çıkarılır.
export const logoYardimciBaglantiHatasi = z.object({
  zaman: zamanSemasi,
  adim: z.string().nullable(),
  kod: z.number().int().nullable(),
  ileti: z.string().nullable(),
  aciklama: z.string().nullable(),
  yenidenDeneme: zamanSemasi.nullable(),
});
export type LogoYardimciBaglantiHatasi = z.output<typeof logoYardimciBaglantiHatasi>;

export const logoHazirlikCevabi = z.object({
  baglanti: z.enum(LOGO_BAGLANTI_DURUMLARI),
  ortam: z.object({
    // Köprünün kök adresi (kurum içi); tanımlı değilse null.
    adres: z.string().nullable(),
    anahtarTanimli: z.boolean(),
  }),
  ayarlar: z.array(z.object({ anahtar: z.string(), baslik: z.string(), acik: z.boolean() })),
  akislar: z.array(z.object({
    anahtar: z.string(),
    yon: z.enum(LOGO_AKIS_YONLERI),
    baslik: z.string(),
    aciklama: z.string(),
    durum: z.enum(BAGLANTI_AKIS_DURUMLARI),
    // Logo'ya giden belgelerin son durumu; akışın giden kaydı yoksa null.
    gonderilen: z.number().int().nullable(),
    hatali: z.number().int().nullable(),
    sonDeneme: zamanSemasi.nullable(),
    // Okuma akışında kaynak başına son okuma hatası (ayrıştırılamayan sayfa, ulaşılamayan yardımcı); yoksa null. Alan sonradan eklendi.
    sonHata: z.string().nullable().optional(),
  })),
  sonBirimSetiOkuma: zamanSemasi.nullable(),
  // 3314: son sürüm bakışı (saatte bir ve canlı kontrolde); henüz bakılmadıysa null. Alan sonradan eklendi, eski istemci görmezden gelir.
  yardimci: logoYardimciSurumu.nullable().optional(),
  // 4148: yardımcının son kendiliğinden yenilenmesi; kayıt yoksa null. Alan sonradan eklendi.
  yardimciYenileme: logoYardimciYenilemesi.nullable().optional(),
  // 3698: yardımcının son bağlantı hatası; yoksa null. Alan sonradan eklendi.
  baglantiHatasi: logoYardimciBaglantiHatasi.nullable().optional(),
  // 3698: son 15 dakikada Logo'ya yazmadan 503 geldiyse o hata ("Logo'ya yazılamıyor"); okumaların çalışması bunu gizlemez. Alan sonradan eklendi.
  yazilamiyor: logoYardimciBaglantiHatasi.nullable().optional(),
  // 4092: yazma oturumunun son açık görüldüğü an (başarılı yazma ya da oturum denemesi); süreç yeniden başladıysa null. Alan sonradan eklendi.
  yazmaAcik: zamanSemasi.nullable().optional(),
  // 4112: Logo'ya ulaşılamadan bekleyen belge varken son ulaşmadan 24 saatten uzun süre geçtiyse kaç gündür; yoksa null. Alan sonradan eklendi.
  gonderilemiyor: z.object({ gun: z.number().int().min(0), sonUlasma: zamanSemasi.nullable(), bekleyen: z.number().int().min(1) }).nullable().optional(),
});

export const BAGLANTI_KONTROL_SONUCLARI = ['tamam', 'hata', 'atlandi'] as const;

export const logoKontrolCevabi = z.object({
  zaman: zamanSemasi,
  // Köprüye en az bir istek ulaşıp anahtar kabul edildiyse true.
  ulasildi: z.boolean(),
  adimlar: z.array(z.object({
    ad: z.string(),
    yol: z.string(),
    sonuc: z.enum(BAGLANTI_KONTROL_SONUCLARI),
    sureMs: z.number().int().nullable(),
    ileti: z.string(),
  })),
});

// 3313: bağlantı izleme, Logo'ya gitmeyen belgeler. Tutar ve fiyat yoktur (K8); deneme kaydı olmayan belgede deneme alanları null.
export const LOGO_GIDEN_IZLEME_DURUMLARI = ['durdu', 'yeniden-denenecek', 'kart-bekliyor', 'proje-bekliyor', 'sirada'] as const;
export const logoGidenIzlemeCevabi = z.object({
  sayac: z.object({ durdu: z.number().int(), yenidenDenenecek: z.number().int(), kartBekliyor: z.number().int(), projeBekliyor: z.number().int(), sirada: z.number().int() }),
  belgeler: z.array(z.object({
    belge: z.string(),
    belgeAdi: z.string(),
    no: z.number().int(),
    islem: z.enum(['gonder', 'pasif']),
    durum: z.enum(LOGO_GIDEN_IZLEME_DURUMLARI),
    neden: z.string().nullable(),
    neYapmali: z.string(),
    yenidenGonderilebilir: z.boolean(),
    // 3626: sonucu bilinmeyen belge için "Logo'da kontrol et ve gönder" açık mı (belge türünün Logo'da aranabildiği ve belirsiz ya da "sonucu bilinmiyor" satırı).
    kontrolEdilebilir: z.boolean(),
    denemeSayisi: z.number().int().nullable(),
    sonDeneme: zamanSemasi.nullable(),
    sonrakiDeneme: zamanSemasi.nullable(),
    kayit: gidenBelgeKaydi.nullable(),
    // Kart bekleyen belgenin Logo'da olmayan kartlarının tamamı; neden metni yalnız ilk beşini yazar. Kartı olmayan ya da görülemeyen kodda yol null.
    eksikKartlar: z.array(z.object({ kod: z.string(), yol: z.string().nullable() }).strict()),
  }).strict()),
  // Liste sınırı aşıldıysa true; sayaçlar listedeki belgeleri sayar.
  kesildi: z.boolean(),
});
export type LogoGidenIzlemeCevabi = z.output<typeof logoGidenIzlemeCevabi>;
// 4947 madde 23 a: Logo'ya gitmeyen belgelerden okuyanın düzeltebildikleri. Logo'nun ham hata metni, deneme bilgisi ve yeniden gönderme yoktur.
export const GITMEYEN_NEDENLERI = ['cari', 'birim', 'kart', 'hizmet-yonu', 'belirsiz', 'diger'] as const;
export const gitmeyenBelgelerCevabi = z.object({
  belgeler: z.array(z.object({
    belge: z.string(),
    belgeAdi: z.string(),
    no: z.number().int(),
    islem: z.enum(['gonder', 'pasif']),
    durum: z.enum(LOGO_GIDEN_IZLEME_DURUMLARI),
    // Yalnız duran ya da Logo'ya yazılıp yazılmadığı bilinmeyen (belirsiz) belgede.
    neden: z.enum(GITMEYEN_NEDENLERI).nullable(),
    kayit: gidenBelgeKaydi.nullable(),
    eksikKartlar: logoGidenIzlemeCevabi.shape.belgeler.element.shape.eksikKartlar,
  }).strict()),
  kesildi: z.boolean(),
}).strict();
export type GitmeyenBelgelerCevabi = z.output<typeof gitmeyenBelgelerCevabi>;
export type GitmeyenNedeni = (typeof GITMEYEN_NEDENLERI)[number];
export type LogoGidenIzlemeDurumu = (typeof LOGO_GIDEN_IZLEME_DURUMLARI)[number];

export type LogoHazirlikCevabi = z.output<typeof logoHazirlikCevabi>;
export type LogoKontrolCevabi = z.output<typeof logoKontrolCevabi>;
export type BaglantiAkisDurumu = (typeof BAGLANTI_AKIS_DURUMLARI)[number];

// D7 (kartlar 2986 a, 2987 a): Logo'da CORE MES dışında açılmış satın alma siparişini okuma ve düzeltme. Yalnız `logo.siparis-duzelt`;
// özellik ayrıca TMIV2_LOGO_SIPARIS_DUZELTME=acik ile açılır (kapalıyken uçlar yok sayılır, 404).
const fisNoSemasi = z.string().trim().min(1, 'Fiş numarası zorunlu.').max(16, 'Fiş numarası en çok 16 karakter.');
const pozitifOndalik = ondalikMetinSemasi.refine((d) => !d.startsWith('-'), 'Değer eksi olamaz.');
const aciklamaSemasi = z.string().max(250);

export const disSiparisSorgusu = z.object({ no: fisNoSemasi });

export const DIS_SIPARIS_OKUMA_DURUMLARI = ['tamam', 'yok', 'kapali', 'ortam-degiskeni-yok', 'hata'] as const;

const disSiparisSatiri = z.object({
  ref: z.number().int().positive(),
  turKodu: z.number().int(),
  kod: z.string().nullable(),
  ad: z.string().nullable(),
  miktar: ondalikMetinSemasi,
  birim: z.string().nullable(),
  fiyat: ondalikMetinSemasi.nullable(),
  dovizFiyati: ondalikMetinSemasi.nullable(),
  kdv: ondalikMetinSemasi.nullable(),
  termin: tarihSemasi.nullable(),
  aciklama: z.string().nullable(),
  kapali: z.boolean(),
});

export const disSiparisCevabi = z.object({
  durum: z.enum(DIS_SIPARIS_OKUMA_DURUMLARI),
  ileti: z.string().nullable(),
  siparis: z.object({
    ref: z.number().int().positive(),
    no: z.string(),
    tarih: tarihSemasi.nullable(),
    cariKodu: z.string().nullable(),
    dovizTuru: z.number().int().nullable(),
    kur: ondalikMetinSemasi.nullable(),
    durum: z.number().int().nullable(),
    iptal: z.boolean(),
    satirlar: z.array(disSiparisSatiri),
  }).nullable(),
  // Okuma anının izi: düzeltme komutu bunu geri yollar; iş gönderimden önce Logo'yu yeniden okur, iz tutmazsa yazmaz.
  iz: z.string().nullable(),
});

export const disSiparisDuzeltGovdesi = z.object({
  no: fisNoSemasi,
  iz: z.string().regex(/^[0-9a-f]{64}$/, 'Okuma izi geçersiz; siparişi yeniden açın.'),
  tarih: tarihSemasi.optional(),
  satirlar: z.array(z.object({
    ref: z.number().int().positive(),
    miktar: pozitifOndalik.optional(),
    fiyat: pozitifOndalik.optional(),
    termin: tarihSemasi.optional(),
    aciklama: aciklamaSemasi.optional(),
    kapat: z.boolean().optional(),
  })).max(500),
  yeniSatirlar: z.array(z.object({
    hizmet: z.boolean(),
    kod: z.string().trim().min(1).max(24),
    miktar: pozitifOndalik,
    fiyat: pozitifOndalik,
    birim: z.string().trim().min(1).max(40),
    kdv: z.number().min(0).max(100),
    termin: tarihSemasi.optional(),
    aciklama: aciklamaSemasi.optional(),
  })).max(100),
});

export const DIS_DUZELTME_DURUMLARI = ['bekliyor', 'gonderildi', 'reddedildi', 'hata'] as const;

// Fiyat taşımaz: yalnız hangi satırın değiştiği, kapandığı ve kaç satır eklendiği.
const disDuzeltmeKaydi = z.object({
  id: z.number().int().positive(),
  fisNo: z.string(),
  durum: z.enum(DIS_DUZELTME_DURUMLARI),
  hata: z.string().nullable(),
  ozet: z.object({ tarih: z.boolean(), degisen: z.array(z.number().int()), kapanan: z.array(z.number().int()), yeni: z.number().int() }).nullable(),
  kisiId: z.number().int().positive(),
  olusturma: zamanSemasi,
  sonucZamani: zamanSemasi.nullable(),
});

export const disDuzeltmeCevabi = z.object({ kayit: disDuzeltmeKaydi });
export const disDuzeltmelerCevabi = z.object({ kayitlar: z.array(disDuzeltmeKaydi) });

export type DisSiparisCevabi = z.output<typeof disSiparisCevabi>;
export type DisSiparisDuzeltGovdesi = z.input<typeof disSiparisDuzeltGovdesi>;
export type DisDuzeltmeKaydi = z.output<typeof disDuzeltmeKaydi>;

// 3077 a: "Logo geçişi" sayfasındaki "Şimdi oku" ve "Geçişi bitir" komutlarının cevabı.
export const logoGecisKomutuCevabi = z.object({ tamam: z.literal(true) });

// 3313: duran (Logo'nun kalıcı reddiyle bekleyen) belgeleri yeniden gönderme; tek belge ya da seçilenler. Belge, giden kutusundaki türdür.
export const LOGO_YENIDEN_GONDER_AZAMI = 200;
export const logoYenidenGonderGovdesi = z.object({
  belgeler: z.array(z.object({
    belge: z.string().trim().min(1).max(40),
    no: z.number().int().positive(),
    islem: z.enum(['gonder', 'pasif']).default('gonder'),
  }).strict()).min(1).max(LOGO_YENIDEN_GONDER_AZAMI),
}).strict();
export type LogoYenidenGonderGovdesi = z.input<typeof logoYenidenGonderGovdesi>;
// sirada: yeniden sıraya giren; durmayan: durmadığı için (gönderilmiş, kendiliğinden yinelenecek ya da arada değişmiş) dokunulmayan.
export const logoYenidenGonderCevabi = z.object({ sirada: z.number().int(), durmayan: z.number().int() });
export type LogoYenidenGonderCevabi = z.output<typeof logoYenidenGonderCevabi>;

// 3626: sonucu bilinmeyen belgeyi önce Logo'da arayıp gönderme. Kontrol (GET) belgeyi tam numarasıyla arar ve kararı kişinin süreç belleğinde
// tutar; gönderme (POST) o kararı uygular, köprüye gitmez. Bulunduysa belge gönderilmez, yoksa sıraya girer.
export const logoBelirsizKontrolSorgusu = z.object({
  belge: z.string().trim().min(1).max(40),
  no: z.coerce.number().int().positive(),
  islem: z.enum(['gonder', 'pasif']).default('gonder'),
}).strict();
export const LOGO_KONTROL_KARARLARI = ['bulundu', 'yok', 'yapilamadi'] as const;
export const logoBelirsizKontrolCevabi = z.object({
  karar: z.enum(LOGO_KONTROL_KARARLARI),
  ileti: z.string(),
  logoKayitNo: z.string().nullable(),
}).strict();
export type LogoBelirsizKontrolCevabi = z.output<typeof logoBelirsizKontrolCevabi>;
export const logoKontrolluGonderGovdesi = z.object({
  belge: z.string().trim().min(1).max(40),
  no: z.number().int().positive(),
  islem: z.enum(['gonder', 'pasif']).default('gonder'),
}).strict();
export type LogoKontrolluGonderGovdesi = z.input<typeof logoKontrolluGonderGovdesi>;
export const LOGO_KONTROLLU_SONUCLARI = ['eslendi', 'gonderime-alindi', 'degisti'] as const;
export const logoKontrolluGonderCevabi = z.object({
  sonuc: z.enum(LOGO_KONTROLLU_SONUCLARI),
  ileti: z.string(),
  logoKayitNo: z.string().nullable(),
}).strict();
export type LogoKontrolluGonderCevabi = z.output<typeof logoKontrolluGonderCevabi>;

// 3626: okuma akışında tek kaydı yeniden okuma (kod ya da numara). Okunan yalnız aynaya yazılır; Logo'da yoksa aynadaki kopya silinmez.
export const LOGO_TEK_KAYIT_AKISLARI = ['malzeme-karti', 'fatura'] as const;
export const LOGO_TEK_KAYIT_EN_AZ = 3;
export const LOGO_TEK_KAYIT_EN_COK = 100;
export const logoTekKayitGovdesi = z.object({ kod: z.string().trim().min(LOGO_TEK_KAYIT_EN_AZ, `En az ${LOGO_TEK_KAYIT_EN_AZ} karakter yazın.`).max(LOGO_TEK_KAYIT_EN_COK) }).strict();
export const logoTekKayitCevabi = z.object({ sonuc: z.enum(['okundu', 'logoda-yok', 'okunamadi']), ileti: z.string() }).strict();
export const logoTekKayitSorgusu = logoTekKayitGovdesi;
export type LogoTekKayitCevabi = z.output<typeof logoTekKayitCevabi>;

// 3080 a: Logo geçişinde tek kart canlı araması. Arama yalnız okur ve sonucu kişinin süreç belleğinde tutar; "ekle" bulunan kartı
// okunmuş kopyaya yazar (köprüye gitmez). Kapalıysa ya da köprü yoksa durum ve ileti döner, kart dönmez.
export const LOGO_MALZEME_ARAMA_EN_AZ = 3;
export const LOGO_MALZEME_ARAMA_EN_COK = 100;
export const LOGO_MALZEME_ARAMA_SONUCU = 20;
export const logoMalzemeAramaSorgusu = z.object({
  q: z.string().trim().min(LOGO_MALZEME_ARAMA_EN_AZ, `En az ${LOGO_MALZEME_ARAMA_EN_AZ} karakter yazın.`).max(LOGO_MALZEME_ARAMA_EN_COK),
});
// 4463: 'mesgul' Logo'ya o an gidilmediğini söyler (kuyruk dolu ya da kişinin dakikalık sınırı); CORE araması etkilenmez.
export const logoMalzemeAramaCevabi = z.object({
  durum: z.enum(['tamam', 'kapali', 'ortam-degiskeni-yok', 'hata', 'mesgul']),
  ileti: z.string().nullable(),
  kartlar: z.array(z.object({ logoKayitNo: z.number().int(), kod: z.string(), ad: z.string().nullable() })).max(LOGO_MALZEME_ARAMA_SONUCU),
});
export type LogoMalzemeAramaCevabi = z.output<typeof logoMalzemeAramaCevabi>;
// 4540 (3): talepte hizmet kalemi aranırken Logo'daki alınan hizmet kartları; yalnız okur. coreda: aynı stok kodlu CORE hizmet kartı var.
// 'eski': yardımcıda arama ucu yok (güncellenmeli).
export const logoHizmetAramaCevabi = z.object({
  durum: z.enum(['tamam', 'kapali', 'ortam-degiskeni-yok', 'hata', 'eski']),
  ileti: z.string().nullable(),
  kartlar: z.array(z.object({ logoKayitNo: z.number().int(), kod: z.string(), ad: z.string().nullable(), coreda: z.boolean() })).max(LOGO_MALZEME_ARAMA_SONUCU),
});
export type LogoHizmetAramaCevabi = z.output<typeof logoHizmetAramaCevabi>;
// 3319: katalogdaki "Logo'da da ara" düğmesi açık mı; kapalıysa neden düğmenin yanında yazar. Logo'ya istek gitmez.
export const logoMalzemeAramaDurumuCevabi = z.object({ acik: z.boolean(), neden: z.string().nullable() });
export type LogoMalzemeAramaDurumuCevabi = z.output<typeof logoMalzemeAramaDurumuCevabi>;
export const logoMalzemeEkleGovdesi = z.object({
  kartlar: z.array(z.number().int().positive()).min(1).max(LOGO_MALZEME_ARAMA_SONUCU),
}).strict();
export const logoMalzemeEkleCevabi = z.object({ eklenen: z.number().int() });
export type LogoMalzemeEkleCevabi = z.output<typeof logoMalzemeEkleCevabi>;

// 3201: malzeme kartının "Logo'da" bölümü (yalnız okuma). Miktar ve fiyat işaretli ondalık metin; veri yoksa null.
const kartMiktari = z.string().regex(/^-?\d+(\.\d+)?$/);
export const logoKartParametresi = z.object({ kod: z.string().trim().min(1).max(64) });
export const logoKartBolumuCevabi = z.object({
  // Açık parçalar: anahtar kapalı olan parça ekranda yoktur. fiyat yalnız fiyat görebilen kişide true.
  parcalar: z.object({ stok: z.boolean(), hareket: z.boolean(), fiyat: z.boolean() }),
  // Logo'daki kart kodu (CORE kodundan farklıysa eşlemeden).
  logoKodu: z.string(),
  stok: z.object({
    // Stok aynasının son tam turu; hiç bitmediyse null (ekranda "henüz okunmadı").
    sonOkuma: zamanSemasi.nullable(),
    ambarlar: z.array(z.object({
      ambarNo: z.number().int(), ambarAdi: z.string().nullable(), logo: kartMiktari.nullable(),
      depo: z.object({ kod: z.string(), ad: z.string() }).nullable(), core: kartMiktari.nullable(), fark: kartMiktari.nullable(),
    })),
    eslenen: z.object({ logo: kartMiktari, core: kartMiktari, fark: kartMiktari }).nullable(),
    eslenmemis: kartMiktari.nullable(),
  }).nullable(),
});
export type LogoKartBolumuCevabi = z.output<typeof logoKartBolumuCevabi>;

const kartOkumaDurumu = z.enum(['tamam', 'kapali', 'ortam-degiskeni-yok', 'hata', 'kart-yok']);
export const logoKartHareketSorgusu = z.object({ once: z.coerce.number().int().positive().optional() });
export const logoKartHareketleriCevabi = z.object({
  durum: kartOkumaDurumu,
  ileti: z.string().nullable(),
  kayitlar: z.array(z.object({
    logoKayitNo: z.number().int(), tarih: tarihSemasi, fisTuru: z.number().int(), fisAdi: z.string(),
    yon: z.enum(['giris', 'cikis']).nullable(), fisNo: z.string().nullable(), ambarNo: z.number().int().nullable(),
    miktar: kartMiktari, birim: z.string().nullable(),
  })),
  // Daha eski hareketlerin imleci; yoksa null.
  dahaEski: z.number().int().positive().nullable(),
});
export type LogoKartHareketleriCevabi = z.output<typeof logoKartHareketleriCevabi>;
export const logoKartAlislariCevabi = z.object({
  durum: kartOkumaDurumu,
  ileti: z.string().nullable(),
  kayitlar: z.array(z.object({
    logoKayitNo: z.number().int(), tarih: tarihSemasi, tedarikci: z.string().nullable(), faturaNo: z.string().nullable(),
    miktar: kartMiktari, birim: z.string().nullable(), fiyat: kartMiktari, dovizTuru: z.number().int().nullable(), dovizFiyati: kartMiktari.nullable(),
  })),
});
export type LogoKartAlislariCevabi = z.output<typeof logoKartAlislariCevabi>;

// 3384-c a: Logo son alış önerisi (CORE kopyasından). Malzeme CORE stok koduyla sorulur; satır yoksa o kod listede yoktur. Fiyat yerel para
// (TL), dövizli satırda döviz türü ve faturadaki döviz fiyatı ayrıca; kur çevrilmez. Okuma kapalıyken satır dönmez.
export const logoSonAlisSorgusu = z.object({
  malzemeler: z.string().max(4000).transform((m) => [...new Set(m.split(',').map((k) => k.trim()).filter((k) => k !== ''))])
    .pipe(z.array(z.string().max(64)).max(200)),
});
export const logoSonAlisCevabi = z.object({
  okuma: z.enum(['acik', 'kapali']),
  kayitlar: z.array(z.object({
    stokKodu: z.string(), tarih: tarihSemasi, cariKodu: z.string().nullable(), faturaNo: z.string().nullable(), miktar: kartMiktari,
    birim: z.string().nullable(), fiyat: kartMiktari, dovizTuru: z.number().int().nullable(), dovizFiyati: kartMiktari.nullable(),
    // Logo döviz türünün para birimi kodu (USD, EUR); bilinmeyen türde null.
    dovizKodu: z.string().nullable(),
  })),
});
export type LogoSonAlisCevabi = z.output<typeof logoSonAlisCevabi>;

// 3315: proje kartının Logo durumu (proje kartı "Genel" bölümü). Logo kodu CORE kodudur (aynen gider); yalnız "logoda"da dolu.
export const LOGO_PROJE_DURUMLARI = ['logoda', 'sirada', 'yeniden-denenecek', 'durdu', 'gonderilmez'] as const;
export const logoProjeParametresi = z.object({ id: z.coerce.number<number>().int().positive() });
export const logoProjeDurumuCevabi = z.object({ durum: z.enum(LOGO_PROJE_DURUMLARI), logoKodu: z.string().nullable(), metin: z.string().nullable() });
export type LogoProjeDurumuCevabi = z.output<typeof logoProjeDurumuCevabi>;

// 3344: belgenin Logo'ya gidiş rozeti (liste ve ayrıntı). Logo'ya istek atılmaz; giden kutusu ve bekleme izinden okunur.
// Logo'ya hiç gitmeyecek belge listede yoktur (rozet çizilmez).
export const LOGO_ROZET_TURLERI = ['malzeme', 'proje', 'satis-siparisi', 'teklif', 'satin-alma-siparisi', 'talep'] as const;
// 4153: "gonderilmeyecek": satış teklifi gönderimi kapalıyken işaretlenen teklif; anahtar açılınca da gitmez.
export const LOGO_ROZET_DURUMLARI = ['logoda', 'sirada', 'yeniden-denenecek', 'kart-bekliyor', 'proje-bekliyor', 'durdu', 'gonderilmeyecek'] as const;
export const LOGO_ROZET_SINIRI = 200;
export const logoRozetSorgusu = z.object({
  tur: z.enum(LOGO_ROZET_TURLERI),
  id: z.string().trim().min(1, 'En az bir kimlik verin.')
    .transform((v) => v.split(',').map((p) => Number(p.trim())))
    .pipe(z.array(z.number().int().positive()).max(LOGO_ROZET_SINIRI, `En çok ${LOGO_ROZET_SINIRI} kimlik.`)),
});
export type LogoRozetSorgusu = z.input<typeof logoRozetSorgusu>;
export type LogoRozetTuru = (typeof LOGO_ROZET_TURLERI)[number];
export type LogoRozetDurumu = (typeof LOGO_ROZET_DURUMLARI)[number];
// 4635: satış siparişinin ve teklifinin Logo'daki son okunan hali; yalnız gösterilir, CORE durumunu değiştirmez.
export const LOGODAKI_HALLER = [
  'acik', 'kismi', 'kapandi', 'iptal', 'yok', 'oneri', 'sevk-edilemez', 'teklif-oneri', 'onay-bekliyor', 'onaylanmadi', 'onaylandi',
] as const;
export const logodakiDurumSemasi = z.object({
  hal: z.enum(LOGODAKI_HALLER),
  // Logo'da öneri ve sevk edilemez bekleyen satır sayısı (yalnız sipariş).
  oneri: z.number().int().nonnegative(), sevkEdilemez: z.number().int().nonnegative(),
  // Logo'daki hal CORE'daki durumla çelişiyor.
  farkli: z.boolean(),
  okuma: zamanSemasi.nullable(),
});
export type LogodakiDurum = z.output<typeof logodakiDurumSemasi>;
export type LogodakiHal = LogodakiDurum['hal'];
export const logoRozetCevabi = z.object({
  durumlar: z.array(z.object({
    id: z.number().int().positive(),
    durum: z.enum(LOGO_ROZET_DURUMLARI),
    // Logo'daki belgenin kayıt numarası; yalnız "logoda" durumunda ve biliniyorsa.
    kayitNo: z.string().nullable(),
    // Gitmeyen belgenin nedeni (Logo'nun ya da CORE'un iletisi); "logoda" ve "sirada"da null (teklifi gitmediği için bekleyen satış siparişinde "sirada" teklifin nedenini taşır;
    // 4422: Logo'dan otomatik alınan belgede "logoda" nereden geldiğini taşır).
    neden: z.string().nullable(),
    // 3360-2 a: belge Logo'daki kayda elle bağlandı (CORE göndermedi, bir daha da göndermez).
    elle: z.boolean(),
    // 4635: yalnız "logoda" olan satış siparişi ve teklifte; null Logo'daki hali bilinmiyor.
    logodaki: logodakiDurumSemasi.nullable().optional(),
    // 5126: Logo'daki satış siparişi ve teklifinin proje kodu CORE'dakinden geride. sorun: kod yazılamadı ya da yazıldığı bilinmiyor, kişi bakar.
    projeNotu: z.object({ metin: z.string(), sorun: z.boolean() }).optional(),
  })),
});
export type LogoRozetCevabi = z.output<typeof logoRozetCevabi>;

// 4635: siparişin satırlarının Logo'daki hali. satirId null: Logo'da olup CORE kaleminde karşılığı bulunamayan satır.
export const logodakiSatirlarCevabi = z.object({
  logodaki: logodakiDurumSemasi.nullable(),
  satirlar: z.array(z.object({
    satirId: z.number().int().positive().nullable(), kod: z.string().nullable(), miktar: z.string(), sevkEdilen: z.string(),
    kapali: z.boolean(), iptal: z.boolean(), onay: z.enum(['oneri', 'sevk-edilemez', 'sevk-edilebilir']).nullable(),
  })),
});
export type LogodakiSatirlarCevabi = z.output<typeof logodakiSatirlarCevabi>;
export type LogodakiSatir = LogodakiSatirlarCevabi['satirlar'][number];

// 3359 a: cari Logo'da CRM satış müşterisine bağlı mı (satış teklifi bunu ister, validate 4208). Firma kimliğiyle sorulur; yalnız Logo cari
// kodu olan ve tedarikçi olmayan firma cevapta yer alır. Okunamazsa neden yazar.
export { LOGO_CRM_SINIRI };
export const LOGO_CRM_DURUMLARI = ['var', 'yok', 'okunamadi'] as const;
export type LogoCrmDurumu = (typeof LOGO_CRM_DURUMLARI)[number];
export const logoCrmSorgusu = z.object({
  id: z.string().trim().min(1, 'En az bir kimlik verin.')
    .transform((v) => v.split(',').map((p) => Number(p.trim())))
    .pipe(z.array(z.number().int().positive()).max(LOGO_CRM_SINIRI, `En çok ${LOGO_CRM_SINIRI} kimlik.`)),
});
export type LogoCrmSorgusu = z.input<typeof logoCrmSorgusu>;
export const logoCrmCevabi = z.object({
  durumlar: z.array(z.object({
    firmaId: z.number().int().positive(),
    durum: z.enum(LOGO_CRM_DURUMLARI),
    neden: z.string().nullable(),
    // 3391 a: cariye bağlı CRM satış müşterisi kodları (ilki tekliflerde kullanılır, en çok 20) ve bütün bağların sayısı; yalnız "var"
    // iken, eski yardımcıda null.
    // secilebilir (3391-2 a): yardımcı firma kartında seçilen kodla teklif açabilir; değilse seçim düğmesi çıkmaz.
    kodlar: z.object({ kodlar: z.array(z.string()), sayi: z.number().int().nonnegative(), secilebilir: z.boolean() }).nullable(),
  })),
});
export type LogoCrmCevabi = z.output<typeof logoCrmCevabi>;
// Logo cari aramasında ve geçiş listesinde bağlanmamış carinin de CRM durumu: firma numarası yerine Logo cari kodu (virgülle ayrılır;
// virgül içeren kod sorulamaz). Cevap durumları koddan bağlar.
export const logoCrmKodSorgusu = z.object({
  kod: z.string().trim().min(1, 'En az bir cari kodu verin.')
    .transform((v) => [...new Set(v.split(',').map((p) => p.trim()).filter((p) => p !== ''))])
    .pipe(z.array(z.string().max(40)).min(1, 'En az bir cari kodu verin.').max(LOGO_CRM_SINIRI, `En çok ${LOGO_CRM_SINIRI} cari kodu.`)),
});
export type LogoCrmKodSorgusu = z.input<typeof logoCrmKodSorgusu>;
export const logoCrmKodCevabi = z.object({
  durumlar: z.array(z.object({
    kod: z.string(),
    durum: z.enum(LOGO_CRM_DURUMLARI),
    neden: z.string().nullable(),
    kodlar: z.object({ kodlar: z.array(z.string()), sayi: z.number().int().nonnegative(), secilebilir: z.boolean() }).nullable(),
  })),
});
export type LogoCrmKodCevabi = z.output<typeof logoCrmKodCevabi>;
// 3391-2 a: Logo geçişinde CRM bağı denetimi. Aktif müşteri firmalarının Logo carileri tek tek sorulur (en çok LOGO_CRM_DENETIM_SINIRI);
// yalnız düzeltilecekler döner: CRM'siz cari, birden fazla bağı olup seçimi olmayan cari, seçili kodu Logo'da artık bağlı olmayan cari.
export const LOGO_CRM_SORUNLARI = ['crm-yok', 'cok-bag', 'secim-kalkti'] as const;
export const logoCrmDenetimiCevabi = z.object({
  durum: z.enum(['tamam', 'okunamadi']),
  neden: z.string().nullable(),
  taranan: z.number().int().nonnegative(),
  eksik: z.boolean(),
  satirlar: z.array(z.object({
    firmaId: z.number().int().positive(),
    kod: z.string().nullable(),
    ad: z.string(),
    cariKodu: z.string(),
    sorun: z.enum(LOGO_CRM_SORUNLARI),
    sayi: z.number().int().nonnegative().nullable(),
    secili: z.string().nullable(),
  })),
});
export type LogoCrmDenetimiCevabi = z.output<typeof logoCrmDenetimiCevabi>;
// 3359 ek (17.11 06:08Z): teklif ve satış siparişi ayrıntısında carinin Logo'ya hazırlığı; belgeyi görebilen sorar. "cari-yok": firma kartında
// Logo cari kodu yok (teklif de sipariş de Logo'ya gitmez).
export const LOGO_CARI_HAZIRLIKLARI = ['cari-yok', ...LOGO_CRM_DURUMLARI] as const;
// siparis verilirse teklifGider o siparişin teklifi içindir. engel: CRM bağı var ama firma kartında seçili CRM kodu teklifte kullanılamaz.
export const logoCariHazirlikSorgusu = z.object({ firma: z.coerce.number().int().positive(), siparis: z.coerce.number().int().positive().optional() });
export const logoCariHazirlikCevabi = z.object({
  durum: z.enum(LOGO_CARI_HAZIRLIKLARI), neden: z.string().nullable(), teklifGider: z.boolean(), engel: z.string().nullable(),
});
export type LogoCariHazirlikCevabi = z.output<typeof logoCariHazirlikCevabi>;

// 3345 a: Logo irsaliyeleri, yalnız okuma. Tür Logo STFICHE.TRCODE'dur. Fiyat ve tutar yalnız fiyat yetkisi olana dolu gelir
// (alışta satin-alma.oku, satışta siparisler.fiyat-oku); yetkisizde null ve fiyatGorunur false.
export const LOGO_IRSALIYE_TURLERI = [1, 3, 4, 5, 6, 8, 9, 10] as const;
export const IRSALIYE_YONLERI = ['alis', 'satis'] as const;
export const IRSALIYE_ESLESME_DURUMLARI = ['eslesti', 'fark', 'eslesmedi', 'karsiligi-yok', 'iptal', 'logoda-yok'] as const;
export const IRSALIYE_GUN_SECENEKLERI = [7, 30, 90] as const;
const imzaliMiktar = z.string().regex(/^-?\d+(\.\d+)?$/);

export const irsaliyeListesiSorgusu = z.object({
  sayfa: z.coerce.number<number>().int().min(1).max(100_000).prefault(1),
  sayfaBoyu: z.coerce.number<number>().int().min(1).max(200).optional(),
  yon: z.enum(IRSALIYE_YONLERI).prefault('alis'),
  tur: z.coerce.number<number>().int().optional(),
  gun: z.coerce.number<number>().int().refine((g) => (IRSALIYE_GUN_SECENEKLERI as readonly number[]).includes(g), 'Gün 7, 30 ya da 90 olmalı.').prefault(30),
  durum: z.enum(IRSALIYE_ESLESME_DURUMLARI).optional(),
  ara: z.string().trim().max(64).optional(),
});

const coreKarsiligi = z.object({ tur: z.enum(['siparis', 'sevk', 'mal-kabul']), id: z.number().int(), no: z.string() });

export const irsaliyeListeSatiri = z.object({
  firma: z.number().int(),
  donem: z.number().int(),
  kayitNo: z.number().int(),
  tur: z.number().int(),
  turAdi: z.string(),
  fisNo: z.string().nullable(),
  belgeNo: z.string().nullable(),
  tarih: tarihSemasi,
  cariKodu: z.string().nullable(),
  cariAdi: z.string().nullable(),
  eIrsaliye: z.boolean(),
  faturaNo: z.string().nullable(),
  satirSayisi: z.number().int(),
  durum: z.enum(IRSALIYE_ESLESME_DURUMLARI),
  ozet: z.string(),
});
export type IrsaliyeListeSatiri = z.output<typeof irsaliyeListeSatiri>;

const irsaliyeOkumasi = z.object({
  // "Logo bağlantısı" ve "Logo: irsaliye okuması" ikisi de açık mı.
  acik: z.boolean(),
  sonOkuma: zamanSemasi.nullable(),
  // 3453: son okuma turu hatayla bittiyse nedeni (örn. eski yardımcının 404'ü); son tur başarılıysa ya da hiç tur yoksa null.
  sonHata: z.object({ zaman: zamanSemasi, ileti: z.string() }).nullable(),
});

export const irsaliyeListesiCevabi = z.object({
  satirlar: z.array(irsaliyeListeSatiri),
  toplam: z.number().int().min(0).nullable(),
  sayfa: z.number().int().min(1),
  sayfaBoyu: z.number().int().min(1),
  // Seçili yön, gün ve aramayla tür başına irsaliye sayısı; görünmeyen (ölçülmemiş konsinye) türler yoktur.
  turler: z.array(z.object({ tur: z.number().int(), ad: z.string(), sayi: z.number().int() })),
  durumlar: z.array(z.object({ durum: z.enum(IRSALIYE_ESLESME_DURUMLARI), sayi: z.number().int() })),
  okuma: irsaliyeOkumasi,
});
export type IrsaliyeListesiCevabi = z.output<typeof irsaliyeListesiCevabi>;

export const irsaliyeParametresi = z.object({
  firma: z.coerce.number<number>().int().min(0),
  donem: z.coerce.number<number>().int().min(0),
  kayitNo: z.coerce.number<number>().int().positive(),
});

export const irsaliyeCevabi = z.object({
  baslik: irsaliyeListeSatiri.extend({
    ambar: z.string().nullable(),
    iptal: z.boolean(),
    logodaYok: z.boolean(),
    okumaZamani: zamanSemasi,
  }),
  fiyatGorunur: z.boolean(),
  satirlar: z.array(z.object({
    kayitNo: z.number().int(),
    malzemeKodu: z.string().nullable(),
    malzemeAdi: z.string().nullable(),
    miktar: imzaliMiktar.nullable(),
    birim: z.string().nullable(),
    fiyat: imzaliMiktar.nullable(),
    tutar: imzaliMiktar.nullable(),
    dovizTuru: z.number().int().nullable(),
    dovizFiyati: imzaliMiktar.nullable(),
    siparisNo: z.string().nullable(),
    durum: z.enum(IRSALIYE_ESLESME_DURUMLARI),
    neden: z.string().nullable(),
    core: coreKarsiligi.nullable(),
    coreMiktari: imzaliMiktar.nullable(),
    coreBirimi: z.string().nullable(),
  })),
});
export type IrsaliyeCevabi = z.output<typeof irsaliyeCevabi>;

// 3384 a: satın alma siparişinin Logo'daki irsaliye ve fatura özeti, yalnız okuma (aynadan; Logo'ya istek atmaz). Fiyat yok: Logo faturasından
// yalnız numara okunur. Sipariş CORE numarasıyla (SP-...) sorulur; Logo'ya gitmemiş siparişin kalemleri "logo-bagi-yok" döner.
export const SIPARIS_LOGO_OZETI_SINIRI = 200;
export const SIPARIS_LOGO_KALEM_DURUMLARI = ['ayni', 'fark', 'birim', 'bekliyor', 'okunmadi', 'logo-bagi-yok'] as const;
export type SiparisLogoKalemDurumu = (typeof SIPARIS_LOGO_KALEM_DURUMLARI)[number];

export const siparisLogoOzetiSorgusu = z.object({
  nolar: z.string().trim().min(1).max(SIPARIS_LOGO_OZETI_SINIRI * 20)
    .transform((m) => [...new Set(m.split(',').map((x) => x.trim()).filter((x) => x !== ''))])
    .refine((l) => l.length > 0 && l.length <= SIPARIS_LOGO_OZETI_SINIRI, `En çok ${SIPARIS_LOGO_OZETI_SINIRI} sipariş sorulur.`),
});

export const siparisLogoOzeti = z.object({
  siparisNo: z.string(),
  // Siparişin en az bir kalemi Logo'ya gitmiş mi.
  logoda: z.boolean(),
  irsaliyeler: z.array(z.object({
    firma: z.number().int(), donem: z.number().int(), kayitNo: z.number().int(),
    fisNo: z.string().nullable(), belgeNo: z.string().nullable(), tarih: tarihSemasi, iade: z.boolean(),
  })),
  kalemler: z.array(z.object({
    siparisSatiriId: z.number().int(),
    kalemAdi: z.string(),
    siparisMiktari: imzaliMiktar,
    birim: z.string(),
    coreMiktari: imzaliMiktar,
    // Logo'daki net irsaliye miktarı (iade düşülmüş); okunmamış ya da Logo'ya bağlı olmayan kalemde null.
    logoMiktari: imzaliMiktar.nullable(),
    logoBirimi: z.string().nullable(),
    durum: z.enum(SIPARIS_LOGO_KALEM_DURUMLARI),
    // Logo eksi CORE; yalnız "fark" durumunda dolu.
    fark: imzaliMiktar.nullable(),
  })),
  // Kalem sayıları: irsaliyesi olan ve farklı olan (birim tutmayan fark sayılmaz).
  irsaliyeliKalem: z.number().int().min(0),
  farkliKalem: z.number().int().min(0),
  // Logo'daki fatura numaraları (sipariş faturası ve irsaliyenin faturası); fatura okuması kapalıysa ya da sipariş hiç okunmadıysa null.
  faturalar: z.array(z.string()).nullable(),
  // 3472 b: Logo'da iptal edilmiş fatura numaraları ("faturalar"a girmez; ekranda "iptal" rozetiyle).
  iptalFaturalar: z.array(z.string()),
  // 4247: sipariş Logo'ya grubun fişiyle gittiyse grup no (irsaliye ve fatura o fişten okunur); değilse boş.
  grupFisi: z.string().nullable(),
});
export type SiparisLogoOzeti = z.output<typeof siparisLogoOzeti>;

export const siparisLogoOzetiCevabi = z.object({
  okuma: z.object({
    // "Logo bağlantısı" ve ilgili okuma ayarı birlikte açık mı.
    irsaliye: z.boolean(),
    fatura: z.boolean(),
    sonOkuma: zamanSemasi.nullable(),
  }),
  siparisler: z.array(siparisLogoOzeti),
});
export type SiparisLogoOzetiCevabi = z.output<typeof siparisLogoOzetiCevabi>;

// 3360 a: beş listede "Logo'da ara". Genel arama: başlık (belge no, cari, proje, açıklama) ve satır (malzeme ya da hizmet kodu ve adı,
// satır açıklaması); son 1 yıl, en çok 50 belge, belge başına en çok 5 eşleşen satır. Yalnız okur; Logo'ya yazılmaz.
// Tutar yalnız fiyat yetkisi olana dolu gelir (satışta siparisler.fiyat-oku, alışta satin-alma.oku); yetkisizde null.
export const LOGO_BELGE_ARAMA_TURLERI = ['proje', 'satis-siparisi', 'teklif', 'talep', 'satin-alma-siparisi'] as const;
export type LogoBelgeAramaTuru = (typeof LOGO_BELGE_ARAMA_TURLERI)[number];
export const LOGO_BELGE_ARAMA_EN_AZ = 3;
export const LOGO_BELGE_ARAMA_EN_COK = 100;
export const LOGO_BELGE_ARAMA_SONUCU = 50;
// 3360-2 a: elle bağlama bu türlerde (satın alma talebi ve siparişi ayrıca gelir).
export const LOGO_BAGLANABILIR_TURLER = ['proje', 'satis-siparisi', 'teklif'] as const;
export type LogoBaglanabilirTur = (typeof LOGO_BAGLANABILIR_TURLER)[number];
const aramaMetni = z.string().trim().min(LOGO_BELGE_ARAMA_EN_AZ, `En az ${LOGO_BELGE_ARAMA_EN_AZ} karakter yazın.`).max(LOGO_BELGE_ARAMA_EN_COK);
export const logoBelgeAramaSorgusu = z.object({
  tur: z.enum(LOGO_BELGE_ARAMA_TURLERI),
  q: aramaMetni,
  // Bağlanacak CORE belgesi: verilince her bulguya "bağlanabilir mi" ve nedeni eklenir.
  belge: z.coerce.number().int().positive().optional(),
});
export type LogoBelgeAramaSorgusu = z.input<typeof logoBelgeAramaSorgusu>;
const logoBelgeSatiri = z.object({
  kod: z.string().nullable(),
  ad: z.string().nullable(),
  miktar: imzaliMiktar.nullable(),
  birim: z.string().nullable(),
  aciklama: z.string().nullable(),
});
export const logoBelgeBulgusu = z.object({
  logoKayitNo: z.number().int().positive(),
  no: z.string().nullable(),
  belgeNo: z.string().nullable(),
  tarih: tarihSemasi.nullable(),
  cariKodu: z.string().nullable(),
  cariAdi: z.string().nullable(),
  projeKodu: z.string().nullable(),
  projeAdi: z.string().nullable(),
  aciklama: z.string().nullable(),
  tutar: imzaliMiktar.nullable(),
  dovizTuru: z.number().int().nullable(),
  iptal: z.boolean(),
  satirlar: z.array(logoBelgeSatiri),
  satirSayisi: z.number().int().nonnegative(),
  // CORE'dan bu Logo kaydına gitmiş belge (giden kutusundan); yoksa null.
  core: z.object({ id: z.number().int().positive() }).nullable(),
  // Aramada bağlanacak belge verildiyse bu kayda bağlanabilir mi; uymuyorsa nedeni. Verilmediyse null.
  bagla: z.object({ uygun: z.boolean(), neden: z.string().nullable() }).nullable(),
});
export type LogoBelgeBulgusu = z.output<typeof logoBelgeBulgusu>;
export const logoBelgeAramaCevabi = z.object({
  durum: z.enum(['tamam', 'kapali', 'ortam-degiskeni-yok', 'hata']),
  ileti: z.string().nullable(),
  fiyatGorunur: z.boolean(),
  belgeler: z.array(logoBelgeBulgusu).max(LOGO_BELGE_ARAMA_SONUCU),
  // Bağlanacak CORE belgesi (numara, tarih) ve bağlanamıyorsa nedeni; aramada belge verilmediyse null.
  // tutar yalnız satışta ve fiyatı görene; KDV dahil yalnız siparişte.
  baglanacak: z.object({
    no: z.string().nullable(), tarih: tarihSemasi.nullable(), engel: z.string().nullable(),
    tutar: z.object({ kdvHaric: z.string(), kdvDahil: z.string().nullable(), paraBirimi: z.string() }).nullable(),
  }).nullable(),
});
export type LogoBelgeAramaCevabi = z.output<typeof logoBelgeAramaCevabi>;
// Bağlama: kayıt kişinin son aramasında olmalı ve kurala uymalıdır (sunucu kendi okuduğunu kullanır). Logo'ya yazılmaz.
export const logoBelgeBaglaGovdesi = z.object({
  tur: z.enum(LOGO_BAGLANABILIR_TURLER),
  belgeId: z.number().int().positive(),
  logoKayitNo: z.number().int().positive(),
});
export type LogoBelgeBaglaGovdesi = z.input<typeof logoBelgeBaglaGovdesi>;
export const logoBagKaldirGovdesi = z.object({ tur: z.enum(LOGO_BAGLANABILIR_TURLER), belgeId: z.number().int().positive() });
export type LogoBagKaldirGovdesi = z.input<typeof logoBagKaldirGovdesi>;
export const logoBelgeBagCevabi = z.object({ kayitNo: z.string().nullable() });
export type LogoBelgeBagCevabi = z.output<typeof logoBelgeBagCevabi>;

// ---- 3675 D2: Logo faturası ile finans belgesi eşleşmesi (yalnız okuma; finans belgesine yazılmaz) ----
export const FATURA_ESLESME_DURUMLARI = ['eslesti', 'farkli', 'logoda-var-finansta-yok', 'finansta-var-logoda-yok', 'cari-kodu-yok'] as const;
// Fatura türü yön ve iade bayrağından türer: satış gelirdir, alış gider; iade ters yönde yazılır (finans iadeHatasi).
export const FATURA_ESLESME_TURLERI = ['satis', 'satis-iade', 'alis', 'alis-iade'] as const;
export const FATURA_FARK_KODLARI = ['iptal', 'para-birimi', 'tarih', 'net', 'kdv', 'toplam'] as const;
export const faturaEslesmeSorgusu = z.object({
  sayfa: z.coerce.number<number>().int().min(1).max(100_000).prefault(1),
  sayfaBoyu: z.coerce.number<number>().int().min(1).max(200).optional(),
  gun: z.coerce.number<number>().int().min(1).max(365).prefault(90),
  durum: z.enum(FATURA_ESLESME_DURUMLARI).optional(),
  tur: z.enum(FATURA_ESLESME_TURLERI).optional(),
  // Fatura no, cari kodu ya da firma adında geçen metin; büyük küçük harf gözetmez.
  ara: z.string().trim().max(100).optional(),
});
const faturaLogoTarafi = z.object({ net: ondalikMetinSemasi, kdv: ondalikMetinSemasi, toplam: ondalikMetinSemasi, paraBirimi: z.string(), iptal: z.boolean() });
const faturaFinansTarafi = z.object({ belgeId: z.number().int(), net: ondalikMetinSemasi, kdv: ondalikMetinSemasi, toplam: ondalikMetinSemasi, paraBirimi: z.string(), iptal: z.boolean() });
export const faturaEslesmeSatiri = z.object({
  durum: z.enum(FATURA_ESLESME_DURUMLARI),
  yon: z.enum(['gelir', 'gider']),
  iade: z.boolean(),
  faturaNo: z.string(),
  tarih: tarihSemasi,
  cariKodu: z.string().nullable(),
  firmaAdi: z.string().nullable(),
  logo: faturaLogoTarafi.nullable(),
  finans: faturaFinansTarafi.nullable(),
  farklar: z.array(z.enum(FATURA_FARK_KODLARI)),
  // Logo toplamı eksi finans toplamı (yalnız toplam farklıysa).
  farkTutari: ondalikMetinSemasi.nullable(),
});
export type FaturaEslesmeSatiri = z.output<typeof faturaEslesmeSatiri>;
export const faturaEslesmeCevabi = z.object({
  satirlar: z.array(faturaEslesmeSatiri),
  toplam: z.number().int(),
  sayfa: z.number().int(),
  sayfaBoyu: z.number().int(),
  durumlar: z.array(z.object({ durum: z.enum(FATURA_ESLESME_DURUMLARI), sayi: z.number().int() })),
  // Finans faturası olup firmasının Logo cari kodu bulunmayan (eşleşemeyen) belge sayısı.
  baglanamayan: z.number().int(),
  baslangic: tarihSemasi,
  okuma: z.object({ acik: z.boolean(), sonOkuma: zamanSemasi.nullable() }),
});
export type FaturaEslesmeCevabi = z.output<typeof faturaEslesmeCevabi>;

// ---- 4947 LOG-3 a: Logo'dan okunan, finansa girilmemiş alış faturaları (yalnız okuma; kaydı kişi finans formundan açar) ----
export const bekleyenAlisFaturasi = z.object({
  faturaNo: z.string(),
  tarih: tarihSemasi,
  cariKodu: z.string().nullable(),
  // Logo cari kodu hiçbir firmada yoksa null: firmayı kişi seçer.
  firmaId: z.number().int().nullable(),
  firmaAdi: z.string().nullable(),
  net: ondalikMetinSemasi, kdv: ondalikMetinSemasi, toplam: ondalikMetinSemasi, paraBirimi: z.string(),
  // Aynı firma, gün, toplam ve para biriminde numarasız girilmiş belge: ikinci kayıt yerine onun numarası yazılır.
  numarasizBelgeId: z.number().int().nullable(),
});
export type BekleyenAlisFaturasi = z.output<typeof bekleyenAlisFaturasi>;
// Logo okuması kapalıyken liste boştur: eski kopyadan borç kaydı istenmez.
export const bekleyenAlisFaturalariCevabi = z.object({ satirlar: z.array(bekleyenAlisFaturasi), okumaAcik: z.boolean() });
export type BekleyenAlisFaturalariCevabi = z.output<typeof bekleyenAlisFaturalariCevabi>;

// 3694 ekran dilimi: sevkiyat durağındaki Logo irsaliye durumu. acik=false iken ekran hiçbir şey göstermez ve satır dönmez.
export const IRSALIYE_GONDERIM_DURUMLARI = ['gitmedi', 'sirada', 'gitti', 'hata', 'belirsiz'] as const;
export type IrsaliyeGonderimDurumu = (typeof IRSALIYE_GONDERIM_DURUMLARI)[number];
export const irsaliyeGonderimDurumuSorgusu = z.object({
  // Sevk işi numaraları, virgülle; en çok 200.
  no: z.string().regex(/^\d{1,9}(,\d{1,9}){0,199}$/, 'İş numaraları virgülle ayrılmış sayılar olmalı.').transform((x) => x.split(',').map(Number)),
}).strict();
export const irsaliyeGonderimDurumuCevabi = z.object({
  acik: z.boolean(),
  satirlar: z.array(z.object({
    belgeTuru: z.enum(['satis-irsaliyesi', 'konsinye-irsaliyesi']),
    belgeNo: z.number().int(),
    durum: z.enum(IRSALIYE_GONDERIM_DURUMLARI),
    kayitNo: z.string().nullable(),
    hata: z.string().nullable(),
    sonrakiDeneme: zamanSemasi.nullable(),
  })),
});
export type IrsaliyeGonderimDurumuCevabi = z.output<typeof irsaliyeGonderimDurumuCevabi>;

// ---- 4174: Logo'da açılmış satış siparişini CORE'a alma (Logo'ya yazılmaz) ----
// Toplu alma en çok bu kadar kayıttır; her kayıt ayrı komutla, kendi transaction'ında alınır (istemci sırayla gönderir).
export const LOGODAN_ALMA_EN_COK = 50;
export const LOGODAN_ALMA_DURUMLARI = ['alinabilir', 'eksikli', 'core', 'iptal'] as const;
export type LogodanAlmaDurumu = (typeof LOGODAN_ALMA_DURUMLARI)[number];
export const LOGODAN_ALMA_SATIR_DURUMLARI = ['eslesti', 'kart-yok', 'birim-farkli', 'fiyat-yok', 'hizmet', 'kapali', 'iptal', 'sevk-edildi'] as const;
export const logodanSiparisAlmaSorgusu = z.object({ q: aramaMetni });
export type LogodanSiparisAlmaSorgusu = z.input<typeof logodanSiparisAlmaSorgusu>;
const logodanAlmaSatiri = z.object({
  logoKayitNo: z.number().int().positive(),
  logoKodu: z.string().nullable(),
  // CORE kartı; eşleşmediyse null.
  malzemeNo: z.number().int().nullable(),
  malzemeKodu: z.string().nullable(),
  malzemeAdi: z.string().nullable(),
  miktar: z.string(),
  birim: z.string().nullable(),
  birimFiyat: z.string().nullable(),
  termin: tarihSemasi.nullable(),
  sevkEdilen: z.string(),
  durum: z.enum(LOGODAN_ALMA_SATIR_DURUMLARI),
});
export const logodanAlmaKaydi = z.object({
  logoKayitNo: z.number().int().positive(),
  no: z.string(),
  tarih: tarihSemasi,
  cariKodu: z.string().nullable(),
  firma: z.object({ id: z.number().int(), ad: z.string() }).nullable(),
  musteriSiparisNo: z.string().nullable(),
  paraBirimi: z.string().nullable(),
  net: z.string().nullable(),
  projeKodu: z.string().nullable(),
  durum: z.enum(LOGODAN_ALMA_DURUMLARI),
  // Aynı Logo kaydına bağlı CORE siparişi (durum 'core').
  core: z.object({ siparisId: z.number().int(), no: z.string() }).nullable(),
  eksikler: z.array(z.string()),
  bilgiler: z.array(z.string()),
  satirlar: z.array(logodanAlmaSatiri),
});
export type LogodanAlmaKaydi = z.output<typeof logodanAlmaKaydi>;
export const logodanSiparisAlmaCevabi = z.object({
  durum: z.enum(['tamam', 'kapali', 'ortam-degiskeni-yok', 'hata']),
  ileti: z.string().nullable(),
  // Kişi sipariş onaylama yetkisindeyse alınan sipariş onaylı, değilse taslak açılır.
  onayliAcilir: z.boolean(),
  kayitlar: z.array(logodanAlmaKaydi).max(LOGO_BELGE_ARAMA_SONUCU),
});
export type LogodanSiparisAlmaCevabi = z.output<typeof logodanSiparisAlmaCevabi>;
// Sunucu kaydı Logo'dan yeniden okur; istemcinin gördüğü önizlemeye güvenilmez.
export const logodanSiparisAlGovdesi = z.object({ no: z.string().trim().min(1).max(40) });
export type LogodanSiparisAlGovdesi = z.input<typeof logodanSiparisAlGovdesi>;
export const logodanSiparisAlCevabi = z.object({ siparisId: z.number().int(), siparisNo: z.string(), onayli: z.boolean() });
export type LogodanSiparisAlCevabi = z.output<typeof logodanSiparisAlCevabi>;

// 4174 dilim 2 (karar a): Projeler > Logo'dan al. Proje, CORE'a alınmış siparişlerinden biri seçilerek Logo kod ve adıyla açılır ve Logo
// kaydına bağlanır (PRJ-10: proje siparişsiz açılmaz). Aynı kodlu CORE projesi varsa yalnız bağlanır. Logo'ya yazılmaz.
export const LOGODAN_PROJE_DURUMLARI = ['alinabilir', 'bagla', 'eksikli', 'core'] as const;
export const logodanProjeAlmaSorgusu = z.object({ q: z.string().trim().min(LOGO_BELGE_ARAMA_EN_AZ, `En az ${String(LOGO_BELGE_ARAMA_EN_AZ)} karakter yazın.`).max(80) });
export const logodanProjeSiparisi = z.object({
  siparisId: z.number().int().positive(), no: z.string(), firmaAd: z.string().nullable(), onayli: z.boolean(),
});
export const logodanProjeKaydi = z.object({
  logoKayitNo: z.number().int().positive(),
  kod: z.string(),
  ad: z.string(),
  cariKodu: z.string().nullable(),
  durum: z.enum(LOGODAN_PROJE_DURUMLARI),
  // Bu Logo kaydına bağlı CORE projesi.
  core: z.object({ projeId: z.number().int().positive(), ad: z.string().nullable() }).nullable(),
  // Aynı kodlu, henüz bu kayda bağlı olmayan CORE projesi.
  bagla: z.object({ projeId: z.number().int().positive(), kod: z.string(), ad: z.string() }).nullable(),
  // Bu Logo projesine ait, CORE'a Logo'dan alınmış siparişler; proje yalnız onaylı olanla açılır.
  siparisler: z.array(logodanProjeSiparisi),
  eksikler: z.array(z.string()),
});
export type LogodanProjeKaydi = z.output<typeof logodanProjeKaydi>;
export const logodanProjeAlmaCevabi = z.object({
  durum: z.enum(['tamam', 'kapali', 'ortam-degiskeni-yok', 'hata']),
  ileti: z.string().nullable(),
  kayitlar: z.array(logodanProjeKaydi).max(LOGO_BELGE_ARAMA_SONUCU),
});
export type LogodanProjeAlmaCevabi = z.output<typeof logodanProjeAlmaCevabi>;
const logodanProjeAnahtari = { logoKayitNo: z.number().int().positive(), kod: z.string().trim().min(1).max(80) };
// 4612 D4: sipariş seçilmezse proje siparişsiz açılır.
export const logodanProjeAlGovdesi = z.object({ ...logodanProjeAnahtari, siparisId: z.number().int().positive().max(2147483647).optional() });
export type LogodanProjeAlGovdesi = z.input<typeof logodanProjeAlGovdesi>;
export const logodanProjeBaglaGovdesi = z.object(logodanProjeAnahtari);
export type LogodanProjeBaglaGovdesi = z.input<typeof logodanProjeBaglaGovdesi>;
export const logodanProjeCevabi = z.object({ projeId: z.number().int().positive(), kod: z.string() });
export type LogodanProjeCevabi = z.output<typeof logodanProjeCevabi>;

// 4268 (karar a): Satın alma > Talepler > Logo'dan al. Logo talep fişi CORE satın alma talebi (taslak) olarak açılır ve Logo kaydına bağlanır;
// CORE onu Logo'ya yeniden göndermez. Logo'ya yazılmaz. Kalem miktarı Logo miktarından karşılanan düşülerek gelir; kalanı olmayan satır alınmaz.
// 4667: 'tur-okunamadi' satır türü okunamadı (eski yardımcı), 'tur-disi' malzeme ya da hizmet olmayan Logo satırı; ikisi de alınmaz.
export const LOGODAN_TALEP_SATIR_DURUMLARI = ['eslesti', 'kart-yok', 'kart-uygun-degil', 'birim-farkli', 'kodsuz', 'karsilandi', 'tur-okunamadi', 'tur-disi'] as const;
export const LOGODAN_TALEP_DURUMLARI = ['alinabilir', 'eksikli', 'core', 'iptal'] as const;
export type LogodanTalepDurumu = (typeof LOGODAN_TALEP_DURUMLARI)[number];
export const logodanTalepAlmaSorgusu = z.object({ q: z.string().trim().min(LOGO_BELGE_ARAMA_EN_AZ, `En az ${String(LOGO_BELGE_ARAMA_EN_AZ)} karakter yazın.`).max(80) });
export const logodanTalepSatiri = z.object({
  logoKayitNo: z.number().int().positive(),
  logoKodu: z.string().nullable(),
  logoAdi: z.string().nullable(),
  // CORE kartı; eşleşmediyse null.
  malzemeNo: z.number().int().nullable(),
  malzemeKodu: z.string().nullable(),
  malzemeAdi: z.string().nullable(),
  miktar: z.string(),
  karsilanan: z.string(),
  kalan: z.string(),
  birim: z.string().nullable(),
  durum: z.enum(LOGODAN_TALEP_SATIR_DURUMLARI),
  // 4667: Logo satır türü (0 malzeme, 4 hizmet); okunamadıysa null.
  satirTuru: z.number().int().nullable(),
});
export const logodanTalepKaydi = z.object({
  logoKayitNo: z.number().int().positive(),
  no: z.string(),
  tarih: tarihSemasi.nullable(),
  projeKodu: z.string().nullable(),
  // Logo proje kodunun CORE'daki etkin projesi; yoksa talep projesiz açılır.
  proje: z.object({ id: z.number().int(), kod: z.string() }).nullable(),
  durum: z.enum(LOGODAN_TALEP_DURUMLARI),
  // Aynı Logo kaydına bağlı CORE talebi (durum 'core').
  core: z.object({ talepId: z.string(), no: z.string() }).nullable(),
  eksikler: z.array(z.string()),
  bilgiler: z.array(z.string()),
  satirlar: z.array(logodanTalepSatiri),
});
export type LogodanTalepKaydi = z.output<typeof logodanTalepKaydi>;
export const logodanTalepAlmaCevabi = z.object({
  durum: z.enum(['tamam', 'kapali', 'ortam-degiskeni-yok', 'hata']),
  ileti: z.string().nullable(),
  kayitlar: z.array(logodanTalepKaydi).max(LOGO_BELGE_ARAMA_SONUCU),
});
export type LogodanTalepAlmaCevabi = z.output<typeof logodanTalepAlmaCevabi>;
// Sunucu fişi Logo'dan yeniden okur; istemcinin gördüğü önizlemeye güvenilmez.
export const logodanTalepAlGovdesi = z.object({ logoKayitNo: z.number().int().positive().max(2147483647) });
export type LogodanTalepAlGovdesi = z.input<typeof logodanTalepAlGovdesi>;
export const logodanTalepAlCevabi = z.object({ talepId: z.string(), talepNo: z.string(), kalemSayisi: z.number().int() });
export type LogodanTalepAlCevabi = z.output<typeof logodanTalepAlCevabi>;

// 4422/4419 senkron S0: Logo'dan otomatik alma ve ayna (satış siparişi ve teklifi, satın alma siparişi ve talebi aynı mekanizma). İş birkaç dakikada bir
// Logo'daki yeni fişleri okur, eşleşeni CORE'a hep taslak açar (4422 Madde 1 b); alınamayan nedeniyle listede bekler. Logo'ya yazılmaz.
export const LOGO_OTOMATIK_ALMA_TURLERI = ['satis-siparisi', 'satis-teklifi', 'satin-alma-siparisi', 'satin-alma-talebi'] as const;
export type LogoOtomatikAlmaTuru = (typeof LOGO_OTOMATIK_ALMA_TURLERI)[number];
// "kapali": anahtar kapalı ya da köprü yok; "yardimci-eski": Logo yardımcısında okuma ucu yok; "durdu": tur koşamıyor (neden yazar).
export const LOGO_OTOMATIK_ALMA_DURUMLARI = ['calisiyor', 'kapali', 'durdu', 'yardimci-eski'] as const;
// "salt": eşleşme bekliyor (listede salt okunur); "bekliyor": çift sayım şüphesi; "hata": okunamadı.
// iptal: CORE numarası ayrılmış belge Logo'da iptal edildi ya da silindi (4763); beklemez, yalnız görünür.
export const LOGO_ALINAMAYAN_DURUMLARI = ['salt', 'bekliyor', 'hata', 'iptal'] as const;
export type LogoAlinamayanDurumu = (typeof LOGO_ALINAMAYAN_DURUMLARI)[number];
export const logoOtomatikAlmaSorgusu = z.object({ tur: z.enum(LOGO_OTOMATIK_ALMA_TURLERI) });
// Ayna satırının Logo'daki kalemleri (okunduğu hali); fiyat ve tutar yalnız fiyat görebilene.
export const logoAynaKalemi = z.object({
  kod: z.string().nullable(),
  ad: z.string().nullable(),
  miktar: ondalikMetinSemasi.nullable(),
  birim: z.string().nullable(),
  birimFiyat: ondalikMetinSemasi.nullable(),
  tutar: ondalikMetinSemasi.nullable(),
  // 4552: Logo satır açıklaması; okunmayan türde ve eski kayıtta yok.
  aciklama: z.string().nullable().optional(),
  // 4667: yalnız talepte, Logo satır türü (0 malzeme, 4 hizmet); null tür okunamadı. Eski kayıtta yok.
  satirTuru: z.number().int().nullable().optional(),
  // Kalem CORE'da yoksa nedeni (kartı açınca sonraki turda alınır).
  eksik: z.string().nullable(),
});
export type LogoAynaKalemi = z.output<typeof logoAynaKalemi>;
export const logoOtomatikAlmaCevabi = z.object({
  durum: z.enum(LOGO_OTOMATIK_ALMA_DURUMLARI),
  sonTur: zamanSemasi.nullable(),
  // Kayıtların açıldığı kişi: anahtarı son açan.
  acanKisi: z.string().nullable(),
  durduNedeni: z.string().nullable(),
  bugunAlinan: z.number().int().nonnegative(),
  // 4515: alınamayanların toplamı; alinamayanlar en çok 200 satır taşır, tablo sayfalı uçtan okur. Yoksa istemci alinamayanlar'ı sayar.
  alinamayanSayisi: z.number().int().nonnegative().optional(),
  alinamayanlar: z.array(z.object({
    logoKayitNo: z.number().int().positive(),
    logoNo: z.string(),
    tarih: tarihSemasi,
    cariKodu: z.string().nullable(),
    firmaAdi: z.string().nullable(),
    durum: z.enum(LOGO_ALINAMAYAN_DURUMLARI),
    nedenler: z.array(z.string()),
    sonDeneme: zamanSemasi,
    // Tutar yalnız fiyat görebilene; görmeyende null.
    net: ondalikMetinSemasi.nullable(),
    paraBirimi: z.string().nullable(),
    satirlar: z.array(logoAynaKalemi),
  })),
  sonAlinanlar: z.array(z.object({ logoNo: z.string(), coreId: z.number().int().positive(), coreNo: z.string(), zaman: zamanSemasi })),
});
export type LogoOtomatikAlmaCevabi = z.output<typeof logoOtomatikAlmaCevabi>;
// 4515: listelerdeki salt okunur satırlar (sayfalı, yeni tarih önce). gecmis: senkron anahtarı açılmadan önceki tarihli fiş; kendiliğinden alınmaz.
export const LOGO_AYNA_SAYFA_BOYU = 25;
// 4605: arama ve küme süzgeci bütün listeye sunucuda uygulanır. Küme: firma (cari CORE'da bağlı değil), kalem (alınmayı durduran kalem
// eksiği), bekliyor (çift sayım şüphesi), hata (okunamadı), gecmis (senkron anahtarı açılmadan önceki tarihli fiş); boş: hepsi.
export const LOGO_AYNA_KUMELERI = ['firma', 'kalem', 'bekliyor', 'hata', 'gecmis'] as const;
export type LogoAynaKumesi = (typeof LOGO_AYNA_KUMELERI)[number];
export const LOGO_AYNA_ARAMA_EN_COK = 100;
export const logoAynaListesiSorgusu = z.object({
  tur: z.enum(LOGO_OTOMATIK_ALMA_TURLERI),
  sayfa: z.coerce.number<number>().int().min(1).max(100_000).prefault(1),
  sayfaBoyu: z.coerce.number<number>().int().min(1).max(100).prefault(LOGO_AYNA_SAYFA_BOYU),
  ara: z.string().trim().max(LOGO_AYNA_ARAMA_EN_COK).prefault(''),
  kume: z.union([z.enum(LOGO_AYNA_KUMELERI), z.literal('')]).prefault(''),
});
export const logoAynaListesiCevabi = z.object({
  satirlar: z.array(logoOtomatikAlmaCevabi.shape.alinamayanlar.element.extend({
    gecmis: z.boolean(),
    // 4540 (1): Logo belgesinin proje kodu ve talebi açan (Logo kullanıcısı); içerik okunmamış geçmiş fişte icerikVar false, kalemler boş.
    projeKodu: z.string().nullable().optional(), talepEden: z.string().nullable().optional(), icerikVar: z.boolean().optional(),
    // 4552: Logo carisinin bağlı olduğu CORE firması (şimdiki bağ); null: CORE'da yok. firmaAdi Logo'daki addır.
    coreFirma: z.object({ id: z.number().int().positive(), ad: z.string() }).nullable().optional(),
  })),
  // Aramaya uyan satırların toplamı (küme süzgeci uygulanmış); kumeler: aramaya uyanların küme başına sayısı (hepsi: boş değer).
  toplam: z.number().int().nonnegative(),
  sayfa: z.number().int().positive(),
  sayfaBoyu: z.number().int().positive(),
  kumeler: z.array(z.object({ deger: z.union([z.enum(LOGO_AYNA_KUMELERI), z.literal('')]), sayi: z.number().int().nonnegative() })).optional(),
});
export type LogoAynaListesiCevabi = z.output<typeof logoAynaListesiCevabi>;
// 4611: Projeler > "Logo'da eksik": seçim listesi okumasının tuttuğu Logo proje aynasındaki bütün projeler, CORE karşılığıyla. Küme: eksik
// (kullanımda, CORE'da yok: Al), bagla (aynı kodlu CORE projesi var, bağ yok: Bağla), core (CORE'a bağlı), pasif (Logo'da kullanımda değil,
// bağsız); boş: hepsi. Sekme sayısı eksik + bagla.
export const LOGO_PROJE_AYNA_KUMELERI = ['eksik', 'bagla', 'core', 'pasif'] as const;
export type LogoProjeAynaKumesi = (typeof LOGO_PROJE_AYNA_KUMELERI)[number];
export const logoProjeAynaSorgusu = z.object({
  sayfa: z.coerce.number<number>().int().min(1).max(100_000).prefault(1),
  sayfaBoyu: z.coerce.number<number>().int().min(1).max(100).prefault(LOGO_AYNA_SAYFA_BOYU),
  ara: z.string().trim().max(LOGO_AYNA_ARAMA_EN_COK).prefault(''),
  kume: z.union([z.enum(LOGO_PROJE_AYNA_KUMELERI), z.literal('')]).prefault(''),
});
export const logoProjeAynaSatiri = z.object({
  logoKayitNo: z.number().int().positive(),
  kod: z.string(),
  ad: z.string().nullable(),
  aktif: z.boolean(),
  logoDegisme: zamanSemasi.nullable(),
  kume: z.enum(LOGO_PROJE_AYNA_KUMELERI),
  // core: bağlı CORE projesi; bagla: aynı kodlu, bağsız CORE projesi. İkisi birden dolu olmaz.
  core: z.object({ projeId: z.number().int().positive(), kod: z.string(), ad: z.string() }).nullable(),
  bagla: z.object({ projeId: z.number().int().positive(), kod: z.string(), ad: z.string() }).nullable(),
});
export const logoProjeAynaCevabi = z.object({
  // Okuma anahtarı (Logo: ödeme planı, masraf merkezi, proje, kur okuması) kapalıysa acik false; sonOkuma: proje listesinin son okunduğu an.
  acik: z.boolean(),
  sonOkuma: zamanSemasi.nullable(),
  satirlar: z.array(logoProjeAynaSatiri),
  toplam: z.number().int().nonnegative(),
  sayfa: z.number().int().positive(),
  sayfaBoyu: z.number().int().positive(),
  kumeler: z.array(z.object({ deger: z.union([z.enum(LOGO_PROJE_AYNA_KUMELERI), z.literal('')]), sayi: z.number().int().nonnegative() })),
});
export type LogoProjeAynaCevabi = z.output<typeof logoProjeAynaCevabi>;
export type LogoProjeAynaSatiri = z.output<typeof logoProjeAynaSatiri>;
// 4515 (soru 1 a): geçmiş Logo fişini kişi adına CORE'a al. onay: olası eşleşmede (R1) kişinin "aynı kayıt değil" dediği CORE numarası.
export const logoAynaAlParametresi = z.object({ tur: z.enum(LOGO_OTOMATIK_ALMA_TURLERI), logoKayitNo: z.coerce.number<number>().int().positive() });
export const logoAynaAlGovdesi = z.object({ onay: z.string().trim().min(1).max(64).nullable().prefault(null) });
// 4763: eksiği olan belge de alınır; coreId null ise sipariş açılmadı, belge ayrılmış CORE numarasıyla (coreNo) bekliyor ve nedenleri yazılı.
export const logoAynaAlCevabi = z.object({ coreId: z.number().int().positive().nullable(), coreNo: z.string(), nedenler: z.array(z.string()) });
// 4540 (1): listenin gösterdiği sayfadaki içeriksiz geçmiş fişlerin kalemleri Logo'dan okunur (en çok bir sayfa).
export const logoAynaIcerikGovdesi = z.object({ logoKayitNolari: z.array(z.number().int().positive()).min(1).max(LOGO_AYNA_SAYFA_BOYU) });
export const logoAynaIcerikCevabi = z.object({ okunan: z.number().int().nonnegative(), okunamayan: z.number().int().nonnegative() });
export type LogoAynaIcerikCevabi = z.output<typeof logoAynaIcerikCevabi>;
export type LogoAynaAlCevabi = z.output<typeof logoAynaAlCevabi>;
// 4763: "Siparişe ekle": eksiği giderilen Logo satırları açılmış siparişe eklenir. eksikSatir ve nedenler geride kalanlardır.
export const logoSipariseEkleCevabi = z.object({
  siparisId: z.number().int().positive(), siparisNo: z.string(), eklenen: z.number().int().nonnegative(), eksikSatir: z.number().int().nonnegative(),
  nedenler: z.array(z.string()),
});
export type LogoSipariseEkleCevabi = z.output<typeof logoSipariseEkleCevabi>;

// 4636 A (3a): Logo'ya yazılacak teklif durumları (anahtar açılınca ilk turda gidenlerle aynı liste). Durum kodları: 1 onay bekliyor,
// 2 onaylanmadı, 4 onaylandı (yardımcının varsayımı; Logo'da ölçülmedi). Gönderilen boşsa Logo'da açıldığı durum (1) sayılır.
export const logoTeklifDurumlariCevabi = z.object({
  acik: z.boolean(),
  satirlar: z.array(z.object({
    teklifNo: z.string(), surumNo: z.number().int(), logoKayitNo: z.number().int(),
    istenen: z.union([z.literal(1), z.literal(2), z.literal(4)]), gonderilen: z.union([z.literal(1), z.literal(2), z.literal(4)]).nullable(),
    hata: z.string().nullable(),
  })),
});
export type LogoTeklifDurumlariCevabi = z.infer<typeof logoTeklifDurumlariCevabi>;
