// Rol başına varsayılan görünüm (1390 a): ana menüde öne çıkan sayfalar ve ana sayfa kartları. Yalnız görünürlüktür; yetki
// değişmez. Listede olmayan sayfa menünün altındaki açılır gruplardan, aramayla ve adresle açılır; listede olup işlemi olmayan sayfa ya da kart
// yine görünmez (süzgeç işlem süzgecinden sonra uygulanır).
// Listesi olmayan rol (yönetici, sonradan açılan özel rol) bugünkü tam görünümde kalır: yeni modül önce yöneticide görünür.

// Menü en çok 8 sayfadır; Akış Süresi için müdür ve planlamada 9 (1851 a), bir fazlası (2945 a, Adım Durumu için verilmişti; 4626'dan beri
// Adım Durumu Üretim Emirleri'nin sekmesidir, sınır kaldı): kalitede 9, müdür ve planlamada 10.
export const MENU_SINIRI = 8;
export const GENIS_MENU: Readonly<Record<string, number>> = {
  mudur: 10, planlama_proje: 10, genel_mudur: 10, genel_mudur_yardimcisi: 10, planlama_muduru: 10, kalite: 9,
};

export interface RolGorunumu {
  // Ana menüdeki sırayla; telefondaki alt çubuk ilk maddeleri alır.
  sayfalar: readonly `/${string}`[];
  // Ana sayfa kartlarının anahtarları; sıra kartın kendi sırasıdır.
  kartlar: readonly string[];
  // Rol panosu kaynakları (kart 1585). Dolu liste rolü yeni düzene geçirir ve eski iş, uyarı, özet kartlarını kaldırır (1594 a):
  // rol yalnız işinin bütün kaynakları hazır olunca listeye girer (1590 a dalgası). Verilmezse boş: rol bugünkü kart panosunda kalır.
  kaynaklar?: readonly string[];
  // Widget panelinin hazır dizilimi (kart 5371): kaynak anahtarları sırayla. Boş liste: panel bu rolde hiç çizilmez. Verilmezse rolün kaynaklarından kurulur.
  widgetlar?: readonly string[];
  // Bütün rolleri böyle olan kişi hazır dizilimin dışında widget seçemez.
  yalnizHazirWidget?: true;
  // Pratik tuşların komut anahtarları: ilk dördü hazır, kalanı eklenebilir; yetkisi olmayanın yerine sıradaki gelir.
  tuslar?: readonly string[];
}

const KISISEL = '/ik-islemlerim';

