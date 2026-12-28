import type { AyarSecenegi, AyarTanimi } from '../ayar-tanimi.ts';

// Otomatik engel kipi (4119 a; değerler sozlesme/guvenlik.ts ENGEL_KIPLERI): her kural ayrı açılır; hepsinin varsayılanı yalnız kaydet
// (02.12 kullanıcı kararı: yönetici kendini kilitlemesin), Engelle elle seçilir. Kayıtlı ortak cihaz, VPN
// aralığı ve son etkin yöneticinin açık oturumlu cihazı cihaz engelinden muaftır (4119 eki 2); her engel Güvenlik Merkezi > Oturumlar ve kilitler > Otomatik engeller
// bölümünden tek tuşla kaldırılır. Bu dosya yalnız ayar tanımı dışarı verir (paylasilan/ayarlar.test.ts).
// Mesai dışı üç ayarı birlikte yazılır (pencere, muaf roller, kip): genel ayar ucu tek tek yazamaz (3168 deseni; 4119-13 Risk N3).
const MESAI_EKRANI = 'Sistem Ayarları > Yetki ve güvenlik > Mesai dışı kullanım';

const ENGEL_SECENEKLERI: readonly AyarSecenegi[] = [
  { deger: 'kapali', etiket: 'Kapalı' },
  { deger: 'kaydet', etiket: 'Yalnız kaydet' },
  { deger: 'engelle', etiket: 'Engelle' },
];

