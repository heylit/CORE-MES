import type { IkinciMenuTanimi, SayfaTanimi } from '../sayfa-tanimi.ts';

export const AYARLAR_SAYFALARI = [
  { yol: '/ayarlar', islem: 'sayfa.ayarlar', baslik: 'Sistem Ayarları', simge: 'wrench', grup: 'Yönetim', sira: 10 },
] as const satisfies readonly SayfaTanimi[];

// Tek madde, bölümler sayfanın içindedir. Sayfanın en az bir konusunu görebilen maddeyi görür; liste konuların işlemleridir
// (istemci/src/moduller/ayarlar/yerlesim.test.ts ikisini karşılaştırır). Sayfanın kapısı `sayfa.ayarlar`dır, bu liste onu açmaz.
export const AYARLAR_IKINCI_MENU = {
  kok: '/ayarlar',
  baslik: 'Sistem Ayarları',
  simge: 'wrench',
  gruplar: [
    { maddeler: [
      { anahtar: 'ayarlar', baslik: 'Ayarlar', yol: '/ayarlar', simge: 'wrench', islem: 'ayarlar.yaz', veya: [
        'ayarlar.guncelleme-yukle', 'ayarlar.veri-temizle', 'ayarlar.yedek-indir', 'bildirim.eposta-yonet', 'finans.ayar',
        'finans.duzenli-odeme', 'finans.hesap-yonet', 'finans.oran-yaz', 'finans.sabit-kiymet', 'formlar.ayar-yaz',
        'formlar.sablon-yaz', 'guvenlik.oku', 'guvenlik.yonet', 'kisiler.rol-yonet', 'nizamiye.pdks-aktar',
        'oturum.ortak-cihaz', 'saglik.ayrinti-oku', 'satin-alma.ayar', 'sayfa.arkon', 'sayfa.malzemeler', 'sayfa.smartes',
        'stok.harita-yaz', 'stok.konum-yaz', 'stok.malzeme-ayari', 'stok.raf-yaz',
      ] },
    ] },
  ],
} as const satisfies IkinciMenuTanimi;
