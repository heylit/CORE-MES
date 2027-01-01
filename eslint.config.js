import tseslint from 'typescript-eslint';

// Varsayılan yasaktır: listeye yazılmamış yeni paylasilan dosyası kırmızı kalır, unutulan zod dosyası pakete sızmaz.
// Liste zod taşımadığı bilinen dosyalardır. Yol çözülmez, belirteç metni sınanır: serbest olan yalnız düz yazımdır.
// Satır başına bir ad, sıralı: iki dalın eklediği adlar aynı satırda çakışmasın.
const ZODSUZ = [
  'ag-araligi',
  'alt-parca-karari',
  'atolye-sabitleri',
  'bakim-isleri',
  'denetim-adlari',
  'denetim-dofu',
  'durum-gecis',
  'ekran-yollari',
  'etiket-kodu',
  'etiket-piktogramlari',
  'etiket-sabitleri',
  'fai-raporu',
  'fason-kontrol',
  'fason-parca-metni',
  'fazla-miktari',
  'finans-motor/donustur',
  'finans-motor/kapanis',
  'finans-motor/kdv',
  'finans-motor/motor',
  'firma-kodu',
  'form-dsl',
  'gkk-kunyesi',
  'gkk-sablonlari',
  'gkk-sonucu',
  'hata',
  'iade-beklentisi',
  'iade-yerine-emri',
  'ik-motor/arayuz',
  'ik-motor/bicim',
  'ik-motor/motor',
  'ik-motor/sabitler',
  'imza-yetkisi-denetim',
  'imza-yetkisi-hesap',
  'imza-yetkisi-sabitleri',
  'is-adlari',
  'islem-adlari',
  'islemler',
  'istek-kimligi',
  'izin-basamaklari',
  'kapanan-kalite-formlari',
  'kayit-aramasi',
  'kaynakta-muayene',
  'kimlik-no',
  'km-operasyon',
  'kod-sozlugu',
  'kontrol-lotu-bolme',
  'kontrol-lotu-gecmisi',
  'liste-gorunumu',
  'logo-baglanti-metni',
  'lsv2-makineleri',
  'malzeme-alternatif-ozeti',
  'mesai-penceresi',
  'numara',
  'okuma-sikligi',
  'olcum-gecerliligi',
  'olcum-raporu',
  'operator-hazirligi',
  'ortam',
  'pano-okumalari',
  'pdf-renk',
  'pdf/belge-pdf',
  'pfmea',
  'plaka',
  'plan-cikarilan',
  'plan-farki',
  'rol-gorunumleri',
  'sartname-degeri',
  'satin-alma-belgeleri',
  'satin-alma-form-pdf',
  'sayfa-tanimi',
  'sayfalar',
  'sayfalar/kalite-merkezi',
  'sayim-yigini',
  'sevk-duragi',
  'sevk-yuku',
  'sevkiyat-is',
  'siparis-kapanisi',
  'sistem-formlari',
  'smartes-alim-eksikleri',
  'sorun-degerleri',
  'sozlesme/adim-matrisi-kurali',
  'sozlesme/belge-eposta-sabitleri',
  'sozlesme/belge-listesi-sabitleri',
  'sozlesme/bildirim-kural-sabitleri',
  'sozlesme/cnc-alan-farki',
  'sozlesme/cnc-tezgah-kurali',
  'sozlesme/cnc-uc-seti',
  'sozlesme/degisiklik-yonetimi-sabitleri',
  'sozlesme/dis-kaynak-sabitleri',
  'sozlesme/durus-nedenleri-sabitleri',
  'sozlesme/emir-durumu',
  'sozlesme/emir-turleri',
  'sozlesme/eposta-olay-sablonlari',
  'sozlesme/eposta-sabitleri',
  'sozlesme/finansman',
  'sozlesme/formlar-izgara',
  'sozlesme/formlar-kural',
  'sozlesme/formlar-oge-siniri',
  'sozlesme/formlar-olcum',
  'sozlesme/formlar-paket',
  'sozlesme/formlar-sabitleri',
  'sozlesme/gecikme-nedenleri',
  'sozlesme/gonderme-kurallari',
  'sozlesme/hatali-kurul-sabitleri',
  'sozlesme/kademe-sabitleri',
  'sozlesme/kalibrasyon-kurali',
  'sozlesme/kalite-merkezi-tedarikci-degerlendirmesi',
  'sozlesme/kategori-agaci-sabitleri',
  'sozlesme/kural-gecisi-sabitleri',
  'sozlesme/logo-gecisi-sabitleri',
  'sozlesme/nizamiye-sabitleri',
  'sozlesme/operator-uyarilari',
  'sozlesme/ortak-dosyalar-sabitleri',
  'sozlesme/planlama-atolye-sabitleri',
  'sozlesme/planlanamama-sabitleri',
  'sozlesme/proje-kategorileri',
  'sozlesme/proses-kural-sabitleri',
  'sozlesme/proses-on-rota-sabitleri',
  'sozlesme/rota-dal-kurali',
  'sozlesme/siparis-degerlendirme-sabitleri',
  'sozlesme/stok-harita-sabitleri',
  'sozlesme/stok-kontrol-sabitleri',
  'sozlesme/talep-statu-sabitleri',
  'sozlesme/tezgah-deneme-sabitleri',
  'sozlesme/toplanti-sabitleri',
  'sozlesme/uretim-akisi-sabitleri',
  'sozlesme/uretim-girisi-sabitleri',
  'sozlesme/uretim-kaynagi-sabitleri',
  'sozlesme/ust-kayit-listesi',
  'sozlesme/yonetim-belgesi-sabitleri',
  'sozlesme/yonetim-belgesi-yukleme',
  'tarih-araligi',
  'tedarik-tipi',
  'tedarikci-degerlendirme-sorulari',
  'teklif-kosulu',
  'teklif-uyarisi',
  'tesis-zamani',
  'teslim-takvimi',
  'test-fiksturleri/plan-golge',
  'test-fiksturleri/sevk-yuku-ornekleri',
  'test-fiksturleri/vardiya-donemi',
  'tezgah-katalogu',
  'toplu',
  'uretim-hedefi',
  'urun-kapasitesi',
  'uygulama',
  'uygunluk-belgesi',
  'vardiya-donemi',
  'veri-temizleme',
];
const PAYLASILAN_DEGERI = String.raw`^(?:#paylasilan|\..*/paylasilan)/(?!(?:${ZODSUZ.join('|')})\.ts$|pdf/yazi-tipleri/[\w-]+\.ttf\?url$)`;
const SOZLESME_MESAJI =
  "istemci paylasilan'ı yalnız tip olarak ithal eder: değer ithali zod'u istemci paketine sokabilir, import type kullan; " +
  'zod taşımayan dosya eslint.config.js içindeki listeye eklenir';

