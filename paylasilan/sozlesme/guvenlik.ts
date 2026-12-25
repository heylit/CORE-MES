import { z } from 'zod';
import { listeCevapSemasi, listeSorguAlanlari, sayfaSorguAlanlari } from '../liste.ts';
import { beklenenSurum, surumSemasi } from '../surum.ts';
import { zamanSemasi } from '../zaman.ts';
import { mesaiPenceresiHatasi } from '../mesai-penceresi.ts';

// Güvenlik Merkezi: giriş ve oturum sinyallerinden açılan alarm defteri ve izleme ekranları. Alarmda parola, oturum anahtarı ya
// da özeti yoktur; kaynak yalnız kullanıcı adı, cihaz adresi (IP) ve kişi kimliğidir.

export const SINYALLER = [
  'hatali-giris-serisi', 'yayilan-deneme', 'hedefli-hesap', 'cok-oturum', 'hesap-kilidi', 'yetki-reddi-serisi', 'adres-taramasi',
  'yetki-degisimi', 'toplu-islem', 'okuma-hacmi',
] as const;
export const ONEMLER = ['kritik', 'yuksek', 'orta'] as const;
export const ALARM_DURUMLARI = ['acik', 'onaylandi', 'kapandi'] as const;
// Liste görünümü: "etkin" açık ve onaylanmış alarmlardır (varsayılan).
export const ALARM_GORUNUMLERI = ['etkin', 'acik', 'onaylandi', 'kapandi', 'hepsi'] as const;
export const KAPANIS_NOTU_EN_COK = 2000;
export const KORUMA_DURUMLARI = ['acik', 'uyari', 'kapali', 'bilinmiyor'] as const;
export const DENEME_SONUCLARI = ['basarili', 'hatali'] as const;
// Reddedilen istek nedeni (1363 a); çekirdeğin ret kaydıyla aynı liste (testle bağlı).
export const RET_NEDENLERI = ['oturum-yok', 'yetki', 'kapsam', 'dis-izleyici', 'cihaz', 'dosya-turu', 'adres-yok'] as const;
export type RetNedeni = (typeof RET_NEDENLERI)[number];

export type Sinyal = (typeof SINYALLER)[number];
export type Onem = (typeof ONEMLER)[number];
export type AlarmDurumu = (typeof ALARM_DURUMLARI)[number];
export type AlarmGorunumu = (typeof ALARM_GORUNUMLERI)[number];
export type KorumaDurumu = (typeof KORUMA_DURUMLARI)[number];

export const guvenlikKimligi = z.object({ id: z.coerce.number<number>().int().positive().max(Number.MAX_SAFE_INTEGER) });

const metinVeyaYok = z.string().nullable();
const sayi = z.number().int().nonnegative();

export const alarmSemasi = z.object({
  id: z.number().int(),
  sinyal: z.enum(SINYALLER),
  onem: z.enum(ONEMLER),
  kullaniciAdi: metinVeyaYok,
  ip: metinVeyaYok,
  kisiId: z.number().int().nullable(),
  kisiAdi: metinVeyaYok,
  gozlenenSayi: z.number().int().min(1),
  tekrarSayisi: z.number().int().min(1),
  ilkGoruldu: zamanSemasi,
  sonGoruldu: zamanSemasi,
  durum: z.enum(ALARM_DURUMLARI),
  onaylayanAdi: metinVeyaYok,
  onaylandi: zamanSemasi.nullable(),
  kapatanAdi: metinVeyaYok,
  kapandi: zamanSemasi.nullable(),
  kapanisNotu: metinVeyaYok,
  surum: surumSemasi,
});

export const alarmListeSorgusu = z.object({
  ...listeSorguAlanlari(['son']),
  gorunum: z.enum(ALARM_GORUNUMLERI).prefault('etkin'),
});
export const alarmListeCevabi = listeCevapSemasi(alarmSemasi);

export const alarmOnaylaGovdesi = z.object({ ...beklenenSurum }).strict();
export const alarmKapatGovdesi = z.object({
  ...beklenenSurum,
  not: z.string().trim()
    .min(1, 'Kapatmak için ne bulunduğunu ve ne yapıldığını yazın.')
    .max(KAPANIS_NOTU_EN_COK, `En çok ${KAPANIS_NOTU_EN_COK} karakter yazılabilir.`),
}).strict();

