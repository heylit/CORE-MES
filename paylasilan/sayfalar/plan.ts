import type { IkinciMenuTanimi, SayfaTanimi } from '../sayfa-tanimi.ts';

// Planlama plan modülünün tek sayfasıdır (658 b, 661 a): Reçete ve Rota planı besler, planı Planlama ve motoru kurar. Maddeler eski
// Reçete ve Rota > Planlama grubunun aynısıdır; madde anahtarı görünümün adıdır. Planlama maddeleri planlama sayfalarını görme işlemini
// ister (yönetici, müdür ve planlama; 195 a, 663 a), maliyet ve kâr gösteren Maliyet maddesi birim maliyet okumasını (planlama rolü maliyet görmez, 200 a).
// Kokpit planın tek yeridir (3282-1 a): ilk madde ve kök adres odur. Motor (okunur tahta) menüde değildir (4246 a); Kokpit'in Diğer
// menüsünden açılır, adresi `/plan/plan` kalır (planlama/gorunumler.ts menü dışı görünüm).
// Sekmeli maddeler (4246): aynı işi gören ya da aynı yetkiyi isteyen eski sayfalar tek maddenin sekmeleridir; sekme anahtarı
// eski sayfanın anahtarıdır, eski adres o sekmeyi açar (planlama/gorunumler.ts). İlk sekme maddenin kendi yoludur. Maliyet sekmeleri aynı
// yetkidedir, ayrı maddede kalır. Satış siparişleri, Malzeme ve fason ile Kapasite (5121) sekmesizdir: alt maddeleri sayfanın görünümleridir,
// genel arama onları bulur; maliyet görünümü yalnız birim maliyet okuyanındır.
export const PLAN_SAYFALARI = [
  { yol: '/plan', islem: 'sayfa.plan', baslik: 'Planlama', simge: 'dash', grup: 'Planlama', sira: 10 },
] as const satisfies readonly SayfaTanimi[];

export const PLAN_IKINCI_MENU = {
  kok: '/plan',
  baslik: 'Planlama',
  simge: 'dash',
  gruplar: [
    { maddeler: [
      { anahtar: 'kokpit', baslik: 'Kokpit', yol: '/plan', simge: 'target', islem: 'plan.planlama-oku' },
      { anahtar: 'siparisler', baslik: 'Satış siparişleri', yol: '/plan/siparisler', simge: 'list', islem: 'plan.planlama-oku', bolumler: [
        { anahtar: 'siparis-listesi', baslik: 'Sipariş listesi', yol: '/plan/siparisler', simge: 'list' },
        { anahtar: 'siparis-takvimi', baslik: 'Sipariş takvimi', yol: '/plan/siparisler?bakis=takvim', simge: 'clock' },
        { anahtar: 'siparis-maliyeti', baslik: 'Sipariş maliyeti ve kârı', yol: '/plan/siparisler?bakis=maliyet', simge: 'lira', islem: 'finans.maliyet-oku' },
      ] },
      { anahtar: 'malzeme', baslik: 'Malzeme ve fason', yol: '/plan/malzeme', simge: 'box', islem: 'plan.planlama-oku', bolumler: [
        { anahtar: 'malzeme-listesi', baslik: 'Malzeme ihtiyacı', yol: '/plan/malzeme', simge: 'box' },
        { anahtar: 'fason-listesi', baslik: 'Fasondaki işler', yol: '/plan/malzeme?liste=fason', simge: 'truck' },
        { anahtar: 'malzeme-gunleri', baslik: '14 günlük malzeme ve fason', yol: '/plan/malzeme?bakis=takvim', simge: 'clock' },
      ] },
      { anahtar: 'kapasite', baslik: 'Kapasite', yol: '/plan/kapasite', simge: 'gauge', islem: 'plan.planlama-oku', bolumler: [
        { anahtar: 'kapasite-gunleri', baslik: 'Tezgâh doluluğu ve ek mesai', yol: '/plan/kapasite', simge: 'gauge' },
        { anahtar: 'kapasite-haftalari', baslik: '8 haftalık doluluk', yol: '/plan/kapasite?sure=hafta', simge: 'clock' },
        { anahtar: 'kapasite-yili', baslik: 'Yıllık plan', yol: '/plan/kapasite?sure=yil', simge: 'chart' },
      ] },
      { anahtar: 'maliyetler', baslik: 'Maliyet', yol: '/plan/maliyetler', simge: 'lira', islem: 'finans.maliyet-oku', bolumler: [
        { anahtar: 'maliyet', baslik: 'Maliyetler', yol: '/plan/maliyetler', simge: 'lira' },
        { anahtar: 'giderler', baslik: 'Genel gider', yol: '/plan/maliyetler?bolum=giderler', simge: 'layers' },
      ] },
    ] },
    // Raporlar Planlama iskeletinin görünümü değil, kendi rotası olan salt okunur sayfadır (782, 1478, 2151; plan/raporlar); eski rapor
    // adresleri sekmesine yönlenir. Plan verisi (3308) ve Ayarlar (3561; motor ayarları 811 onun bölümüdür) iskeletin görünümüdür.
    { baslik: 'Veri ve raporlar', maddeler: [
      { anahtar: 'raporlar', baslik: 'Raporlar', yol: '/plan/raporlar', simge: 'chart', islem: 'plan.planlama-oku', bolumler: [
        { anahtar: 'veri-sagligi', baslik: 'Veri sağlığı', yol: '/plan/raporlar', simge: 'alert' },
        { anahtar: 'plan-sagligi', baslik: 'Plan sağlığı', yol: '/plan/raporlar?bolum=plan-sagligi', simge: 'gauge' },
        { anahtar: 'analiz', baslik: 'Planlama analizi', yol: '/plan/raporlar?bolum=analiz', simge: 'chart' },
      ] },
      { anahtar: 'veri', baslik: 'Plan verisi', yol: '/plan/veri', simge: 'layers', islem: 'plan.planlama-oku' },
      { anahtar: 'ayarlar', baslik: 'Ayarlar', yol: '/plan/ayarlar', simge: 'gear', islem: 'plan.planlama-oku' },
    ] },
  ],
} as const satisfies IkinciMenuTanimi;