// Seçici ayrıştırıcısı desen içinde eğik çizgi kabul etmez.
const desen = (kaynak) => `/${kaynak.replaceAll('/', String.raw`\x2F`)}/`;
const dizge = (kaynak) =>
  `:matches(Literal[value=${desen(kaynak)}], TemplateLiteral[expressions.length=0]:has(> TemplateElement[value.cooked=${desen(kaynak)}]))`;

// no-restricted-imports yalnız import ve export bildirimlerini görür; çağrı biçimleri buradan yakalanır.
const SOZLESME_CAGRILARI = [
  {
    selector: `:matches(ImportExpression, CallExpression[callee.name='require']) > ${dizge(PAYLASILAN_DEGERI)}`,
    message: SOZLESME_MESAJI,
  },
];

// crypto.randomUUID yalnız güvenli bağlamda (https, localhost) vardır; kurum içi sunucuya düz http ile girilen tarayıcıda
// çağrı ekranı düşürür (denetim S-03). Kimlik ortak üreticiden alınır; korumalı tek çağrı orada kalır.
const KIMLIK_URETICISI = 'istemci/src/ortak/veri/istek-kimligi.ts';
const RASTGELE_KIMLIK = [
  {
    selector: ":matches(MemberExpression[property.name='randomUUID'], MemberExpression[property.value='randomUUID'], " +
      "ObjectPattern > Property[key.name='randomUUID'])",
    message: 'crypto.randomUUID düz http bağlamında yoktur; istek-kimligi.ts içindeki ortak üretici kullanılır',
  },
];

// Tek belirteç sınanır: '#kok', '#ana-menu' ve 'url(#abc)' renk değildir.
const HEX_RENK = '^#[0-9a-fA-F]{3,8}$';
const TASARIM = [
  { selector: "JSXAttribute[name.name='style']", message: 'inline stil yok; sınıf ve tasarım değişkeni kullanılır' },
  {
    selector: `JSXAttribute[name.name=/^(fill|stroke|color)$/] ${dizge(HEX_RENK)}`,
    message: 'hex renk yalnız tokens.css içinde olur',
  },
];

