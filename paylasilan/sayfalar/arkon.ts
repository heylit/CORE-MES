import type { IkinciMenuTanimi, SayfaTanimi } from '../sayfa-tanimi.ts';

// Arkon MES tek sayfadır; Arkon'un kendi sayfaları bu sayfanın ikinci menüsündedir (/arkon/<sayfa>).
export const ARKON_SAYFALARI = [
  // Kuyruk yetkisi de açar (4082): sayfa.arkon'u olmayan (operatör) içinde yalnız salt okunur Plan Kuyruğu'nu görür.
  { yol: '/arkon', islem: 'sayfa.arkon', veya: ['sayfa.kuyruk'], baslik: 'Üretim Hazırlık', simge: 'cube', grup: 'Üretim', sira: 30 },
  // Arkon'un operatör ekranı ana menüde kendi adıyla: operatör Arkon MES menüsünden geçmeden açar.
  { yol: '/uretim-terminali', islem: 'sayfa.uretim-terminali', baslik: 'Üretim Terminali', simge: 'gauge', grup: 'Üretim', sira: 25 },
] as const satisfies readonly SayfaTanimi[];

// Tek maddelik menü, terminalin çerçeveli (boşluksuz, tam ekran düğmeli) açılması içindir.
export const URETIM_TERMINALI_IKINCI_MENU = {
  kok: '/uretim-terminali',
  baslik: 'Üretim Terminali',
  simge: 'gauge',
  cerceveli: true,
  gruplar: [{ maddeler: [{ anahtar: 'operator', baslik: 'Operatör', yol: '/uretim-terminali', simge: 'gauge', islem: 'sayfa.uretim-terminali' }] }],
} as const satisfies IkinciMenuTanimi;

// Kuyruk sayfası (paylasilan/sayfalar/kuyruk.ts) Arkon'un Plan Kuyruğu'nu salt okunur açar; çerçeveli menü boşluksuz ve tam ekran düğmeli açmak içindir.
export const KUYRUK_IKINCI_MENU = {
  kok: '/kuyruk',
  baslik: 'Kuyruk',
  simge: 'layers',
  cerceveli: true,
  gruplar: [{ maddeler: [{ anahtar: 'kuyruk', baslik: 'Plan Kuyruğu', yol: '/kuyruk', simge: 'list', islem: 'sayfa.kuyruk' }] }],
} as const satisfies IkinciMenuTanimi;

// Madde anahtarı Arkon'daki adres işaretidir (operatör ekranınınki boştur, burada `operator`). Madde, sayfayı Arkon'un
// sunucudaki sabit matrisinde (sunucu/moduller/arkon/kurallar.ts ARKON_VARSAYILAN_YETKILER) açabilen rollerin işlemleriyle
// görünür; eşitliği kurallar testi denetler. Ayarlar her Arkon rolünde açıktır. Operatör ekranı menüde yoktur:
// ana menüdeki Üretim Terminali onu açar, /arkon/operator yolu Pano'yu göremeyen rolün girişi olarak kalır (kullanıcı kararı, kart #1073).
const PANO_ROLLERI = ['arkon.hazirlik', 'arkon.kalite', 'arkon.amir', 'arkon.bakim', 'arkon.yonetici'] as const;

export const ARKON_IKINCI_MENU = {
  kok: '/arkon',
  baslik: 'Üretim Hazırlık',
  simge: 'cube',
  cerceveli: true,
  gruplar: [
    { maddeler: [
      { anahtar: 'pano', baslik: 'Pano', yol: '/arkon/pano', simge: 'grid', islem: 'arkon.planlama', veya: PANO_ROLLERI },
      // Kuyruk yetkisiyle gören, sıra yetkisi yoksa salt okunur görür (4082; ekran istemci arkon/yeni/sayfalar.ts planKuyruguSaltMi).
      { anahtar: 'planlama', baslik: 'Plan Kuyruğu', yol: '/arkon/planlama', simge: 'list', islem: 'arkon.planlama', veya: ['arkon.hazirlik', 'arkon.amir', 'arkon.yonetici', 'sayfa.kuyruk'] },
    ] },
    { baslik: 'Hazırlık', maddeler: [
      { anahtar: 'hazirlik', baslik: 'Üretim Terminali Hazırlık', yol: '/arkon/hazirlik', simge: 'layers', islem: 'arkon.hazirlik', veya: ['arkon.planlama', 'arkon.yonetici'] },
      // Hazırlık rolleri ve amir görür (kart #1193, 2421-4 a); sunucudaki anomali uçları da bu dört işlemi ister.
      { anahtar: 'anomali', baslik: 'Üretim Anomalisi', yol: '/arkon/anomali', simge: 'alert', islem: 'arkon.hazirlik', veya: ['arkon.planlama', 'arkon.amir', 'arkon.yonetici'] },
      // Numune, ölçüm ve SPC Kalite Merkezi'nde, ölçü aletleri Kalibrasyon'dadır; burada yalnız paket onayı kalır ve onu yalnız kalite ile
      // yönetici verir (pkg.approve). Çizim stüdyosu Ayarlar'daki "PDF ve 3B okuma" kartından açılır.
      { anahtar: 'kalite', baslik: 'Kalite onayları', yol: '/arkon/kalite', simge: 'check', islem: 'arkon.kalite', veya: ['arkon.yonetici'] },
    ] },
    { baslik: 'Takip', maddeler: [
      { anahtar: 'bakim', baslik: 'Bakım', yol: '/arkon/bakim', simge: 'wrench', islem: 'arkon.bakim', veya: ['arkon.amir', 'arkon.yonetici'] },
      { anahtar: 'raporlar', baslik: 'Raporlar', yol: '/arkon/raporlar', simge: 'chart', islem: 'arkon.planlama', veya: PANO_ROLLERI },
      // TMI ekranıdır, çerçevede açılmaz.
      { anahtar: 'tmi-yansimalari', baslik: 'CORE\'a yazılamayanlar', yol: '/arkon/tmi-yansimalari', simge: 'alert', islem: 'arkon.yansima-oku' },
    ] },
    { baslik: 'Sistem', maddeler: [
      { anahtar: 'ayarlar', baslik: 'Ayarlar', yol: '/arkon/ayarlar', simge: 'gear', islem: 'sayfa.arkon' },
    ] },
  ],
} as const satisfies IkinciMenuTanimi;
