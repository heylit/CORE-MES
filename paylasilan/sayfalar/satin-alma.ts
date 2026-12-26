import type { IkinciMenuTanimi, SayfaTanimi } from '../sayfa-tanimi.ts';

// Satın Alma Merkezi ana menüde tek sayfa; bölümleri ikinci menüde (şartname: ikinci menü her modülde zorunlu; kullanıcı kararı 9).
// Ayarlar ikinci menüde yoktur, yalnız Sistem Ayarları'nda açılır (kullanıcı isteği 13.10.2026; ayar-ekranlari.tsx).
// Grup "Satın Alma" çekirdek isteğidir. Maddeyi kimin göreceğini işlem belirler; veri yetkisi sunucuda.
// 3906 b: menü sade; Termin takibi Siparişler'in, Kg fiyatları Malzemeler'in, Analiz Raporlar'ın sekmesidir (SatinAlma.tsx).
// Talep eden Satın Alma'yı yalnız Talepler maddesiyle görür (4414); eski "/taleplerim" adresi Talepler'e yönlenir, menüde yoktur.
// 4417: "Bugün" maddesi yok; kök adres Talepler'e (yalnız onaylayan Onaylar'a) gider, talebin işi Talepler'deki tuştadır.
export const SATIN_ALMA_SAYFALARI = [
  // 4414: Taleplerim ayrı sayfa olmaktan çıkar; talep açan kişi Satın Alma'yı yalnız Talepler maddesiyle görür (veya, 4082).
  { yol: '/satin-alma', islem: 'sayfa.satin-alma', veya: ['sayfa.taleplerim', 'sayfa.tedarikci-degerlendirme'], baslik: 'Satın Alma', simge: 'truck', grup: 'Satın Alma', sira: 10 },
  // 4513: Kalite Satın Alma'yı yalnız Tedarikçiler > Değerlendirme ile görür; kısa adres oraya yönlenir.
  { yol: '/tedarikci-degerlendirme', islem: 'sayfa.tedarikci-degerlendirme', baslik: 'Tedarikçi değerlendirme', simge: 'check', grup: 'Kalite', sira: 90, menudeGizli: true },
  { yol: '/taleplerim', islem: 'sayfa.taleplerim', baslik: 'Taleplerim', simge: 'edit', grup: 'Planlama', sira: 60, menudeGizli: true },
] as const satisfies readonly SayfaTanimi[];

export const SATIN_ALMA_IKINCI_MENU = {
  kok: '/satin-alma',
  baslik: 'Satın Alma Merkezi',
  simge: 'truck',
  sayacUcu: '/satin-alma-menu-sayaclari',
  gruplar: [
    {
      maddeler: [
        // Liste talep açma yetkisiyle okunur; yalnız okuyan (muhasebe) maddeyi görmez; siparişin ve aramanın bölümlü bağlantısı
        // (`?talep=&bolum=`) aynı adresten geçtiği için adres ona açık kalır.
        { anahtar: 'talepler', baslik: 'Talepler', yol: '/satin-alma/talepler', simge: 'list', islem: 'satin-alma.talep-ac', veya: ['sayfa.taleplerim'], okur: ['/satin-alma-taleplerim'], adresiAcar: ['satin-alma.oku'] },
        // 4418: teklif toplama (RFQ) listesi; talep başına tek satır, satıra basınca talebin teklif adımı.
        { anahtar: 'teklifler', baslik: 'Teklifler', yol: '/satin-alma/teklifler', simge: 'tag', islem: 'satin-alma.oku' },
        // 2430: tedarikçiye verilen her sipariş bir satır; veri merkezin açılış verisinden.
        { anahtar: 'siparisler', baslik: 'Siparişler', yol: '/satin-alma/siparisler', simge: 'cart', islem: 'satin-alma.oku' },
        { anahtar: 'onaylar', baslik: 'Onaylar', yol: '/satin-alma/onaylar', simge: 'check', islem: 'satin-alma.onayla' },
        { anahtar: 'dis-operasyonlar', baslik: 'Dış operasyonlar', yol: '/satin-alma/dis-operasyonlar', simge: 'rotate', islem: 'satin-alma.oku' },
        // 4947 madde 23 a: Logo'ya gitmeyen kendi belgeleri; yeniden gönderme yöneticinin Logo sayfasında kalır.
        { anahtar: 'logoya-gitmeyen', baslik: 'Logo\'ya gitmeyen', yol: '/satin-alma/logoya-gitmeyen', simge: 'alert', islem: 'logo.giden-oku' },
      ],
    },
    {
      baslik: 'Kurumsal hafıza',
      // 3401-1 a: içeriği bütünüyle fiyat olan sayfalar fiyat yetkisi ister; yalnız okuyan (planlama) menüde görmez.
      maddeler: [
        { anahtar: 'malzemeler', baslik: 'Malzemeler', yol: '/satin-alma/malzemeler', simge: 'box', islem: 'satin-alma.oku' },
        // 4513: Kalite Tedarikçiler'i yalnız Değerlendirme sekmesiyle görür.
        { anahtar: 'tedarikciler', baslik: 'Tedarikçiler', yol: '/satin-alma/tedarikciler', simge: 'truck', islem: 'satin-alma.oku', veya: ['sayfa.tedarikci-degerlendirme'] },
        { anahtar: 'raporlar', baslik: 'Raporlar', yol: '/satin-alma/raporlar', simge: 'chart', islem: 'satin-alma.fiyat-oku' },
      ],
    },
  ],
} as const satisfies IkinciMenuTanimi;