export const saatlikGirisSemasi = z.object({ saat: zamanSemasi, basarili: sayi, hatali: sayi });

export const ozetCevabi = z.object({
  acikAlarm: z.object({ kritik: sayi, yuksek: sayi, orta: sayi }),
  onaylanmisAlarm: sayi,
  sonTarama: zamanSemasi.nullable(),
  // Son tarama 5 dakikadan eskiyse ya da hiç tarama yoksa true.
  taramaDurdu: z.boolean(),
  girisler: z.object({ basarili: sayi, hatali: sayi, kullaniciAdi: sayi, cihaz: sayi }),
  saatlik: z.array(saatlikGirisSemasi),
  acikOturum: z.object({ oturum: sayi, kisi: sayi }),
  // Etkin (açılmamış, süresi dolmamış) hesap kilidi sayısı.
  kilitliHesap: sayi,
  sonAlarmlar: z.array(alarmSemasi),
});

export const girisListeSorgusu = z.object({
  ...listeSorguAlanlari(['zaman']),
  sonuc: z.enum(DENEME_SONUCLARI).optional(),
  ara: z.string().trim().max(80).optional(),
});
export const girisSatiri = z.object({
  id: z.number().int(),
  kullaniciAdi: z.string(),
  ip: metinVeyaYok,
  sonuc: z.enum(DENEME_SONUCLARI),
  zaman: zamanSemasi,
});
export const girisListeCevabi = listeCevapSemasi(girisSatiri);

export const oturumSatiri = z.object({
  id: z.number().int(),
  kisiId: z.number().int(),
  kisiAdi: z.string(),
  acildi: zamanSemasi,
  sonGorulme: zamanSemasi,
  // Girişteki cihaz (386 a); bu bilgiden önce açılmış oturumda boştur.
  ip: z.string().nullable(),
  tarayici: z.string().nullable(),
  buOturum: z.boolean(),
});
// Açık oturumlar sayfalıdır; arama kişi adı, cihaz adresi ya da tarayıcıda geçer (GUV-4).
export const oturumListeSorgusu = z.object({
  ...listeSorguAlanlari(['kisi', 'acildi', 'son', 'ip']),
  ara: z.string().trim().max(80).optional(),
});
export const oturumlarCevabi = listeCevapSemasi(oturumSatiri);

// Reddedilen istekler (1370 a): en yeni önce; süzgeç nedene göre ya da metinle (yol ya da cihaz adresi).
export const retListeSorgusu = z.object({
  ...listeSorguAlanlari(['zaman']),
  neden: z.enum(RET_NEDENLERI).optional(),
  ara: z.string().trim().max(80).optional(),
});
export const retSatiri = z.object({
  id: z.number().int(),
  zaman: zamanSemasi,
  neden: z.enum(RET_NEDENLERI),
  kisiId: z.number().int().nullable(),
  kisiAdi: metinVeyaYok,
  yontem: z.string(),
  yol: z.string(),
  ip: metinVeyaYok,
});
export const retListeCevabi = listeCevapSemasi(retSatiri);

// Etkin hesap kilitleri (oturum modülünün kilidi); açma adın bütün etkin kilitlerini açar.
export const kilitListeSorgusu = z.object({ ...sayfaSorguAlanlari });
export const kilitSatiri = z.object({ id: z.number().int(), kullaniciAdi: z.string(), kilitlendi: zamanSemasi, bitis: zamanSemasi });
export const kilitListeCevabi = listeCevapSemasi(kilitSatiri);
// Kilit açma ve oturum kapatma durum komutudur, alan taşımaz; gövde yine şemadan geçer ve tanınmayan alan reddedilir (GUV-5).
export const kilitAcGovdesi = z.object({}).strict();
export const oturumKapatGovdesi = z.object({}).strict();
export const kilitAcCevabi = z.object({ acilan: z.number().int().positive() });
export const oturumKapatCevabi = z.object({ id: z.number().int() });

const korumaMaddesi = z.object({
  anahtar: z.string(),
  baslik: z.string(),
  aciklama: z.string(),
  durum: z.enum(KORUMA_DURUMLARI),
  deger: metinVeyaYok,
});

