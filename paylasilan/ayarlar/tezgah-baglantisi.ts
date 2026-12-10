import type { AyarTanimi } from '../ayar-tanimi.ts';
import { LSV2_LISTESI_EN_UZUN } from '../lsv2-makineleri.ts';

// Deneme (kart 3373, ADR 0033): kapalıyken ya da TMIV2_TEZGAH_MTCONNECT_ADRESI yokken hiçbir istek atılmaz.
export const TEZGAH_BAGLANTISI_AYARLARI = {
  'tezgah-baglantisi.okuma': {
    modul: 'tezgah-baglantisi',
    tur: 'boolean',
    varsayilan: false,
    baslik: 'Tezgâh bağlantısı okuması (deneme)',
    aciklama: 'Açıkken tezgahların ortak MTConnect servisinden anlık değerler her okuma aralığında (varsayılan 5 saniye), yalnız okunarak alınır ve Tezgâh bağlantısı (deneme) ekranında SmartES değerleriyle yan yana gösterilir. Tezgaha komut gitmez; üretim kaydına, sayıma ve stoğa hiçbir şey işlenmez. Servis adresi sunucunun ortam değişkeninde yoksa açık olsa da istek atılmaz.',
  },
  // Servis başka sistemleri de besleyebilir: kod değiştirmeden yavaşlatılabilsin (kart 3659). Art arda hatada aralık kendiliğinden uzar.
  'tezgah-baglantisi.okuma-araligi': {
    modul: 'tezgah-baglantisi',
    tur: 'sayi',
    varsayilan: 5,
    enAz: 5,
    enCok: 60,
    ondalik: 0,
    baslik: 'Tezgâh bağlantısı okuma aralığı (saniye)',
    aciklama: 'Tezgâh servisinin iki okuma turu arasındaki süre. Servis başka sistemleri de besliyorsa yükseltin. Art arda hatada aralık 60 saniyeye kadar ikiye katlanarak uzar, başarılı turda bu değere döner. Okuma kapalıyken etkisizdir.',
  },
  // Kart 3680: değer geçmişi tablosunun üst sınırı; aşılınca temizlikte en eski satırlar silinir ve veri boşluğu kaydı yazılır.
  'tezgah-baglantisi.satir-siniri': {
    modul: 'tezgah-baglantisi',
    tur: 'sayi',
    varsayilan: 2_000_000,
    // Yanlışlıkla düşük değer son 24 saati siler: alt sınır 100.000.
    enAz: 100_000,
    enCok: 100_000_000,
    ondalik: 0,
    baslik: 'Tezgâh değer geçmişi satır sınırı',
    aciklama: 'Tezgâh değer geçmişi tablosunun en çok satır sayısı. Temizlikte önce 24 saatten eski satırlar silinir; sınır yine aşılıyorsa en eski satırlar silinir ve zaman çizelgesine "satır sınırı" veri boşluğu yazılır. Doluluk, Tezgâh bağlantısı (deneme) ekranının üstünde görünür. Okuma kapalıyken etkisizdir.',
  },
  // Kart 3753: Heidenhain kumandalarını LSV2 ile doğrudan okur. Makine listesi ortam değişkenindedir; liste boşken açık olsa da bağlantı açılmaz.
  'tezgah-baglantisi.lsv2-okuma': {
    modul: 'tezgah-baglantisi',
    tur: 'boolean',
    varsayilan: false,
    baslik: 'Heidenhain okuması',
    aciklama: 'Açıkken Heidenhain kontrollü tezgâhlar LSV2 ile (TCP 19000) okuma aralığında, yalnız okunarak sorgulanır: durum, program ve tümce numarası, oranlar, alarm, iş milindeki takım, eksen konumları, kumanda sürümü ve ayarda adresi verilmişse parça sayacı. Makineye komut, dosya ya da PLC yazması gitmez; parola gönderilmez. Makine bağlantıyı reddederse (kapalı ya da SmartES tutuyor) zorlanmaz, sonra yeniden denenir. "Heidenhain makineleri" listesi boşsa açık olsa da bağlantı açılmaz.',
  },
  // Kart 3753 (kullanıcı kararı: PLCDEBUG, koşullu): sayaç için kumandaya PLCDEBUG girişi yapılır; bu düzey PLC yazmayı da açar.
  'tezgah-baglantisi.lsv2-plc-sayaci': {
    modul: 'tezgah-baglantisi',
    tur: 'boolean',
    varsayilan: false,
    baslik: 'PLC sayacı okuması',
    aciklama: 'Dikkat: bu okuma kumandada yazma yetkisi de açan PLCDEBUG giriş düzeyini kullanır; CORE yalnız ayardaki sayaç adresini okuyabilir, yazma ve kontrol komutu gönderemez. Açıkken, makine listesinde sayaç adresi verilmiş makinelerde parça sayacı PLC belleğinden okunur: parolasız giriş yalnız sayaç okunurken açıktır, okunduktan hemen sonra çıkılır. Kapalıyken giriş hiç yapılmaz, sayaç boş kalır. "Heidenhain okuması" anahtarından bağımsızdır; o kapalıyken etkisizdir. İlk açılış deneme kurulumunda tek makinede yapılır.',
  },
  // Kart 3757: makine listesi ortam değişkeni yerine burada; yalnız yönetici değiştirir, değişiklik denetim kaydına yazılır.
  'tezgah-baglantisi.lsv2-makineleri': {
    modul: 'tezgah-baglantisi',
    tur: 'metin',
    varsayilan: '',
    enUzun: LSV2_LISTESI_EN_UZUN,
    bosOlabilir: true,
    bicim: 'lsv2-makineleri',
    baslik: 'Heidenhain makineleri',
    aciklama: 'Makine kodu SmartES\'tekiyle aynı olmalı. Yalnız kurum içi IP; kapı her zaman 19000. Sayaç adresi isteğe bağlı (D ve 4\'ün katı). Kaydedince sonraki okumada geçerli olur; değişiklik denetim kaydına yazılır. Liste boşsa bağlantı açılmaz.',
  },
  // Kart 3790: takım tablosu FILE giriş düzeyi ister; bu düzey kumandada yazmayı da açtığı için ayrı anahtar, varsayılan kapalı.
  'tezgah-baglantisi.lsv2-seyrek-okuma': {
    modul: 'tezgah-baglantisi',
    tur: 'boolean',
    varsayilan: false,
    baslik: 'Heidenhain seyrek okuma (takım tablosu)',
    aciklama: 'Dikkat: bu okuma kumandada dosya yazmayı da açan FILE giriş düzeyini kullanır; CORE yalnız takım tablosunu (TOOL.T) okuyabilir, dosya yükleyemez, silemez, NC programı okumaz. Açıkken takım tablosu seyrek okuma aralığında okunur: parolasız giriş yalnız tablo okunurken açıktır, okunduktan hemen sonra çıkılır. Geçmişe yalnız ömür ve kilit değişikliği yazılır. Kapalıyken giriş hiç yapılmaz. "Heidenhain okuması" kapalıyken etkisizdir.',
  },
  'tezgah-baglantisi.lsv2-seyrek-aralik-dk': {
    modul: 'tezgah-baglantisi',
    tur: 'sayi',
    varsayilan: 10,
    enAz: 2,
    enCok: 240,
    ondalik: 0,
    baslik: 'Heidenhain seyrek okuma aralığı (dakika)',
    aciklama: 'Takım tablosunun iki okuması arasındaki süre. Seyrek okuma kapalıyken etkisizdir.',
  },
  // Kart 4289 madde 5 (kart "a" 08.12): örnek makine terminalinde tezgâh sayacının üretim emrine yazılışı; varsayılan Onayla.
  'tezgah-baglantisi.sayim-yazimi': {
    modul: 'tezgah-baglantisi',
    tur: 'secim',
    varsayilan: 'onayla',
    secenekler: [{ deger: 'kapali', etiket: 'Kapalı' }, { deger: 'onayla', etiket: 'Onayla' }, { deger: 'dogrudan', etiket: 'Doğrudan' }],
    baslik: 'Tezgâh: sayım yazımı',
    aciklama: 'Örnek makine terminalinde tezgâh sayacından gelen sağlam adedin üretim emrine yazılışı. Onayla: operatör "Sayımı onayla" ile yazar. Doğrudan: okunan yeni üretim artışı onay beklemeden, yaklaşık 10 saniyede bir, makinedeki işi açan kişi adına yazılır; geçişten önce birikmiş fark yazılmaz. Çok büyük artış, adıma girenden fazla sayım, eşlenmemiş ya da yetkisiz kişi ve SmartES\'ten sayılan makine yazılmaz, terminalde nedeniyle bekler. Kapalı: makine adedi yazılmaz; fire, duruş ve bitir yine çalışır. Tezgâha hiçbir şey gönderilmez.',
  },
  // Kart 4347 D4 (n1): ısınma ve benzeri programların sayaç artışı üretim değil deneme sayılır; Onayla, Doğrudan ve OEE aynı listeyi okur.
  'tezgah-baglantisi.sayilmayan-programlar': {
    modul: 'tezgah-baglantisi',
    tur: 'metin',
    varsayilan: '',
    enUzun: 2000,
    bosOlabilir: true,
    baslik: 'Tezgâh: sayılmayan programlar',
    aciklama: 'Sayaç artışı üretim sayılmayan NC programları (ısınma, ölçüm, temizlik); virgülle ya da noktalı virgülle ayırın. Program adı tam eşleşir (klasör yolu, büyük-küçük harf ve I/İ farkı yok sayılır). Bu programların artışı deneme sayılır: tezgâh adedine, Onayla farkına ve Doğrudan yazımına girmez; Sayım\'da iş satırında "ısınma programı" işareti çıkar. Değişiklik geçmiş günlerin deneme sayfasını da yeniden hesaplar; önceden yazılmış sayım değişmez. Boşsa her program sayılır.',
  },
} as const satisfies Record<string, AyarTanimi>;