const TEMEL_GORUNUMLER: Readonly<Record<string, RolGorunumu>> = {
  operator: {
    sayfalar: ['/uretim-terminali', KISISEL, '/idari-isler'],
    kartlar: ['arkon-ozetim', 'uretim-emirleri-kuyrugum', 'vardiya-vardiyam', 'istasyonlar-duran-makine'],
    kaynaklar: ['uretim-emirleri-kuyrugum-is', 'istasyonlar-duran-is', 'arkon-gunum-olcu'],
    widgetlar: ['mini-uretim-terminali'],
    yalnizHazirWidget: true,
    tuslar: [],
  },
  vardiya_sorumlusu: {
    // 4626: Adım Durumu Üretim Emirleri'nin sekmesidir; Üretim Emirleri işlemi olmayan vardiya sorumlusunda satır görünmez, bu görünümü alan üretim müdüründe çizilir.
    sayfalar: ['/uretim-terminali', '/arkon', '/vardiya', '/uretim-emirleri', '/istasyonlar', '/cnc-kurulum', KISISEL],
    kartlar: [
      'vardiya-secilmeyen', 'vardiya-bugun', 'vardiya-planli-durus',
      'istasyonlar-duran-makine', 'istasyonlar-calisan-makine', 'istasyonlar-personel', 'oee-tesis',
    ],
    kaynaklar: [
      'uretim-emirleri-kuyrugum-is', 'istasyonlar-duran-is', 'vardiya-vardiyasiz-is', 'istasyonlar-makine-olcu', 'uretim-emirleri-uretim-olcu',
      'oee-olcu', 'uretim-emirleri-durus-olcu', 'uretim-emirleri-uretim-grafik', 'istasyonlar-makine-grafik', 'uretim-emirleri-durus-grafik',
    ],
    widgetlar: ['istasyonlar-makine-grafik', 'bugun-dikkat', 'mini-uretim', 'oee-olcu', 'uretim-emirleri-durus-olcu'],
    tuslar: ['arkon-makineye-ver', 'arkon-hazirlik-bekleyen', 'vardiya-fazla-mesai-yaz', 'vardiya-planli-durus-yaz', 'satin-alma-talep-ac'],
  },
  planlama_proje: {
    sayfalar: ['/plan', '/recete-rota', '/uretim-emirleri', '/arkon', '/siparisler', '/malzemeler', '/akis', KISISEL],
    kartlar: [
      'uretim-emirleri-planlanacak', 'uretim-emirleri-acik', 'plan-geciken-emir', 'plan-girmeyen-emir', 'plan-istasyon-dolulugu',
      'rota-acik-revizyon', 'rota-onay-bekleyen', 'siparisler-geciken', 'siparisler-yaklasan-termin', 'stok-eksik-emir',
      'istasyonlar-duran-makine', 'istasyonlar-calisan-makine', 'arkon-hazirlik',
    ],
    // 4594 D2: planlamacının günü; plan ve rota işleri, malzeme eksiği, doluluk ve teslim.
    kaynaklar: [
      'plan-is', 'uretim-emirleri-planlanacak-is', 'siparisler-termin-is', 'stok-eksik-emir-is', 'satin-alma-planlama-onayi-is', 'rota-onay-is', 'rota-revizyon-is', 'istasyonlar-duran-is',
      'plan-doluluk-olcu', 'uretim-emirleri-uretim-olcu', 'istasyonlar-makine-olcu', 'siparisler-aylik-olcu',
      'plan-doluluk-grafik', 'siparisler-termin-grafik', 'uretim-emirleri-uretim-grafik', 'istasyonlar-makine-grafik',
    ],
    widgetlar: ['bugun-dikkat', 'mini-planlama', 'plan-doluluk-olcu', 'siparisler-termin-grafik', 'istasyonlar-makine-grafik'],
    tuslar: ['recete-rota-yeni-emir', 'plan-sirasi', 'plan-siparisler', 'plan-malzeme', 'plan-kapasite', 'recete-rota-yeni-rota', 'satin-alma-talep-ac'],
  },
  kalite: {
    sayfalar: ['/kalite-merkezi', '/kalibrasyon', '/denetim-hazirlik', '/cizimler', '/recete-rota', '/uretim-emirleri', '/malzemeler', KISISEL],
    kartlar: [
      'kalite-merkezi-ilk-parca', 'kalite-merkezi-uygunsuzluk', 'kalibrasyon-vadesi-gecen', 'arkon-kalite', 'rota-onay-bekleyen',
      'malzemeler-onay-bekleyen',
    ],
    // 4594 D4: kalitecinin günü; ilk parça, hatalı parça ve giriş kontrolü kararları, numune, uygunsuzluk, kalibrasyon, onaylar.
    kaynaklar: [
      'kalite-merkezi-ilk-parca-is', 'kalite-merkezi-hatali-is', 'kalite-merkezi-giris-is', 'arkon-kalite-is', 'kalite-merkezi-uygunsuzluk-is',
      'kalibrasyon-is', 'rota-onay-is', 'malzemeler-onay-is',
      'kalite-merkezi-karar-olcu', 'kalite-merkezi-uygunsuzluk-olcu', 'uretim-emirleri-uretim-olcu',
      'uretim-emirleri-hurda-grafik', 'uretim-emirleri-uretim-grafik',
    ],
    widgetlar: ['bugun-dikkat', 'kalite-merkezi-karar-olcu', 'kalite-merkezi-uygunsuzluk-olcu', 'uretim-emirleri-hurda-grafik'],
    tuslar: ['kalite-hatali-karar', 'kalite-giris-muayenesi', 'kalite-ncr-yeni', 'kalite-lot-kabul', 'kalite-dof-yeni', 'satin-alma-talep-ac'],
  },
  // Proses mühendisi (3277-4 a, 3290): parça dosyası başta, ardından halkaların sahip sayfaları.
  proses_muhendisi: {
    sayfalar: ['/proses', '/recete-rota', '/cnc-kurulum', '/cizimler', '/kalite-merkezi', '/uretim-emirleri', KISISEL],
    kartlar: ['rota-acik-revizyon', 'rota-onay-bekleyen', 'kalite-merkezi-ilk-parca'],
    // 4594 D4: rota ve ilk parça işleri; üretim ve hurda gidişatı.
    kaynaklar: [
      'rota-revizyon-is', 'rota-onay-is', 'kalite-merkezi-ilk-parca-is', 'uretim-emirleri-uretim-olcu', 'uretim-emirleri-hurda-grafik', 'uretim-emirleri-uretim-grafik',
    ],
  },
  depo: {
    sayfalar: ['/stok', '/malzemeler', '/etiket-merkezi', '/sevkiyat', '/satin-alma', KISISEL],
    kartlar: [
      'stok-acik-istekler', 'stok-dusuk', 'stok-eksik-emir', 'stok-sayim', 'satin-alma-mal-kabul-bekleyen', 'sevkiyat-bekleyen',
      'sevkiyat-gecikmis',
    ],
    // 4594 D3: deponun günü; istek, mal kabul, sevkiyat, kritik stok ve sayım; hareket ve tedarik akışı.
    kaynaklar: [
      'stok-istek-is', 'satin-alma-mal-kabul-is', 'sevkiyat-is', 'stok-eksik-emir-is', 'stok-dusuk-is', 'stok-sayim-is',
      'stok-istek-olcu', 'satin-alma-mal-kabul-olcu', 'stok-kritik-olcu', 'stok-hareket-olcu', 'stok-hareket-grafik', 'satin-alma-akis-grafik',
    ],
    widgetlar: ['bugun-dikkat', 'stok-istek-olcu', 'satin-alma-mal-kabul-olcu', 'stok-kritik-olcu', 'stok-hareket-olcu'],
    tuslar: ['stok-mal-kabul', 'stok-hazirlik', 'stok-tasi', 'stok-sayim', 'satin-alma-talep-ac'],
  },
  satin_alma: {
    sayfalar: ['/satin-alma', '/malzemeler', '/musteri-tedarikci', '/stok', KISISEL],
    kartlar: [
      'satin-alma-onay-bekleyen', 'satin-alma-acik-talep', 'satin-alma-teslim-bekleyen', 'satin-alma-mal-kabul-bekleyen',
      'satin-alma-acik-siparis', 'stok-dusuk', 'stok-eksik-emir', 'malzemeler-onay-bekleyen',
    ],
    // 4594 D3: satın almacının günü; geciken teslim, ihtiyacı geçen talep, onay, karar, sipariş; kritik stok ve malzeme eksiği.
    kaynaklar: [
      'satin-alma-is', 'satin-alma-onay-is', 'stok-dusuk-is', 'stok-eksik-emir-is', 'malzemeler-onay-is',
      'satin-alma-olcu', 'stok-kritik-olcu', 'satin-alma-akis-grafik', 'stok-hareket-grafik',
    ],
    widgetlar: ['bugun-dikkat', 'mini-satin-alma', 'satin-alma-akis-grafik', 'stok-kritik-olcu', 'stok-hareket-olcu'],
    tuslar: ['satin-alma-talep-ac', 'satin-alma-siparis-ver', 'satin-alma-geciken-teslim', 'satin-alma-teklifler', 'satin-alma-fason', 'tedarikci-yeni'],
  },
  muhasebe_finans: {
    sayfalar: ['/finans', '/musteri-tedarikci', '/satin-alma', '/siparisler', '/stok', '/uretim-emirleri', KISISEL],
    kartlar: [
      'finans-geciken-tahsilat', 'finans-yaklasan-odeme', 'finans-nakit', 'finans-portfoy-cek', 'finans-kur-usd', 'finans-kur-eur',
      'satin-alma-onay-bekleyen', 'siparisler-geciken',
    ],
    // 4594 D5: muhasebenin günü; vadesi geçen tahsilat, yaklaşan ödeme, satın alma onayı, termin; nakit, alacak, borç, çek.
    kaynaklar: [
      'finans-is', 'satin-alma-onay-is', 'siparisler-termin-is', 'finans-olcu', 'siparisler-aylik-olcu', 'siparisler-termin-grafik',
    ],
  },
  satis: {
    sayfalar: ['/siparisler', '/musteri-tedarikci', KISISEL, '/idari-isler'],
    kartlar: ['siparisler-acik-teklif', 'siparisler-geciken', 'siparisler-yaklasan-termin', 'siparisler-aylik'],
    // 4594 D6: satışın günü; onay, teklif, termin; aylık sipariş.
    kaynaklar: [
      'siparisler-onay-is', 'siparisler-teklif-is', 'siparisler-termin-is', 'siparisler-aylik-olcu', 'siparisler-termin-grafik', 'siparisler-aylik-grafik',
    ],
    widgetlar: ['bugun-dikkat', 'siparisler-termin-grafik', 'siparisler-aylik-olcu'],
    tuslar: ['siparis-yeni', 'teklif-yeni', 'siparis-onay-bekleyen', 'teklif-revizyon', 'musteri-yeni', 'satin-alma-talep-ac'],
  },
  sevkiyat: {
    sayfalar: ['/sevkiyat', '/siparisler', '/stok', KISISEL, '/idari-isler'],
    kartlar: ['sevkiyat-bekleyen', 'sevkiyat-gecikmis', 'siparisler-geciken', 'siparisler-yaklasan-termin'],
    // 4594 D6: sevkiyatın günü; bekleyen ve geciken sevkiyat, termin.
    kaynaklar: [
      'sevkiyat-is', 'siparisler-termin-is', 'siparisler-aylik-olcu', 'siparisler-termin-grafik',
    ],
  },
  cam: {
    sayfalar: ['/cnc-kurulum', '/cizimler', '/recete-rota', '/malzemeler', '/arkon', '/uretim-emirleri', KISISEL],
    kartlar: [
      'rota-acik-revizyon', 'rota-onay-bekleyen', 'arkon-hazirlik', 'uretim-emirleri-acik', 'malzemeler-onay-bekleyen',
    ],
    // 4594 D6: CAM; rota, hazırlık, malzeme onayı; üretim gidişatı.
    kaynaklar: [
      'rota-revizyon-is', 'rota-onay-is', 'arkon-hazirlik-is', 'malzemeler-onay-is', 'uretim-emirleri-uretim-olcu', 'uretim-emirleri-uretim-grafik',
    ],
  },
  bakim: {
    sayfalar: ['/arkon', '/istasyonlar', '/cnc-kurulum', '/stok', '/satin-alma', KISISEL],
    kartlar: [
      'arkon-bakim', 'istasyonlar-duran-makine', 'istasyonlar-calisan-makine', 'kalibrasyon-vadesi-gecen', 'idari-isler-acik-talep',
    ],
    // 4594 D6: bakımın günü; arıza, duran makine, kalibrasyon, tesis talebi; makine ve OEE.
    kaynaklar: [
      'arkon-bakim-is', 'istasyonlar-duran-is', 'kalibrasyon-is', 'idari-isler-is', 'istasyonlar-makine-olcu', 'oee-olcu', 'istasyonlar-makine-grafik', 'uretim-emirleri-durus-grafik', 'oee-makine-grafik',
    ],
  },
  insan_kaynaklari: {
    sayfalar: ['/ik', '/personel', '/vardiya', '/idari-isler', KISISEL],
    kartlar: ['kisiler-eksik-bilgi', 'istasyonlar-personel', 'vardiya-bugun', 'idari-isler-acik-talep'],
    // 4594 D6: İK; eksik personel bilgisi, vardiyasız kişi, tesis talebi.
    kaynaklar: [
      'kisiler-eksik-is', 'vardiya-vardiyasiz-is', 'idari-isler-is', 'idari-isler-olcu',
    ],
  },
  idari_isler: {
    sayfalar: ['/idari-isler', '/nizamiye', '/personel', '/vardiya', KISISEL],
    kartlar: ['idari-isler-acik-talep', 'idari-isler-kontrol', 'idari-isler-arac', 'nizamiye-beklenen', 'nizamiye-iceride'],
    // 4594 D6: idari işler; talep, kontrol, araç, kapı.
    kaynaklar: [
      'idari-isler-is', 'nizamiye-is', 'idari-isler-olcu',
    ],
  },
  guvenlik_gorevlisi: {
    sayfalar: ['/nizamiye', '/idari-isler', KISISEL],
    kartlar: ['nizamiye-beklenen', 'nizamiye-iceride', 'nizamiye-bos-kart'],
    // 4594 D6: kapı; beklenen ve içerideki ziyaretçi, boş kart.
    kaynaklar: [
      'nizamiye-is', 'nizamiye-olcu',
    ],
  },
  // Müdür (kart 1773, 1772; düzen 4594 a): halkalar, Bugün dikkat, canlı atölye ve grafikler; ayrıntı Yönetim panosunda.
  // Kart süzgeci var (4594 a, 1390 a ve 1773'ü değiştirir): kişisel kartlar ana sayfaya gelmez; şirket özeti altta kapalı (1593 c).
  mudur: {
    sayfalar: ['/uretim-emirleri', '/plan', '/recete-rota', '/siparisler', '/satin-alma', '/stok', '/kalite-merkezi', '/finans', '/akis'],
    kartlar: [
      'kalite-merkezi-yonetim-uygunsuzluk', 'finans-yonetim-nakit', 'finans-yonetim-alacak', 'finans-yonetim-borc', 'finans-yonetim-kar',
      'finans-yonetim-aylik', 'ik-yonetim-izinli', 'uretim-emirleri-yonetim-gunluk', 'uretim-emirleri-yonetim-durus', 'satin-alma-yonetim-ozet',
      'satin-alma-yonetim-akis', 'rota-yonetim-acik-emir', 'rota-yonetim-geciken-emir', 'rota-yonetim-uretim-akisi', 'plan-yonetim-doluluk',
      'stok-yonetim-deger', 'stok-yonetim-kritik', 'stok-yonetim-hareket', 'stok-yonetim-aylik-deger', 'istasyonlar-makine-durumu', 'sevkiyat-geciken',
    ],
    kaynaklar: [
      'istasyonlar-duran-is', 'siparisler-onay-is', 'siparisler-termin-is', 'uretim-emirleri-planlanacak-is', 'sevkiyat-is', 'malzemeler-onay-is', 'kalibrasyon-is',
      // 4594 D3: onaylar yöneticinin işidir; yetkisi olana görünür.
      'satin-alma-onay-is', 'rota-onay-is',
      'uretim-emirleri-uretim-olcu', 'oee-olcu', 'istasyonlar-makine-olcu', 'siparisler-aylik-olcu',
      'uretim-emirleri-uretim-grafik', 'istasyonlar-makine-grafik', 'oee-is-merkezi-grafik', 'uretim-emirleri-durus-grafik', 'siparisler-termin-grafik',
      'oee-bilesen-grafik', 'oee-makine-grafik', 'uretim-emirleri-hurda-grafik', 'siparisler-aylik-grafik',
    ],
    widgetlar: ['istasyonlar-makine-grafik', 'uretim-emirleri-uretim-olcu', 'oee-olcu', 'siparisler-termin-grafik', 'bugun-dikkat'],
    tuslar: ['satin-alma-onay-bekleyenler', 'siparis-onay-bekleyen', 'arkon-uretim', 'plan-sirasi', 'plan-kapasite', 'satin-alma-geciken-teslim', 'satin-alma-talep-ac'],
  },
};