export const korumaCevabi = z.object({ maddeler: z.array(korumaMaddesi) });

// Sunucu durumu kartı: günlük, olay günlüğü, yedek, disk ve sertifika maddeleri koruma maddesi biçimindedir; son sunucu hataları
// günlük dosyasından okunur. Hata metni yalnız ileti ve hata türüdür; istek gövdesi ya da başlığı taşımaz.
export const sunucuHatasiSemasi = z.object({
  zaman: zamanSemasi,
  ileti: z.string(),
  hata: metinVeyaYok,
  // Ekrandaki "Hata kodu" (5xx cevabının x-hata-kodu başlığı).
  kod: metinVeyaYok,
});
// Ayar denetimi (2164, Güvenlik > Durum): yalnız okur ve hiçbir ayarı düzeltmez. Madde metni adres, kullanıcı adı, kimlik ya da anahtar
// değeri taşımaz; yalnız var/yok, açık/kapalı, yaş ve sayı. Okunamayan kaynak "bilinmiyor"dur, uygun sayılmaz.
export const AYAR_DENETIMI_DURUMLARI = ['uygun', 'uyari', 'hata', 'bilgi', 'bilinmiyor'] as const;
export type AyarDenetimiDurumu = (typeof AYAR_DENETIMI_DURUMLARI)[number];
export const ayarDenetimiCevabi = z.object({
  zaman: zamanSemasi,
  maddeler: z.array(z.object({ anahtar: z.string(), baslik: z.string(), aciklama: z.string(), durum: z.enum(AYAR_DENETIMI_DURUMLARI) })),
});
export const sunucuDurumuCevabi = z.object({ maddeler: z.array(korumaMaddesi), sonHatalar: z.array(sunucuHatasiSemasi) });

export const kurallarCevabi = z.object({
  kurallar: z.array(z.object({
    sinyal: z.enum(SINYALLER),
    baslik: z.string(),
    kosul: z.string(),
    onem: z.enum(ONEMLER),
  })),
  saklamaGun: z.number().int(),
  // Reddedilen istek kaydının saklama süresi (1363 a).
  redSaklamaGun: z.number().int(),
  // VPN adres aralığı ayarı: doluysa bu aralıklardan gelen deneme cihaza bağlı kurallarda sayılmaz. Boş liste: muafiyet yok.
  vpnAraliklari: z.array(z.string()),
  muafSinyaller: z.array(z.enum(SINYALLER)),
  taramaAraligiSn: z.number().int(),
  durmaEsigiDk: z.number().int(),
});

// Otomatik engeller (4119 a). Kural adları göçteki listeyle aynıdır; ilk dilimde yalnız ilk ikisi yazılır. Kip "kaydet": engel
// uygulanmadı, eşik aşıldı diye yazıldı (ölçüm). Durum sunucuda hesaplanır: etkin, süresi doldu ya da kaldırıldı.
export const ENGEL_KIPLERI = ['kapali', 'kaydet', 'engelle'] as const;
export type EngelKipi = (typeof ENGEL_KIPLERI)[number];
export const ENGEL_KURALLARI = ['adres-taramasi', 'cok-ad', 'yetki-reddi', 'istek-siniri', 'toplu-islem', 'mesai-disi'] as const;
export const ENGEL_KAPSAMLARI = ['tum', 'giris', 'kisi', 'islem'] as const;
export const ENGEL_DURUMLARI = ['etkin', 'bitti', 'kaldirildi', 'kayit'] as const;
export type EngelKurali = (typeof ENGEL_KURALLARI)[number];
export type EngelKapsami = (typeof ENGEL_KAPSAMLARI)[number];
export type EngelDurumu = (typeof ENGEL_DURUMLARI)[number];
// Liste görünümü: "etkin" yalnız uygulanmakta olanlar (varsayılan); "hepsi" kaydet kipi ve bitenler dahil.
export const ENGEL_GORUNUMLERI = ['etkin', 'hepsi'] as const;

// Engellenen kullanıcıya gösterilen başvuru kodu (4119 eki 1): kaydın kimliğidir, neden ve tür taşımaz.
export const basvuruKodu = (id: number): string => `G-${String(id).padStart(4, '0')}`;

