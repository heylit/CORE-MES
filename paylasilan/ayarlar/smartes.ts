import type { AyarTanimi } from '../ayar-tanimi.ts';
import { siklikSecenekleri } from '../okuma-sikligi.ts';

// Ana anahtar (karar 3b): okuma ve yazma (iş emri gönderimi) birlikte açılır ve kapanır. TMI "ERP'ye aktarıldı" işaretini koymaz (346 a).
// Sonradan eklenen akışların her birinin ayrı anahtarı vardır ve kapalı gelir; ana anahtar kapalıysa hiçbiri çalışmaz.
export const SMARTES_AYARLARI = {
  'smartes.baglanti': {
    modul: 'smartes',
    tur: 'boolean',
    varsayilan: false,
    baslik: 'SmartES bağlantısı',
    aciklama: 'Açıkken makine gerçekleşenleri SmartES\'ten okunur ve SmartES karşılığı olan istasyonların iş emirleri SmartES\'e gönderilebilir (nasıl gideceği "iş emri gönderimi" ayarında); CORE "ERP\'ye aktarıldı" işaretini koymaz. Servis adresi sunucuda tanımlı değilse açık olsa da istek çıkmaz.',
  },
  // 5099 (kullanıcı kararı 25.12).
  'smartes.gonderim-kipi': {
    modul: 'smartes', tur: 'secim', varsayilan: 'elle', secenekler: [{ deger: 'elle', etiket: 'Elle' }, { deger: 'otomatik', etiket: 'Otomatik' }],
    baslik: 'SmartES: iş emri gönderimi',
    aciklama: 'Elle: yeni iş emri ve değişiklik, biri üretim emrindeki SmartES rozetinden Gönder demeden SmartES\'e gitmez. Otomatik: planlı ve başlamış emrin iş emirleri ve değişiklikleri kendiliğinden gider. İki kipte de CORE\'da biten ya da iptal edilen iş SmartES\'te kendiliğinden kapanır.',
  },
  // 4529 (kullanıcı kararı 16.12), 4664 (21.12, boş süre 0 sayılmaz): CORE süresini kendi hareketlerinden hesaplar; SmartES'e süre yazmak isteğe bağlıdır.
  'smartes.sure-gonderimi': {
    modul: 'smartes',
    tur: 'boolean',
    varsayilan: false,
    baslik: 'SmartES: süre gönderimi',
    aciklama: 'Kapalıyken yeni iş emrinin hazırlık, üretim ve yenileme süreleri SmartES\'e boş gider (SmartES kendi süresini kullanır); var olan iş emrinde SmartES\'teki süre aynen korunur, boşsa boş kalır ve rotada süre değişmesi gönderim tetiklemez. Açıkken parça başı saniye olarak gider: hazırlık = rotadaki hazırlık + ayar, üretim = birim süre - değişim, yenileme = değişim süresi. Ayar değişince açık iş emirleri bir kez yeniden gönderilir.',
  },
  // 4531 (kullanıcı kararı 16.12): SmartES'teki bütün iş emirleri CORE'da bir tabloya alınır; açıkken yalnız okur.
  'smartes.is-emri-senkronu': {
    modul: 'smartes',
    tur: 'boolean',
    varsayilan: false,
    baslik: 'SmartES: iş emri senkronu',
    aciklama: 'Açıkken SmartES\'teki bütün iş emirleri (kapanmışlar dahil) CORE\'da iş emri aynasına alınır: ilk okuma geçmişi sayfa sayfa okur, sonra 5 dakikada bir son 30 gün, günde bir tam okuma. CORE\'un gönderdikleri işaretlenir, SmartES\'te silinen satır kapandı olur. İlk tam okumanın bittiği an senkronun açılış anıdır ve değişmez.',
  },
  'smartes.kalite-ambar-okumasi': {
    modul: 'smartes',
    tur: 'boolean',
    varsayilan: false,
    baslik: 'SmartES kalite, hurda ve ambar okuması',
    aciklama: 'Açıkken (ve SmartES bağlantısı da açıkken) on beş dakikada bir SmartES\'ten red/hurda, ambar hareketi ve kalite kontrol sonuçları okunup yalnız saklanır. Stok ya da kalite kayıtlarına işlenmez; SmartES\'te kayıt "aktarıldı" diye işaretlenmez.',
  },
  'smartes.tanim-gonderimi': {
    modul: 'smartes',
    tur: 'boolean',
    varsayilan: false,
    baslik: 'SmartES tanım gönderimi',
    aciklama: 'Açıkken (ve SmartES bağlantısı da açıkken) SmartES\'te henüz tanımı olmayan aktif istasyonlar ve stok kartları SmartES\'e tanım olarak gönderilir; SmartES\'te kodu zaten olan kayıt gönderilmez. Kod eşlemesi gönderimle kendiliğinden yazılmaz; iş emri gönderimi için Kod eşlemeleri ekranından eşleyin.',
  },
  // 4584 (kullanıcı kararı 17.12): proje kodu iş emriyle gider; SmartES'te olmayan proje açılır. Geri alma SmartES'te projeyi pasife almaktır.
  'smartes.proje-gonderimi': {
    modul: 'smartes',
    tur: 'boolean',
    varsayilan: false,
    baslik: 'SmartES: proje gönderimi',
    aciklama: 'Açıkken projesi olan üretim emrinin iş emirleri SmartES\'e proje koduyla gider. Proje SmartES\'te yoksa önce proje açılır (kod ve adın ilk 50 karakteri); açılana kadar o emrin iş emirleri bekler. Açılınca projeli açık iş emirleri bir kez yeniden gönderilir; projesiz emirler değişmez.',
  },
  'smartes.yeni-emir-sahibi': {
    modul: 'smartes', tur: 'secim', varsayilan: 'core', secenekler: [{ deger: 'core', etiket: 'CORE' }, { deger: 'smartes', etiket: 'SmartES' }],
    baslik: 'SmartES\'ten alınan emrin sahibi',
    aciklama: 'CORE: SmartES\'ten yeni alınan emir CORE\'da düzenlenir, başlatılır ve bitirilir; SmartES\'in sayımı da gelmeye devam eder. SmartES: emir SmartES\'ten yönetilir, CORE\'da kilitlidir; yönetici isterse emir sayfasından devralır. Var olan emirler değişmez.',
  },
  // 4850: SmartES'in var olan satırı güncelleme çağrısına verdiği cevap canlıda denenmedi; denenene kadar kapalı gelir.
  'smartes.devralinan-guncelleme': {
    modul: 'smartes',
    tur: 'boolean',
    varsayilan: false,
    baslik: 'SmartES: devralınan emrin satırını güncelleme',
    aciklama: 'Açıkken CORE\'a devralınmış ve üretimi SmartES\'ten gelmeye devam eden emrin adedi değişince SmartES\'teki var olan satır güncellenir; adımı CORE\'da bir kişi bitirince ya da emir iptal olunca kapatılır. Bitişi SmartES\'ten gelen adımın satırı kapatılmaz. SmartES\'te elle değiştirilmiş adet ezilmez, yeni iş emri açılmaz, kapanmış satır yeniden açılmaz; gönderilemezse nedeni emrin Kayıtlar sekmesinde yazar. Kapalıyken satırı SmartES\'te elle kapatırsınız.',
  },
  // 5410: pasif işin SmartES'te yeniden açılması canlıda denenmedi; tek emirle denenene kadar kapalı gelir.
  'smartes.bekletme-yansitma': {
    modul: 'smartes',
    tur: 'boolean',
    varsayilan: false,
    baslik: 'SmartES: beklemedeki emrin işini pasife alma',
    aciklama: 'Açıkken CORE\'da beklemeye alınan emrin SmartES\'e gönderilmiş ama başlamamış işleri orada pasife alınır, bekletme kalkınca yeniden açılır. Açıldığı anda beklemede olan bütün emirlere uygulanır. Süren çalışma durdurulmaz; elle eşlenen iş ve kişinin pasife aldığı iş değişmez. Beklerken adedi, stoğu ya da operasyonu değişen iş kendiliğinden açılmaz, gönderilince açılır. Kapalıyken gönderilmiş iş SmartES\'te açık kalır ve emirde uyarı görünür. Beklemedeki emrin başlamamış işi bu ayardan bağımsız olarak gönderilmez.',
  },
  'smartes.makine-okumasi': {
    modul: 'smartes',
    tur: 'boolean',
    varsayilan: false,
    baslik: 'SmartES canlı makine okuması',
    aciklama: 'Açıkken (ve SmartES bağlantısı da açıkken) her makinenin anlık durumu, programı, parça sayacı ve iş mili yükü dakikada bir SmartES\'ten okunur ve SmartES > Makineler canlı ekranında gösterilir. Her turda makine başına bir istek atılır; SmartES\'e hiçbir şey yazılmaz.',
  },
  'smartes.sayim-aktarimi': {
    modul: 'smartes',
    tur: 'boolean',
    varsayilan: false,
    baslik: 'SmartES: sayım aktarımı',
    aciklama: 'Açıkken sayım kaynağı SmartES seçilen istasyonların sağlam adetleri SmartES\'ten alınır ve o istasyonlarda terminalden sağlam sayım yapılmaz. Adetin onaysız mı onayla mı yazılacağını "SmartES: sayım yazımı" seçer. Kapatılınca aktarım durur, terminal yeniden sayar; kapalıyken başlamış SmartES kayıtları sonradan aktarılmaz.',
  },
  // 4277 (kullanıcı kararı 08.12, 3173 b ve 3193 a yerine): adet varsayılan olarak onaysız yazılır; Onayla bugünkü onay yoludur.
  'smartes.sayim-yazimi': {
    modul: 'smartes',
    tur: 'secim',
    varsayilan: 'dogrudan',
    secenekler: [{ deger: 'dogrudan', etiket: 'Doğrudan' }, { deger: 'onayla', etiket: 'Onayla' }],
    baslik: 'SmartES: sayım yazımı',
    aciklama: 'Doğrudan: SmartES\'ten okunan sağlam adet ve eşlenmiş fire onay beklemeden, okuma turunda üretim emrine ve stoğa yazılır; kişi SmartES kullanıcı eşlemesinden gelir. Yazılamayan adet kaybolmaz, her turda yeniden denenir. Sayaç sıfırlanması gibi büyük düşüş ve eşlenmemiş fire Onay bekliyor listesine düşer. Onayla: her adet SmartES > Onay bekliyor listesine düşer, biri onaylamadan yazılmaz. Kip değişince listede bekleyen eski satırlar kendiliğinden yazılmaz.',
  },
  // 4676 (kullanıcı kararı 22.12: "varsa alsın, yoksa sayıyı alsın"): değer kişi numarasıdır; etkin kişi denetimi smartes modülündedir.
  'smartes.eslenmemis-kisi': {
    modul: 'smartes',
    tur: 'sayi',
    bicim: 'kisi',
    varsayilan: null,
    enAz: 1,
    enCok: 2_147_483_647,
    ondalik: 0,
    baslik: 'Eşlenmemiş SmartES kullanıcısı için kişi',
    aciklama: 'SmartES kullanıcısı CORE\'da kimseye eşlenmemişse, satırda kullanıcı yoksa ya da eşlendiği kişi pasifse sayım ve hareket bu kişiyle yazılır; SmartES kullanıcısının adı kayıtta ve üretim emirlerinin Kayıtlar sayfasında görünür. Seçilmezse böyle kayıtlar eşleme yapılana kadar bekler. Sonradan eşleme yapmak yazılmış kayıtları değiştirmez.',
  },
  // 3445 a: zamanlanmış okumaların sıklığı (SmartES sayfası); varsayılanlar bugünkü aralıklardır.
  'smartes.is-emri-durumu-sikligi': {
    modul: 'smartes', tur: 'secim', varsayilan: '5dk', secenekler: siklikSecenekleri(['elle', '5dk', '15dk', '60dk']),
    baslik: 'SmartES: üretim sayıları okuma sıklığı',
    aciklama: 'SmartES\'ten okuma sıklığı (üretim sayıları). SmartES sayfasındaki "Şimdi oku" hemen okur.',
  },
  'smartes.durus-sikligi': {
    modul: 'smartes', tur: 'secim', varsayilan: '15dk', secenekler: siklikSecenekleri(['elle', '5dk', '15dk', '60dk']),
    baslik: 'SmartES: duruşlar okuma sıklığı',
    aciklama: 'SmartES\'ten okuma sıklığı (duruşlar). SmartES sayfasındaki "Şimdi oku" hemen okur.',
  },
  'smartes.alarm-sikligi': {
    modul: 'smartes', tur: 'secim', varsayilan: '15dk', secenekler: siklikSecenekleri(['elle', '5dk', '15dk', '60dk']),
    baslik: 'SmartES: alarmlar okuma sıklığı',
    aciklama: 'SmartES\'ten okuma sıklığı (alarmlar). SmartES sayfasındaki "Şimdi oku" hemen okur.',
  },
  'smartes.kalite-ambar-sikligi': {
    modul: 'smartes', tur: 'secim', varsayilan: '15dk', secenekler: siklikSecenekleri(['elle', '5dk', '15dk', '60dk']),
    baslik: 'SmartES: kalite, hurda ve ambar okuma sıklığı',
    aciklama: 'SmartES\'ten okuma sıklığı (kalite, hurda ve ambar). SmartES sayfasındaki "Şimdi oku" hemen okur.',
  },
  'smartes.makine-sikligi': {
    modul: 'smartes', tur: 'secim', varsayilan: '1dk', secenekler: siklikSecenekleri(['elle', '1dk', '5dk', '15dk']),
    baslik: 'SmartES: canlı makine durumu okuma sıklığı',
    aciklama: 'SmartES\'ten okuma sıklığı (canlı makine durumu). Seyrekleşince Makineler canlı ekranı o kadar eski gösterir. SmartES sayfasındaki "Şimdi oku" hemen okur.',
  },
  'smartes.ilerleme-sikligi': {
    modul: 'smartes', tur: 'secim', varsayilan: '5dk', secenekler: siklikSecenekleri(['elle', '5dk', '15dk', '60dk']),
    baslik: 'SmartES: iş emri ilerlemesi okuma sıklığı',
    aciklama: 'SmartES\'ten okuma sıklığı (iş emri ilerlemesi). SmartES sayfasındaki "Şimdi oku" hemen okur.',
  },
  'smartes.hesap-sikligi': {
    modul: 'smartes', tur: 'secim', varsayilan: '60dk', secenekler: siklikSecenekleri(['elle', '60dk', 'gunluk']),
    baslik: 'SmartES: hesaplar (OEE, çevrim süresi) okuma sıklığı',
    aciklama: 'SmartES\'ten okuma sıklığı (SmartES hesapları: OEE, çevrim süresi). SmartES sayfasındaki "Şimdi oku" hemen okur.',
  },
  'smartes.liste-sikligi': {
    modul: 'smartes', tur: 'secim', varsayilan: 'gunluk', secenekler: siklikSecenekleri(['elle', 'gunluk']),
    baslik: 'SmartES: tanım listeleri okuma sıklığı',
    aciklama: 'SmartES\'ten okuma sıklığı (tanım listeleri). SmartES sayfasındaki "Şimdi oku" hemen okur.',
  },
  'smartes.devreye-dort-goz': {
    modul: 'smartes',
    tur: 'boolean',
    varsayilan: false,
    baslik: 'Devreye almayı ikinci kişi onaylasın',
    aciklama: 'Açıkken SmartES\'te ilerlemiş emri devreye alan yönetici doğrudan yazamaz; hazırladığını onaya gönderir, başka bir yönetici onaylayınca adet ve stok yazılır. Kapalıyken (varsayılan) tek yönetici yazar. Ayar kapatılınca bekleyen istekler kendiliğinden yazılmaz: başka yönetici onaylar ya da hazırlayan geri çeker.',
  },
} as const satisfies Record<string, AyarTanimi>;
