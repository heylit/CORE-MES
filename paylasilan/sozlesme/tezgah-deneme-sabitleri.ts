// Tezgâh deneme sayfası (kart 3811) sabitleri; zod taşımaz, istemci değer olarak ithal eder.
export const DENEME_PENCERELERI = ['bugun', 'dun', 'yedi-gun'] as const;
export type DenemePenceresi = (typeof DENEME_PENCERELERI)[number];

export const VARSAYILAN_CEVRIMDE_PARCA = 1;
// Program eşleşmesi (3811-2, 4128): kesin, Proses'teki parça ve OP'nin NC program kaydıyla; tahmin, kayıt yokken programda parça no ve OP
// bulunarak; uyusmuyor, kayıt var ama okunan program onlardan biri değil.
export const PROGRAM_ESLESMELERI = ['kesin', 'tahmin', 'uyusmuyor', 'bilinmiyor'] as const;
export type ProgramEslesmesi = (typeof PROGRAM_ESLESMELERI)[number];
export const VARSAYILAN_DURUS_ESIGI_DK = 5;

// Gerçek çevrim (4128): en az bu kadar üretim artışı ve geçerli çevrim aralığı yoksa hesaplanmaz ("örnek az"). Standart ile gerçek çevrim
// arasında bu kattan büyük fark varsa performans "standart şüpheli" işaretlenir. Öneridir; değiştirilecekse yalnız burada.
export const CEVRIM_ESIKLERI = { enAzArtis: 5, enAzAralik: 3, standartSupheKati: 2 } as const;

// 4624 bölüm 2: tezgâh başına okunacağı öğe elle seçilebilen değerler (özet alan adları); seçim yoksa otomatik kural.
export const ALAN_SECIMLERI = ['isMiliYuku', 'isMiliHizi', 'isMiliSicakligi', 'takim', 'ilerleme'] as const;
export type AlanSecimi = (typeof ALAN_SECIMLERI)[number];
export type AlanSecimleri = Record<AlanSecimi, string | null>;

// Heidenhain'de alarm okunamıyorsa geçişte alarmın alınacağı yer (4128); seçilmediyse null.
export const ALARM_KAYNAKLARI = ['smartes', 'terminal'] as const;
export type AlarmKaynagi = (typeof ALARM_KAYNAKLARI)[number];

// Geçiş hazırlığı eşikleri öneridir ve yalnız burada durur (sunucu hesabı ve ekran metni bunları okur).
export const GECIS_ESIKLERI = { veriBoslugu: 0.02, sayacFarki: 0.01, enAzIs: 3, programEslesmesi: 0.95, saatFarkiSn: 60, isEslesmesi: 0.95, uyusmazlik: 0.02 } as const;
// a-f ilk tanım; g (üretim artışlarının işe bağlanması) ve h (uyuşmayan program oranı) 3811-2. Ölçüt "ölçülemez" olabilir (4128): kaynak
// o bilgiyi hiç vermiyor; eksik sayılmaz.
export const GECIS_OLCUTLERI = ['esleme', 'veri-boslugu', 'sayac-farki', 'program-eslesmesi', 'alarm-okunuyor', 'saat-farki', 'is-eslesmesi', 'uyusmazlik'] as const;
export type GecisOlcutu = (typeof GECIS_OLCUTLERI)[number];

// 4289 D3: Doğrudan kipte makinenin sayım yazımını bekleten neden (terminal durumu ve pano uyarısı).
export const SAYIM_BEKLEMELERI = ['buyuk-fark', 'asim', 'kisi-yok', 'smartes', 'okuma-yok', 'sayac-sifirlandi', 'baska-makine', 'hata'] as const;
export type SayimBeklemesi = (typeof SAYIM_BEKLEMELERI)[number];

// 4347 D3: PartCount'un bu alt türleri adet değil hedef ya da kalan sayısıdır; sayılacak sayaç seçilmediyse atlanır, "birden çok sayaç"
// uyarısında da sayılmaz.
export const SAYILMAYAN_SAYAC_ALT_TURLERI = ['TARGET', 'REMAINING'] as const;

// 4347 D4: iş satırındaki sayaç sağlığı işaretleri (yalnız gösterim; farkın olası nedeni).
export const SAYAC_UYARILARI = ['donuk', 'sicrama', 'isinma', 'kayip-olasi', 'kaynak-degisti'] as const;
export type SayacUyarisi = (typeof SAYAC_UYARILARI)[number];
// Donuk: işte, standart çevrimin bu katı kadar çalışma süresi boyunca sayaç artmadı.
export const DONUK_CEVRIM_KATI = 3;
