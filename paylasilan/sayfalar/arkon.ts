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
  // 4487: Üretim Hazırlık dört sayfadır; eski sayfalar bu sayfaların sekmesidir (adresleri yönlenir, istemci arkon/rotalar.tsx).
  // Madde, sekmelerinden birini gören role görünür; sekme yine kendi Arkon sayfa yetkisiyle açılır.
  gruplar: [
    { maddeler: [
      { anahtar: 'hazirlik', baslik: 'Hazırlık', yol: '/arkon/hazirlik', simge: 'layers', islem: 'arkon.hazirlik', veya: ['arkon.planlama', 'arkon.kalite', 'arkon.yonetici'] },
      { anahtar: 'uretim', baslik: 'Üretim', yol: '/arkon/uretim', simge: 'grid', islem: 'arkon.planlama', veya: [...PANO_ROLLERI, 'sayfa.kuyruk'] },
      { anahtar: 'raporlar', baslik: 'Raporlar', yol: '/arkon/raporlar', simge: 'chart', islem: 'arkon.planlama', veya: [...PANO_ROLLERI, 'arkon.yansima-oku'] },
      { anahtar: 'ayarlar', baslik: 'Ayarlar', yol: '/arkon/ayarlar', simge: 'gear', islem: 'sayfa.arkon' },
    ] },
  ],
} as const satisfies IkinciMenuTanimi;