// Bir pg istemcisi sorguları sırayla yürütür; aynı transaction istemcisine eşzamanlı sorgu vermek pg'de kullanımdan
// kalkmıştır ve hata sırası belirsizleşir. Promise.all içinde db geçen çağrı işaretlenir; sorgular sırayla beklenir.
// Kapanışta db kullanan yardımcı sözdiziminden görünmez. Var olan ihlaller düzelene kadar uyarıdır (kart #947).
const ESZAMANLI_DB = [
  {
    selector: "CallExpression[callee.object.name='Promise'][callee.property.name=/^(all|allSettled|any|race)$/]:has(Identifier[name='db'])",
    message: 'aynı db istemcisine eşzamanlı sorgu verilmez; Promise.all yerine sorgular sırayla beklenir',
  },
];

// kurallar.ts saftır (ADR 0025 kural 1): aynı girdi aynı sonucu verir, testi saate ve şansa bağlı kalmaz. Zaman ve kimlik
// çağırandan parametre olarak gelir. Argümanlı new Date(x) ayrıştırmadır, serbesttir.
const DETERMINISTIK = [
  {
    selector: ":matches(MemberExpression[object.name='Date'][property.name='now'], NewExpression[callee.name='Date'][arguments.length=0], " +
      "CallExpression[callee.name='Date'])",
    message: 'kurallar.ts saati okumaz; şimdiki zaman çağırandan parametre olarak gelir',
  },
  {
    selector: "MemberExpression[object.name='Math'][property.name='random']",
    message: 'kurallar.ts rastgele sayı üretmez; değer çağırandan parametre olarak gelir',
  },
  {
    selector: ":matches(MemberExpression[property.name='randomUUID'], MemberExpression[property.value='randomUUID'], " +
      "ObjectPattern > Property[key.name='randomUUID'], ImportSpecifier[imported.name='randomUUID'])",
    message: 'kurallar.ts kimlik üretmez; kimlik çağırandan parametre olarak gelir',
  },
];
// Kural girmeden önce ihlali olan istemci dosyaları; ihlal modül başına kapanınca dosya listeden çıkar. Bu dosyalarda
// istemcinin öteki kuralları yukarıdaki istemci girdisinden geçerlidir.
const DETERMINISTIK_BORCU = [
  'istemci/src/moduller/recete-rota/yeni/emirler/kurallar.ts',
  'istemci/src/moduller/kalite-merkezi/yeni/kurallar.ts',
  'istemci/src/moduller/ik/yeni/personel/kurallar.ts',
  'istemci/src/moduller/arkon/yeni/pano/kurallar.ts',
  'istemci/src/moduller/arkon/yeni/operator/kurallar.ts',
  'istemci/src/moduller/arkon/yeni/hazirlik/kurallar.ts',
  'istemci/src/moduller/mesaj/yeni/kurallar.ts',
];

