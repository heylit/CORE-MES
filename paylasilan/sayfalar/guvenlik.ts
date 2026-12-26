import type { IkinciMenuTanimi, SayfaTanimi } from '../sayfa-tanimi.ts';

// Sistem Merkezi (kart 5110): sorun, hız, güvenlik ve bakım tek sayfadadır. Denetim Kaydı ile Mesaj arasında durur; yalnız
// bayraklı yönetici görür (kullanıcı kararı 14.10.2026). Eski `/guvenlik` adresleri buraya yönlenir (guvenlik/rotalar.tsx).
export const GUVENLIK_SAYFALARI = [
  { yol: '/sistem', islem: 'sayfa.guvenlik', baslik: 'Sistem Merkezi', simge: 'lock', grup: 'Yönetim', sira: 6 },
] as const satisfies readonly SayfaTanimi[];

export const GUVENLIK_IKINCI_MENU = {
  kok: '/sistem',
  baslik: 'Sistem Merkezi',
  simge: 'lock',
  sayacUcu: '/guvenlik/menu-sayaclari',
  // 1365 a: açık alarm sayısı ana menüde de görünür; yönetici sayfaya girmeden görür.
  anaMenuSayaci: 'guvenlik',
  gruplar: [
    { maddeler: [
      // Durum yalnız kişinin okuyabildiği kaynakları gösterir; iki yetkiden biri yeter.
      { anahtar: 'durum', baslik: 'Durum', yol: '/sistem', simge: 'gauge', islem: 'saglik.ayrinti-oku', veya: ['guvenlik.oku'] },
      { anahtar: 'sorunlar', baslik: 'Sorunlar', yol: '/sistem/sorunlar', simge: 'alert', islem: 'saglik.ayrinti-oku' },
      { anahtar: 'performans', baslik: 'Performans', yol: '/sistem/performans', simge: 'chart', islem: 'saglik.ayrinti-oku', bolumler: [
        { anahtar: 'ekranlar', baslik: 'Ekranlar', yol: '/sistem/performans', simge: 'laptop' },
        { anahtar: 'uclar', baslik: 'Uçlar', yol: '/sistem/performans/uclar', simge: 'route' },
        { anahtar: 'yuk', baslik: 'Yük ve gidişat', yol: '/sistem/performans/yuk', simge: 'gauge' },
        { anahtar: 'su-an', baslik: 'Şu an', yol: '/sistem/performans/su-an', simge: 'clock' },
        { anahtar: 'veritabani', baslik: 'Veritabanı', yol: '/sistem/performans/veritabani', simge: 'layers' },
        { anahtar: 'olculer', baslik: 'Ölçüler', yol: '/sistem/performans/olculer', simge: 'flag' },
        { anahtar: 'acilmayan', baslik: 'Açılmayan', yol: '/sistem/performans/acilmayan', simge: 'eye' },
      ] },
      { anahtar: 'guvenlik', baslik: 'Güvenlik', yol: '/sistem/guvenlik', simge: 'lock', islem: 'guvenlik.oku', bolumler: [
        { anahtar: 'genel', baslik: 'Genel', yol: '/sistem/guvenlik', simge: 'lock' },
        { anahtar: 'alarmlar', baslik: 'Alarmlar', yol: '/sistem/guvenlik/alarmlar', simge: 'bell' },
        { anahtar: 'girisler', baslik: 'Girişler', yol: '/sistem/guvenlik/girisler', simge: 'user' },
        { anahtar: 'oturumlar', baslik: 'Oturumlar ve kilitler', yol: '/sistem/guvenlik/oturumlar', simge: 'users' },
        { anahtar: 'reddedilen', baslik: 'Reddedilen istekler', yol: '/sistem/guvenlik/reddedilen', simge: 'alert' },
        { anahtar: 'koruma', baslik: 'Koruma durumu', yol: '/sistem/guvenlik/koruma', simge: 'check' },
        { anahtar: 'kurallar', baslik: 'Kurallar', yol: '/sistem/guvenlik/kurallar', simge: 'gear' },
        { anahtar: 'yonetici-islemleri', baslik: 'Yönetici işlemleri', yol: '/sistem/guvenlik/yonetici-islemleri', simge: 'eye' },
      ] },
      { anahtar: 'bakim', baslik: 'Bakım', yol: '/sistem/bakim', simge: 'tool', islem: 'saglik.ayrinti-oku', bolumler: [
        { anahtar: 'isler', baslik: 'Bakım işleri', yol: '/sistem/bakim', simge: 'tool' },
        { anahtar: 'kurulumlar', baslik: 'Kurulumlar', yol: '/sistem/bakim/kurulumlar', simge: 'download' },
        { anahtar: 'kapanmalar', baslik: 'Kapanmalar', yol: '/sistem/bakim/kapanmalar', simge: 'stop' },
        { anahtar: 'dis-baglantilar', baslik: 'Dış bağlantılar', yol: '/sistem/bakim/dis-baglantilar', simge: 'route' },
        // 3313: Logo ve SmartES giden ve gelen akışları.
        { anahtar: 'baglantilar', baslik: 'Bağlantı izleme', yol: '/sistem/bakim/baglantilar', simge: 'rotate' },
        { anahtar: 'gunluk', baslik: 'Günlük', yol: '/sistem/bakim/gunluk', simge: 'list' },
      ] },
      { anahtar: 'testler', baslik: 'Testler', yol: '/sistem/testler', simge: 'clipboard-check', islem: 'saglik.ayrinti-oku' },
    ] },
  ],
} as const satisfies IkinciMenuTanimi;