export const engelSemasi = z.object({
  id: z.number().int(),
  basvuruKodu: z.string(),
  kural: z.enum(ENGEL_KURALLARI),
  kip: z.enum(['kaydet', 'engelle']),
  kapsam: z.enum(ENGEL_KAPSAMLARI),
  ip: metinVeyaYok,
  kisiId: z.number().int().nullable(),
  kisiAdi: metinVeyaYok,
  sayi: z.number().int().min(1),
  basladi: zamanSemasi,
  bitis: zamanSemasi,
  durum: z.enum(ENGEL_DURUMLARI),
  kaldiranAdi: metinVeyaYok,
  kaldirildi: zamanSemasi.nullable(),
});
export const engelListeSorgusu = z.object({ ...listeSorguAlanlari(['basladi', 'bitis']), gorunum: z.enum(ENGEL_GORUNUMLERI).prefault('etkin') });
export const engelListeCevabi = listeCevapSemasi(engelSemasi);
// Kaldırma durum komutudur (kilit açma gibi): yinelenen istek kaldıracak engel bulamaz, 404 alır.
export const engelKaldirGovdesi = z.object({}).strict();

// Mesai dışı kullanım (4119 dilim 4c, karar B): kip, pencere ve muaf roller tek kartta birlikte okunur ve tek komutla yazılır.
// Roller kartın seçenekleridir (kod ve ad); muaf roller kodla saklanır.
const mesaiDisiAyari = z.object({
  kip: z.enum(ENGEL_KIPLERI),
  pencere: z.string().trim().max(11).superRefine((m, ctx) => {
    const hata = mesaiPenceresiHatasi(m);
    if (hata !== null) ctx.addIssue({ code: 'custom', message: hata });
  }),
  muafRoller: z.array(z.string().trim().min(1).max(60)).max(100),
}).strict();
export type MesaiDisiAyari = z.infer<typeof mesaiDisiAyari>;
export const mesaiDisiCevabi = mesaiDisiAyari.extend({ roller: z.array(z.object({ kod: z.string(), ad: z.string() })) });
export type MesaiDisiCevabi = z.infer<typeof mesaiDisiCevabi>;
// beklenen: kartın okuduğu değerler; başka yönetici arada kaydettiyse 409.
export const mesaiDisiGovdesi = mesaiDisiAyari.extend({ beklenen: mesaiDisiAyari }).strict();

export type Alarm = z.output<typeof alarmSemasi>;
export type Engel = z.output<typeof engelSemasi>;
export type EngelListeCevabi = z.output<typeof engelListeCevabi>;
export type EngelListeSorgusu = z.input<typeof engelListeSorgusu>;
export type EngelGorunumu = (typeof ENGEL_GORUNUMLERI)[number];
export type AlarmListeCevabi = z.output<typeof alarmListeCevabi>;
export type AlarmListeSorgusu = z.input<typeof alarmListeSorgusu>;
export type AlarmOnaylaGovdesi = z.input<typeof alarmOnaylaGovdesi>;
export type AlarmKapatGovdesi = z.input<typeof alarmKapatGovdesi>;
export type OzetCevabi = z.output<typeof ozetCevabi>;
export type GirisListeSorgusu = z.input<typeof girisListeSorgusu>;
export type GirisListeCevabi = z.output<typeof girisListeCevabi>;
export type OturumListeSorgusu = z.input<typeof oturumListeSorgusu>;
export type OturumlarCevabi = z.output<typeof oturumlarCevabi>;
export type KilitListeCevabi = z.output<typeof kilitListeCevabi>;
export type KilitAcGovdesi = z.input<typeof kilitAcGovdesi>;
export type OturumKapatGovdesi = z.input<typeof oturumKapatGovdesi>;
export type KilitAcCevabi = z.output<typeof kilitAcCevabi>;
export type KorumaCevabi = z.output<typeof korumaCevabi>;
export type SunucuDurumuCevabi = z.output<typeof sunucuDurumuCevabi>;
export type AyarDenetimiCevabi = z.output<typeof ayarDenetimiCevabi>;
export type KurallarCevabi = z.output<typeof kurallarCevabi>;
export type RetListeSorgusu = z.input<typeof retListeSorgusu>;
export type RetListeCevabi = z.output<typeof retListeCevabi>;
