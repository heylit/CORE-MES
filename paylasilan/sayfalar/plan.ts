import type { IkinciMenuTanimi, SayfaTanimi } from '../sayfa-tanimi.ts';

// Planlama plan modülünün tek sayfasıdır (658 b, 661 a): Reçete ve Rota planı besler, planı Planlama ve motoru kurar. Madde anahtarı
// görünümün adıdır. Maddeler planlama sayfalarını görme işlemini ister (yönetici, müdür ve planlama; 195 a, 663 a); maliyet ve kâr
// gösteren görünümler ayrıca birim maliyet okumasını (planlama rolü maliyet görmez, 200 a).
// Kokpit planın tek yeridir (3282-1 a): ilk madde ve kök adres odur. Motor (okunur tahta) menüde değildir (4246 a); Kokpit'in Diğer
// menüsünden açılır, adresi `/plan/plan` kalır (planlama/gorunumler.ts menü dışı görünüm).
// Sayfalar (5121) sekmesizdir: alt maddeleri sayfanın görünümleridir, genel arama onları bulur. Eski sayfaların adresleri yeni yerine
// yönlenir (planlama/gorunumler.ts).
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
      { anahtar: 'urun-kapasitesi', baslik: 'Ürün kapasite planı', yol: '/plan/urun-kapasitesi', simge: 'chart', islem: 'plan.planlama-oku' },
      // Sayfanın yerleri `?yer=` ile açılır (planlama/ayarlar/yerler.ts); para yerleri yalnız birim maliyet okuyanındır.
      { anahtar: 'ayarlar', baslik: 'Ayarlar ve raporlar', yol: '/plan/ayarlar', simge: 'gear', islem: 'plan.planlama-oku', bolumler: [
        { anahtar: 'ayar-eksik', baslik: 'Eksik veriler', yol: '/plan/ayarlar?yer=eksik', simge: 'alert' },
        { anahtar: 'ayar-denetim', baslik: 'Veri hataları', yol: '/plan/ayarlar?yer=denetim', simge: 'scan' },
        { anahtar: 'ayar-saglik', baslik: 'Plan ne kadar tuttu', yol: '/plan/ayarlar?yer=saglik', simge: 'gauge' },
        { anahtar: 'ayar-analiz', baslik: 'Planlama analizi', yol: '/plan/ayarlar?yer=analiz', simge: 'chart' },
        { anahtar: 'ayar-zaman', baslik: 'Yön ve zaman', yol: '/plan/ayarlar?yer=zaman', simge: 'clock' },
        { anahtar: 'ayar-tampon', baslik: 'Tampon', yol: '/plan/ayarlar?yer=tampon', simge: 'gauge' },
        { anahtar: 'ayar-kisit', baslik: 'Uyulacak kurallar', yol: '/plan/ayarlar?yer=kisit', simge: 'layers' },
        { anahtar: 'ayar-oncelik', baslik: 'Öncelik ve bedel', yol: '/plan/ayarlar?yer=oncelik', simge: 'flag' },
        { anahtar: 'ayar-fason', baslik: 'Fason süreleri', yol: '/plan/ayarlar?yer=fason', simge: 'truck' },
        { anahtar: 'ayar-motor', baslik: 'Motor', yol: '/plan/ayarlar?yer=motor', simge: 'gear' },
        { anahtar: 'ayar-sistem', baslik: 'Sistem', yol: '/plan/ayarlar?yer=sistem', simge: 'cpu' },
        { anahtar: 'ayar-kontrol', baslik: 'Bütün plan ayarları', yol: '/plan/ayarlar?yer=kontrol', simge: 'list' },
        { anahtar: 'ayar-tezgahlar', baslik: 'Tezgâhlar', yol: '/plan/ayarlar?yer=tezgahlar', simge: 'cpu' },
        { anahtar: 'ayar-rotalar', baslik: 'Ürün ve rota', yol: '/plan/ayarlar?yer=rotalar', simge: 'layers' },
        { anahtar: 'ayar-takvim', baslik: 'Takvim ve duruşlar', yol: '/plan/ayarlar?yer=takvim', simge: 'clock' },
        { anahtar: 'ayar-personel', baslik: 'Personel', yol: '/plan/ayarlar?yer=personel', simge: 'user' },
        { anahtar: 'ayar-malzeme', baslik: 'Malzeme', yol: '/plan/ayarlar?yer=malzeme', simge: 'box' },
        { anahtar: 'ayar-aparat', baslik: 'Fasoncu ve aparat', yol: '/plan/ayarlar?yer=aparat', simge: 'truck' },
        { anahtar: 'ayar-matris', baslik: 'Tezgâh ayar süreleri', yol: '/plan/ayarlar?yer=matris', simge: 'grid' },
        { anahtar: 'ayar-katalog', baslik: 'Kural açıklamaları', yol: '/plan/ayarlar?yer=katalog', simge: 'target' },
        { anahtar: 'ayar-maliyet', baslik: 'Birim maliyetler', yol: '/plan/ayarlar?yer=maliyet', simge: 'lira', islem: 'finans.maliyet-oku' },
        { anahtar: 'ayar-plan-maliyeti', baslik: 'Planın maliyeti', yol: '/plan/ayarlar?yer=plan-maliyeti', simge: 'lira', islem: 'finans.maliyet-oku' },
        { anahtar: 'ayar-gider', baslik: 'Genel gider', yol: '/plan/ayarlar?yer=gider', simge: 'layers', islem: 'finans.maliyet-oku' },
        { anahtar: 'ayar-defter', baslik: 'Kararlar', yol: '/plan/ayarlar?yer=defter', simge: 'clipboard-check' },
        { anahtar: 'ayar-iz', baslik: 'Kim ne değiştirdi', yol: '/plan/ayarlar?yer=iz', simge: 'book' },
      ] },
    ] },
  ],
} as const satisfies IkinciMenuTanimi;