// Güvenlik Merkezi'nin ayarları: değeri ayarlar modülü saklar, guvenlik taraması okur.
export const GUVENLIK_AYARLARI = {
  // Varsayılan boş: VPN kişi başına ayrı adres veriyorsa muafiyet gerekmez.
  'guvenlik.vpn-adres-araligi': {
    modul: 'guvenlik',
    yazmaIslemi: 'guvenlik.yonet',
    tur: 'metin',
    varsayilan: '',
    enUzun: 1000,
    bosOlabilir: true,
    bicim: 'ag-araligi',
    baslik: 'VPN adres aralığı',
    aciklama: 'Bilgi işleme sorun: VPN herkese aynı adresi veriyorsa o aralığı buraya yazın (örnek 10.30.0.0/16). Bu adreslerden gelen denemeler cihaza bağlı iki kuralda (G-03 bir cihazdan çok ada deneme, G-20 bir hesaba çok cihazdan deneme) sayılmaz. Her kişiye ayrı adres veriliyorsa boş bırakın.',
  },
  // GUV-6 a: eşik sahada yanlış alarm sayısına göre ayarlanır.
  'guvenlik.cok-oturum-esigi': {
    modul: 'guvenlik',
    yazmaIslemi: 'guvenlik.yonet',
    tur: 'sayi',
    varsayilan: 4,
    enAz: 2,
    enCok: 50,
    ondalik: 0,
    baslik: 'Çok oturum alarmı eşiği',
    aciklama: 'Bir kişinin aynı anda bu kadar ya da daha çok geçerli oturumu olursa Güvenlik Merkezi orta önemli alarm açar. Bilgisayar, tablet ve telefonu birlikte kullanan kişiler yanlış alarm üretiyorsa yükseltin.',
  },
  'guvenlik.engel-adres-taramasi': {
    modul: 'guvenlik',
    yazmaIslemi: 'guvenlik.yonet',
    tur: 'secim',
    varsayilan: 'kaydet',
    secenekler: ENGEL_SECENEKLERI,
    baslik: 'Otomatik engel: adres taraması',
    aciklama: 'Bir cihaz 15 dakikada 5 ya da daha çok farklı var olmayan adres isterse o cihazın bütün istekleri 60 dakika reddedilir. Yalnız kaydet: engel uygulanmaz, Güvenlik Merkezi Otomatik engeller listesine yazılır. Kayıtlı ortak cihaz, VPN aralığı ve son etkin yöneticinin açık oturumlu cihazı engellenmez.',
  },
  'guvenlik.engel-cok-ad': {
    modul: 'guvenlik',
    yazmaIslemi: 'guvenlik.yonet',
    tur: 'secim',
    varsayilan: 'kaydet',
    secenekler: ENGEL_SECENEKLERI,
    baslik: 'Otomatik engel: bir cihazdan çok adla giriş',
    aciklama: 'Bir cihazdan 1 saatte 3 ya da daha çok farklı kullanıcı adıyla hatalı giriş olursa o cihazdan giriş 30 dakika reddedilir. Yalnız kaydet: engel uygulanmaz, Güvenlik Merkezi Otomatik engeller listesine yazılır. Kayıtlı ortak cihaz, VPN aralığı ve son etkin yöneticinin açık oturumlu cihazı engellenmez.',
  },
  'guvenlik.engel-istek-siniri': {
    modul: 'guvenlik',
    yazmaIslemi: 'guvenlik.yonet',
    tur: 'secim',
    varsayilan: 'kaydet',
    secenekler: ENGEL_SECENEKLERI,
    baslik: 'Otomatik engel: genel istek hızı sınırı',
    aciklama: 'Bir kişi (oturumsuz istekte cihaz) bir dakikada 600 istekten çok gönderirse aşan istekleri 1 dakika reddedilir. Yalnız kaydet: istek reddedilmez, aşım Güvenlik Merkezi Otomatik engeller listesine yazılır (ölçüm). Kayıtlı ortak cihaz ve VPN de sayılır; yalnız sunucunun ve önündeki vekilin kendi adresi (oturumsuz istekte) sayılmaz.',
  },
  'guvenlik.engel-yetki-reddi': {
    modul: 'guvenlik',
    yazmaIslemi: 'guvenlik.yonet',
    tur: 'secim',
    varsayilan: 'kaydet',
    secenekler: ENGEL_SECENEKLERI,
    baslik: 'Otomatik engel: yetki reddi serisi',
    aciklama: 'Bir kişi 15 dakikada 5 farklı işlemde yetki reddi alır ya da kapsamı dışındaki kayda 10 kez erişmeye çalışırsa oturumları kapanır ve 15 dakika giremez. Yalnız kaydet: engel uygulanmaz, Güvenlik Merkezi Otomatik engeller listesine yazılır. Kapalı değilse 24 saat ve 7 gün boyunca biriken seri de yalnız kaydedilir ve alarm açar. Kişi kuralıdır: kayıtlı cihaz ve VPN muaf değildir; yalnız son etkin yönetici engellenmez.',
  },
  'guvenlik.engel-toplu-islem': {
    modul: 'guvenlik',
    yazmaIslemi: 'guvenlik.yonet',
    tur: 'secim',
    varsayilan: 'kaydet',
    secenekler: ENGEL_SECENEKLERI,
    baslik: 'Otomatik engel: toplu silme',
    aciklama: 'Bir kişi 15 dakikada 50 kayıttan çok silerse sonraki silme işlemleri reddedilir; engel yönetici kaldırana kadar, en çok 24 saat sürer. Kişinin öbür işleri sürer. Yalnız kaydet: silme reddedilmez, aşım Güvenlik Merkezi Otomatik engeller listesine yazılır. Kapalı değilse 24 saatte 150 ve 7 günde 300 silme, 15 dakikada 100 dosyadan çok indirme ve rolünün ortalamasının 5 katını (en az 2000) geçen günlük okuma da yalnız kaydedilir ve alarm açar. Son etkin yönetici engellenmez.',
  },
  // 4119 dilim 4c (karar B): tek genel mesai penceresi ve muaf roller; üçü Sistem Ayarları'ndaki tek kartta birlikte kaydedilir.
  'guvenlik.engel-mesai-disi': {
    modul: 'guvenlik',
    yazmaIslemi: 'guvenlik.yonet',
    degistirenEkran: MESAI_EKRANI,
    tur: 'secim',
    varsayilan: 'kaydet',
    secenekler: ENGEL_SECENEKLERI,
    baslik: 'Otomatik engel: mesai dışı kullanım',
    aciklama: 'Mesai penceresi dışında giriş yapan kişi Güvenlik Merkezi Otomatik engeller listesine yazılır. Engelle: pencere dışında giriş reddedilir; açık oturumlar kesilmez. Muaf rollerden birindeki kişi sayılmaz. Son etkin yönetici muaf değildir: Engelle seçilirse kendi rolünüzü muaf bırakın.',
  },
  'guvenlik.mesai-penceresi': {
    modul: 'guvenlik',
    yazmaIslemi: 'guvenlik.yonet',
    degistirenEkran: MESAI_EKRANI,
    tur: 'metin',
    varsayilan: '07:00-19:00',
    enUzun: 11,
    bicim: 'mesai-penceresi',
    baslik: 'Mesai saatleri',
    aciklama: 'Tesis saatiyle "SS:DD-SS:DD"; bitiş başlangıçtan önceyse pencere gece yarısını geçer (22:00-06:00). Her gün aynıdır.',
  },
  'guvenlik.mesai-muaf-roller': {
    modul: 'guvenlik',
    yazmaIslemi: 'guvenlik.yonet',
    degistirenEkran: MESAI_EKRANI,
    tur: 'metin',
    varsayilan: '',
    enUzun: 500,
    bosOlabilir: true,
    bicim: 'rol-kodlari',
    baslik: 'Mesai dışı muaf roller',
    aciklama: 'Bu rollerden birindeki kişi mesai dışında da sayılmadan girer. Boş: muaf rol yok.',
  },
} as const satisfies Record<string, AyarTanimi>;
