// 1207 c: fasonda hurdaya ayrılan ve firmadan gelmeyen parça için hatalı türleri (göç 20261029116000). GKK bu kodlarla gelen parçayı
// firmada sayar; kod bu yüzden sabittir, adı ve aktifliği yöneticinindir. Ekran kodu kilitlemek için okur; zod taşımaz.
export const FIRMADA_HURDA_KODU = 'FSN-HURDA';
export const FIRMADAN_GELMEDI_KODU = 'FSN-GELMEDI';
export const SABIT_HURDA_KODLARI: readonly string[] = [FIRMADA_HURDA_KODU, FIRMADAN_GELMEDI_KODU];
// 4649 a: terminalde duraklatma yok; iş değişimi ve makinenin başka cihaza devri nedenli duruştur (göç 20261221090000). Kod yoksa ya da
// pasifse yazan taraf eski nedensiz duraklatmaya düşer (Risk 3: operatör iş değiştirebilsin).
export const IS_DEGISIMI_KODU = 'IS-DEGISIMI';
export const CIHAZ_DEVRI_KODU = 'CIHAZ-DEVRI';

// 5356: ekranın kendiliğinden seçtiği ya da önerdiği neden bu anahtarla bulunur (durus_nedeni.anahtar). Numara ve ad
// yöneticinin elinde değişir, anahtar değişmez; karşılığı olmayan anahtarda ekran nedensiz devam eder.
export const DURUS_ANAHTARLARI = ['bakim', 'mola', 'ariza', 'takim', 'kalite', 'malzeme'] as const;
export type DurusAnahtari = (typeof DURUS_ANAHTARLARI)[number];

// Neden listesindeki kullanım sütununun penceresi.
export const NEDEN_KULLANIM_GUNU = 90;