export default [
  // Ajan çalışma ağaçları deponun tam kopyasıdır ve kendi yapılandırmasıyla ayrı tip programı kurar; kökten taranmaz.
  // Arkon MES arayüzü (arkon/web, arkon/shared) değiştirilmeden gömülür ve kendi kurallarıyla yazılmıştır; TMI kuralları
  // yalnız onu bağlayan dosyalara (arkon/*.ts, istemci ve sunucu modülleri) uygulanır.
  // Arkon'un ölçü ayrıştırıcısı ve STEP resim üreticisi ortak çizim parçasına taşındı ama eski haliyle kalır (660 a): istemci tip programının
  // dışındadır, tipleri arkon/web/tsconfig.core.json denetler.
  // deneme/ uygulamanın parçası değil: tek dosyalık tarayıcı denemeleri, birleştirilerek derlenen parçalardan oluşur.
  { ignores: ['istemci/dist/**', '.claude/**', 'arkon/web/**', 'arkon/shared/**', 'arkon/dist/**', 'deneme/**',
    'istemci/src/ortak/cizim/cekirdek/tol.ts', 'istemci/src/ortak/cizim/cekirdek/stepdraw.ts'] },
  // Kural yalnız yapılandırmadan kapanır; dosya içi yorum ihlali gizleyemez.
  { linterOptions: { noInlineConfig: true } },
  {
    files: ['**/*.ts', '**/*.tsx'],
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: {
        project: ['sunucu/tsconfig.json', 'istemci/tsconfig.json', 'ekran-testleri/tsconfig.json'],
        tsconfigRootDir: import.meta.dirname,
      },
    },
    plugins: { '@typescript-eslint': tseslint.plugin },
    rules: {
      // node:test çağrıları söz döndürür ama koşucu bekler; beklenmeyen söz sayılmaz.
      '@typescript-eslint/no-floating-promises': [
        'error',
        { allowForKnownSafeCalls: [{ from: 'package', package: 'node:test', name: ['test', 'describe', 'it'] }] },
      ],
      '@typescript-eslint/no-misused-promises': 'error',
      '@typescript-eslint/consistent-type-imports': 'error',
      // Durum ya da tür eklenince unutulan dal derlemede değil lintte görünür: varsayılan dal yeni durumu sessizce yutmasın diye her
      // durum adıyla yazılır.
      '@typescript-eslint/switch-exhaustiveness-check': 'error',
      // Tipsiz değer unknown alır ve kullanıldığı yerde daraltılır; any denetimi sessizce kapatır.
      '@typescript-eslint/no-explicit-any': 'error',
    },
  },
  // Ayrıştırıcı project listesini sırayla dener ve geçtiği programları da bellekte kurar; ortak listede istemci dosyası için
  // önce bütün sunucu programı kurulur ve lint parçası yığın sınırına dayanır. Her ağaç yalnız kendi programını alır.
  {
    files: ['istemci/**/*.ts', 'istemci/**/*.tsx', 'arkon/**/*.ts'],
    languageOptions: { parserOptions: { project: ['istemci/tsconfig.json'] } },
  },
  {
    files: ['ekran-testleri/**/*.ts'],
    languageOptions: { parserOptions: { project: ['ekran-testleri/tsconfig.json'] } },
  },
  {
    files: ['istemci/**/*.ts', 'istemci/**/*.tsx'],
    rules: {
      '@typescript-eslint/no-restricted-imports': [
        'error',
        { patterns: [{ regex: PAYLASILAN_DEGERI, allowTypeImports: true, message: SOZLESME_MESAJI }] },
      ],
      'no-restricted-syntax': ['error', ...SOZLESME_CAGRILARI, ...RASTGELE_KIMLIK],
    },
  },
  {
    files: ['istemci/**/*.tsx'],
    ignores: ['**/*.test.tsx'],
    rules: { 'no-restricted-syntax': ['error', ...SOZLESME_CAGRILARI, ...RASTGELE_KIMLIK, ...TASARIM] },
  },
  // Arkon belgeleri tipsiz JSON'dur; bu test iç içe alanları (history[n].by, results['1'].by) doğrudan okur. noUncheckedIndexedAccess
  // altında gerçek tip, kırka yakın doğrulamanın yeniden yazılmasını ister; güvenlik testinin doğrulamaları yerinde bırakılır.
  { files: ['sunucu/moduller/arkon/guvenlik.test.ts'], rules: { '@typescript-eslint/no-explicit-any': 'off' } },
  {
    files: ['sunucu/**/*.ts'],
    ignores: ['**/*.test.ts'],
    rules: { 'no-restricted-syntax': ['warn', ...ESZAMANLI_DB] },
  },
  // Test bağlamı taklit eder (randomUUID'li ve randomUUID'siz tarayıcı); üretici çağrıyı typeof denetimiyle korur.
  {
    files: [KIMLIK_URETICISI, 'istemci/**/*.test.ts', 'istemci/**/*.test.tsx'],
    rules: { 'no-restricted-syntax': ['error', ...SOZLESME_CAGRILARI] },
  },
  // Sunucu günlüğü Fastify günlüğüdür (dosya, olay günlüğü, gizleme, istek izi); console satırı bunların hiçbirinden geçmez.
  // Komut satırı giriş dosyaları kullanıcıya terminalde yazar; adıyla hariçtir.
  {
    files: ['sunucu/**/*.ts'],
    ignores: ['**/*.test.ts', 'sunucu/ana.ts', 'sunucu/cekirdek/goc-calistir.ts', 'sunucu/moduller/plan/kiyas-komutu.ts',
      'sunucu/moduller/logo/sahte-kopru-calistir.ts'],
    rules: { 'no-console': 'error' },
  },
  // Kural seçicileri dosya girdisine göre yer değiştirir, birleşmez: her ağacın kendi seçicileri burada yeniden verilir. Saf
  // dosyada db yoktur; eşzamanlı db seçicisi burada hata düzeyindedir.
  {
    files: ['sunucu/**/kurallar.ts', 'sunucu/**/kurallar/*.ts'],
    rules: { 'no-restricted-syntax': ['error', ...ESZAMANLI_DB, ...DETERMINISTIK] },
  },
  {
    files: ['istemci/**/kurallar.ts'],
    ignores: DETERMINISTIK_BORCU,
    rules: { 'no-restricted-syntax': ['error', ...SOZLESME_CAGRILARI, ...RASTGELE_KIMLIK, ...DETERMINISTIK] },
  },
];
