import type { AyarSecenegi, AyarTanimi } from '../ayar-tanimi.ts';

// Otomatik engel kipi (4119 a): her kural ayrı açılır. Kayıtlı ortak cihaz, VPN aralığı ve yöneticinin açık oturumlu cihazı
// engellenmez; her engel Güvenlik Merkezi > Oturumlar ve kilitler > Otomatik engeller bölümünden tek tuşla kaldırılır.
export const ENGEL_KIPLERI = ['kapali', 'kaydet', 'engelle'] as const;
export type EngelKipi = (typeof ENGEL_KIPLERI)[number];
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
    tur: 'secim',
    varsayilan: 'engelle',
    secenekler: ENGEL_SECENEKLERI,
    baslik: 'Otomatik engel: adres taraması',
    aciklama: 'Bir cihaz 15 dakikada 5 ya da daha çok farklı var olmayan adres isterse o cihazın bütün istekleri 60 dakika reddedilir. Yalnız kaydet: engel uygulanmaz, Güvenlik Merkezi Otomatik engeller listesine yazılır. Kayıtlı ortak cihaz, VPN aralığı ve yöneticinin açık oturumlu cihazı engellenmez.',
  },
  'guvenlik.engel-cok-ad': {
    modul: 'guvenlik',
    tur: 'secim',
    varsayilan: 'engelle',
    secenekler: ENGEL_SECENEKLERI,
    baslik: 'Otomatik engel: bir cihazdan çok adla giriş',
    aciklama: 'Bir cihazdan 1 saatte 3 ya da daha çok farklı kullanıcı adıyla hatalı giriş olursa o cihazdan giriş 30 dakika reddedilir. Yalnız kaydet: engel uygulanmaz, Güvenlik Merkezi Otomatik engeller listesine yazılır. Kayıtlı ortak cihaz, VPN aralığı ve yöneticinin açık oturumlu cihazı engellenmez.',
  },
} as const satisfies Record<string, AyarTanimi>;