// Müdür rolleri (2177): genel müdür ve yardımcısı Müdür'ün görünümünü, alan müdürleri yetkisinin türediği ekip rolünün görünümünü alır.
const TUREYEN_GORUNUMLER: Readonly<Record<string, string>> = {
  genel_mudur: 'mudur', genel_mudur_yardimcisi: 'mudur', planlama_muduru: 'planlama_proje', satin_alma_muduru: 'satin_alma',
  uretim_muduru: 'vardiya_sorumlusu',
};

export const ROL_GORUNUMLERI: Readonly<Record<string, RolGorunumu>> = {
  ...TEMEL_GORUNUMLER,
  ...Object.fromEntries(Object.entries(TUREYEN_GORUNUMLER).flatMap(([rol, kaynak]) => {
    const gorunum = TEMEL_GORUNUMLER[kaynak];
    return gorunum ? [[rol, gorunum]] : [];
  })),
};

// Kur ve faiz şeridi (1394 a) yalnız bu rollerde. Yönetici rolü her zaman görür.
export const SERIT_ROLLERI: Readonly<Record<string, readonly string[]>> = {
  'kur-faiz': ['muhasebe_finans', 'satin_alma', 'mudur', 'genel_mudur', 'genel_mudur_yardimcisi', 'satin_alma_muduru'],
};

export const YONETICI_ROLU = 'yonetici';

// null: süzgeç yok (tam görünüm).
export interface EtkinGorunum {
  sayfalar: ReadonlySet<string> | null;
  // Menü sırası: rollerin listeleri sırayla, tekrarsız.
  sayfaSirasi: readonly string[];
  kartlar: ReadonlySet<string> | null;
  kaynaklar: ReadonlySet<string> | null;
}

export const TAM_GORUNUM: EtkinGorunum = { sayfalar: null, sayfaSirasi: [], kartlar: null, kaynaklar: null };

// Görünüm seçilirken okunan kodlar (4692): ekrandan açılan rolün kendi kodu burada listede yoktur, kopyalandığı yerleşik rolün kodu gelir.
export const gorunumRolKodlari = (kullanici: { roller?: readonly string[] | undefined; gorunumRolleri?: readonly string[] | undefined }): readonly string[] | undefined =>
  kullanici.gorunumRolleri ?? kullanici.roller;

// Birden çok rol: listeler birleşir. Rol bilgisi yoksa (eski oturum, akıllı saat belirteci) ya da rollerden biri listesizse tam görünüm.
export function etkinGorunum(roller: readonly string[] | undefined): EtkinGorunum {
  if (roller === undefined || roller.length === 0) return TAM_GORUNUM;
  const gorunumler = roller.map((r) => ROL_GORUNUMLERI[r]);
  if (gorunumler.some((g) => g === undefined)) return TAM_GORUNUM;
  const sayfaSirasi = [...new Set((gorunumler as RolGorunumu[]).flatMap((g) => g.sayfalar))];
  return {
    sayfalar: new Set(sayfaSirasi),
    sayfaSirasi,
    kartlar: new Set((gorunumler as RolGorunumu[]).flatMap((g) => g.kartlar)),
    kaynaklar: new Set((gorunumler as RolGorunumu[]).flatMap((g) => g.kaynaklar ?? [])),
  };
}

// Widget panelinin hazır dizilimi için rollerin görünümleri, sırayla. Yöneticinin kendi listesi yoktur (tam görünüm); panelde müdürün
// dizilimiyle başlar. Listesiz öteki rol burada düşer.
export const widgetGorunumleri = (roller: readonly string[] | undefined): readonly RolGorunumu[] =>
  (roller ?? []).flatMap((r) => ROL_GORUNUMLERI[r === YONETICI_ROLU ? 'mudur' : r] ?? []);

// Listesi olmayan şerit herkese açıktır; listesi olan yalnız o rollerde ve yöneticide görünür. Rol bilgisi yoksa görünmez:
// "yalnız" kararı belirsiz durumda gevşemesin.
export function seritRolGorunurMu(anahtar: string, roller: readonly string[] | undefined): boolean {
  const izinli = SERIT_ROLLERI[anahtar];
  if (izinli === undefined) return true;
  return (roller ?? []).some((r) => r === YONETICI_ROLU || izinli.includes(r));
}

// Sık kullanılanların en çok sayısı (2951): kişinin kendi menüsü kısa kalsın; tablo kısıtı (profil_menu_tercihi) aynı sayıdır.
export const MENU_SIK_SINIRI = 10;
