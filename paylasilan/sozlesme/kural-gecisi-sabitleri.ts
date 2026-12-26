// 4213-2: kural geçişinin zod'suz sabitleri (istemci gerekçe penceresi değer olarak ithal eder; şema uretim-emirleri.ts'te).

// 4273 (karar 07.12 madde 1-6): gerekçeyle geçilebilen sunucu engelleri. Terminal "Gerekçeyle geç" penceresinde bu kuralları gerekçeyle onaylar.
// hazirlik-maddesi: CNC dışındaki hazırlık maddeleri (madde kodu izde ayrı alanda, Risk t).
export const KURAL_GECISI_KURALLARI = [
  'makine-ayrimi', 'atama-disi', 'cnc-kurulumu', 'hazirlik-maddesi', 'kapsam-disi', 'yetkinlik-yok', 'makine-yetkinligi-yok', 'makine-secilmeli',
  // 4366 a: öncül adımın adımdan sonraki beklemesi (kuruma, soğuma) bitmeden başlatma.
  'bekleme-bitmedi',
  // 4471 D2 (karar 14.12 "a Risk cizgisiyle"): bekletilmiş emirde başlatma; kalite nedenli bekletme her etkide durur (Risk U1).
  'emir-beklemede',
  // 4471 D3: ilk parça kararı beklerken bitirme; iki etki (bitir komutunda gerekçe penceresi yok). Karar bekleyen Kalite Merkezi'nde kalır.
  'ilk-parca-bitirme',
  // 4623 B (Risk k5 ve k4): SmartES işi bu makinede çalışıyor bildirirken CORE'da başlamamış adımı terminalden başlatma (kişi eşlemesi
  // bekliyor gibi). Veri bozmaz: sahip CORE'a önce kaydedendir, SmartES hareketi "iki yerde başlatıldı" kalır.
  'smartes-calisiyor',
  // 4693 D2 (kart 22.12 madde 1 a): emirde seçili olmayan makinede başlatma ya da sürdürme; kurulum Gerekçeyle geç.
  'emir-makinesi-disi',
] as const;
export type KuralGecisiKurali = (typeof KURAL_GECISI_KURALLARI)[number];
export const KURAL_GECISI_GEREKCE_EN_AZ = 10;
export const KURAL_GECISI_GEREKCE_EN_COK = 500;

// 4271 (karar 07.12 madde 1 ve 2): alışma kipinde veri bozmadan geçilen engeller. 4273'ten sonra her biri kendi satırıyla Uyarır/Durdurur
// (ilk dördü Gerekçeyle geç de) olur; eski izler 'alisma' kipiyle kalır.
// 4620 D5c2 (karar madde 3 a, KURGU T8): üretim lotunda operatörün hurda sayımı; hurda hatalı lotu (-H) ve kalite kararıyla ayrılır. İki etki, Uyarır.
// 4706 (kullanıcı 22.12): malzemesi istasyonda görünmeyen işi kartsız başlatma. Gerekçesi başlatma kaydındadır (stok), deftere yalnız Uyarır yazılır.
export const ALISMA_KURALLARI = ['kapsam-disi', 'yetkinlik-yok', 'makine-yetkinligi-yok', 'makine-secilmeli', 'durusta-sayim', 'muayene-belgesi', 'kisi-karti', 'lotta-hurda', 'kartsiz-baslatma'] as const;
export type AlismaKurali = (typeof ALISMA_KURALLARI)[number];

// 4273 madde 6: terminalin kendi sorduğu engeller (sunucu denetlemez). Gerekçeyle geç'te gerekçe ve iz sunucuya yazılır; yazılamazsa iş durur.
export const ISTEMCI_GECIS_KURALLARI = ['hedef-asimi', 'eksik-bitirme', 'talimat-eksigi'] as const;
export type IstemciGecisKurali = (typeof ISTEMCI_GECIS_KURALLARI)[number];

// 4275 (kart madde 6; karar 07.12 SM3 "c"): Üretim akışından elle üretim girişinde engel başına Durdur ya da Uyarıyla geç. Terminal
// satırlarından ayrıdır: elle girişte terminal etkisi okunmaz. Kullanıcı 08.12: üretenin istasyon kapsamı, çizim ve malzeme yok da
// ayarlıdır (varsayılan Uyarıyla geç); girenin kendi kapsamı ve elle giriş yetkisi geçilmez. Yayın başlatmada sorulmaz (yalnız görünüm),
// elle girişi zaten durdurmaz. Malzeme yok (kart "a"; kullanıcı 08.12 07:35 önceki adımın parçası da): yalnız elle girişte eksik girdi
// istasyonda eksiye düşer. Terminalin kendi satırı ayrıdır (4390).
export const ELLE_ENGELLERI = [
  'ilk-parca', 'makine-dolu', 'istasyon-dolu', 'yetkinlik', 'kapsam', 'smartes-makinesi', 'hazirlik', 'cizim', 'malzeme-yok', 'atama-disi', 'makine-ayrimi',
  // 4560 (karar 17.12 madde 3): Üretim akışından fasona gidiş, önceki adımda sayılmamış parçayı da gönderebilir.
  'fason-gidis-asimi',
  // 4668 D2 (kullanıcı 21.12): Üretim akışından fasona gidiş, önceki adım başlamadan da onayla yazılır.
  'fason-sira',
  // 4924 D3 (kullanıcı 24.12): üretim, emrin hammaddesinin mal kabulünden önceye yazılıyor.
  'hammadde-once',
] as const;
export type ElleEngeli = (typeof ELLE_ENGELLERI)[number];
export const ELLE_ENGEL_KILITLI: readonly ElleEngeli[] = [];
export type AyarliElleEngeli = ElleEngeli;
// Ayar anahtarı tek noktalıdır (ayar_anahtar_bicimi).
export const elleEngelAyari = <K extends AyarliElleEngeli>(kod: K) => `uretim-emirleri.elle-engel-${kod}` as const;
export type ElleEngelAyari = ReturnType<typeof elleEngelAyari<AyarliElleEngeli>>;
export const ELLE_ENGEL_KIPLERI = ['durdur', 'uyar'] as const;
export type ElleEngelKipi = (typeof ELLE_ENGEL_KIPLERI)[number];
export const ELLE_ENGEL_ADI: Readonly<Record<ElleEngeli, string>> = {
  'ilk-parca': 'İlk parça kararı bekleniyor', 'makine-dolu': 'Makine o saatte dolu', 'istasyon-dolu': 'İstasyon o saatte dolu',
  yetkinlik: 'Yetkinlik yok', kapsam: 'İstasyon kapsamı dışında', 'smartes-makinesi': 'SmartES makinesi', hazirlik: 'Hazırlık eksik',
  cizim: 'Çizim revizyonu', 'malzeme-yok': 'Malzeme istasyonda yok',
  'atama-disi': 'İş başka yere atanmış', 'makine-ayrimi': 'Makine başka işe ayrılmış', 'fason-gidis-asimi': 'Önceki adımda sayılmamış parça fasona gidiyor',
  'fason-sira': 'Önceki adım başlamadı', 'hammadde-once': 'Üretim, hammadde girişinden önce',
};
// Elle girişin geçiş defterine yazdığı, terminalde karşılığı olmayan kurallar (öteki elle engelleri terminal kuralının adıyla yazılır).
// 4390: malzeme-yok terminalden de 'gec' kipiyle yazılır.
export const ELLE_GECIS_KURALLARI = ['ilk-parca', 'makine-dolu', 'istasyon-dolu', 'smartes-makinesi', 'malzeme-yok', 'fason-gidis-asimi', 'fason-sira', 'hammadde-once'] as const;
export type ElleGecisKurali = (typeof ELLE_GECIS_KURALLARI)[number];

// 4697: önceki adımın parçası eksikken başlatma. Kendi üç kipi vardır (durdur, uyar, direkt); defter kipi 'gec'tir.
export const ONCEKI_ADIM_KURALLARI = ['onceki-hatali', 'onceki-teslim'] as const;
export type OncekiAdimKurali = (typeof ONCEKI_ADIM_KURALLARI)[number];

// Geçiş defterinin bütün kuralları (Geçilen kurallar listesi).
export const GECIS_DEFTERI_KURALLARI = [...new Set([...KURAL_GECISI_KURALLARI, ...ALISMA_KURALLARI, ...ISTEMCI_GECIS_KURALLARI, ...ELLE_GECIS_KURALLARI, ...ONCEKI_ADIM_KURALLARI])] as
  readonly GecisDefteriKurali[];
export type GecisDefteriKurali = KuralGecisiKurali | AlismaKurali | IstemciGecisKurali | ElleGecisKurali | OncekiAdimKurali;

// 4273: satır etkisi. Değerler 4213 kipleriyle aynıdır (durdur: Durdurur, sor: Gerekçeyle geç, gec: Uyarır).
export const TERMINAL_ETKILERI = ['durdur', 'sor', 'gec'] as const;
export type TerminalEtkisi = (typeof TERMINAL_ETKILERI)[number];
export const TERMINAL_ETKI_ADI: Readonly<Record<TerminalEtkisi, string>> = { durdur: 'Durdurur', sor: 'Gerekçeyle geç', gec: 'Uyarır' };
// Sıkılık sırası: kurulum varsayılanından daha gevşek satır sayılır (Risk y).
export const ETKI_SIKILIGI: Readonly<Record<TerminalEtkisi, number>> = { durdur: 2, sor: 1, gec: 0 };

// Terminal penceresi, iş geçmişi ve Geçilen kurallar listesi aynı adları okur.
export const GECIS_KURALI_ADI: Readonly<Record<GecisDefteriKurali, string>> = {
  'makine-ayrimi': 'Makine başka işe ayrılmış', 'atama-disi': 'İş başka yere atanmış', 'cnc-kurulumu': 'NC program eksik',
  'hazirlik-maddesi': 'Hazırlık maddesi eksik', 'kapsam-disi': 'İstasyon kapsamı dışında', 'yetkinlik-yok': 'İstasyon yetkinliği yok',
  'makine-yetkinligi-yok': 'Makine yetkinliği yok', 'makine-secilmeli': 'Makine seçilmedi', 'durusta-sayim': 'Duruşta sayım',
  'muayene-belgesi': 'Muayene belgesi eksik', 'kisi-karti': 'Kişi kartı okutulmadı', 'hedef-asimi': 'Hedefi aşan sayım',
  'eksik-bitirme': 'Hedefe ulaşmadan bitirme', 'talimat-eksigi': 'Zorunlu talimat maddesi eksik',
  'ilk-parca': 'İlk parça kararı bekleniyor', 'makine-dolu': 'Makine o saatte dolu', 'istasyon-dolu': 'İstasyon o saatte dolu',
  'smartes-makinesi': 'SmartES makinesi', 'malzeme-yok': 'Malzeme istasyonda yok', 'bekleme-bitmedi': 'Bekleme bitmeden başlatma',
  'emir-beklemede': 'Emir beklemede', 'ilk-parca-bitirme': 'İlk parça kararı beklerken bitirme',
  'fason-gidis-asimi': 'Önceki adımda sayılmamış parça fasona gitti', 'smartes-calisiyor': 'SmartES\'te çalışıyor',
  'lotta-hurda': 'Üretim lotunda hurda', 'fason-sira': 'Önceki adım başlamadan fasona gidiş',
  'emir-makinesi-disi': 'Emirde seçili olmayan makine',
  'onceki-hatali': 'Önceki adımda hatalı ya da rework\'te parça', 'onceki-teslim': 'Önceki adımın parçası teslim alınmadı',
  'kartsiz-baslatma': 'Malzemesi görünmeden kartsız başlatma', 'hammadde-once': 'Üretim, hammadde girişinden önce',
};
// 4273 (karar 07.12 madde 1, 2): etki satırları ve kurulum varsayılanı (4271 öncesi davranış, Risk z). Alışma ön ayarı yalnız 4271'in yedi
// satırını Uyarır yapar; "Kurulum varsayılanları" her satırı buradaki değere döndürür.
export const TERMINAL_ETKI_KURULUMU = {
  'uretim-emirleri.terminal-makine-ayrimi': 'gec', 'uretim-emirleri.terminal-atama-disi': 'gec',
  'uretim-emirleri.terminal-kapsam-disi': 'durdur', 'uretim-emirleri.terminal-yetkinlik': 'durdur', 'uretim-emirleri.terminal-makine-yetkinligi': 'durdur',
  'uretim-emirleri.terminal-makine-secilmeli': 'durdur', 'uretim-emirleri.terminal-hedef-asimi': 'sor', 'uretim-emirleri.terminal-eksik-bitirme': 'gec',
  'uretim-emirleri.terminal-talimat-eksigi': 'gec', 'uretim-emirleri.terminal-durusta-sayim': 'durdur', 'uretim-emirleri.terminal-muayene-belgesi': 'durdur',
  'uretim-emirleri.terminal-kisi-karti': 'durdur', 'uretim-emirleri.terminal-bekleme-bitmedi': 'gec',
  // 4390 (kullanıcı 11.12): karar 3340 terminalde ayarlı olur; kurulumda Uyarır, Durdurur satırdan seçilir. Elle girişin satırından ayrıdır.
  'uretim-emirleri.terminal-malzeme-yok': 'gec',
  // 4471 D2: bugünkü davranış (bekletilmiş emir başlamaz) kurulumdur; gevşetmek yöneticinin seçimidir.
  'uretim-emirleri.terminal-emir-beklemede': 'durdur',
  // 4471 D3: bugünkü davranış (karar gelmeden bitmez) kurulumdur.
  'uretim-emirleri.terminal-ilk-parca-bitirme': 'durdur',
  // 4623 B (Risk k4; 08.12 engel varsayılanı): Uyarır.
  'uretim-emirleri.terminal-smartes-calisiyor': 'gec',
  // 4693 D2 (kart 22.12 madde 1 a): operatör gerekçeyle başlatır, iz kalır.
  'uretim-emirleri.terminal-emir-makinesi-disi': 'sor',
  // 4620 D5c2 (08.12 engel varsayılanı): Uyarır; hurda yazılır, iz kalır.
  'uretim-emirleri.terminal-lotta-hurda': 'gec',
  // 4706 (kullanıcı 22.12): kart isteğe bağlı; iş başlar, iz kalır.
  'uretim-emirleri.terminal-kartsiz-baslatma': 'gec',
} as const;
export type TerminalEtkiAyari = keyof typeof TERMINAL_ETKI_KURULUMU;
export const ALISMA_ON_AYARI: readonly TerminalEtkiAyari[] = [
  'uretim-emirleri.terminal-kapsam-disi', 'uretim-emirleri.terminal-yetkinlik', 'uretim-emirleri.terminal-makine-yetkinligi',
  'uretim-emirleri.terminal-makine-secilmeli', 'uretim-emirleri.terminal-durusta-sayim', 'uretim-emirleri.terminal-muayene-belgesi',
  'uretim-emirleri.terminal-kisi-karti',
];
// Satırın bölümü: Başlatırken (dilim 1) ya da Üretim sırasında. Gönderme bölümü 4273-2'dedir.
export const TERMINAL_URETIM_SIRASINDA: readonly TerminalEtkiAyari[] = [
  'uretim-emirleri.terminal-hedef-asimi', 'uretim-emirleri.terminal-eksik-bitirme', 'uretim-emirleri.terminal-talimat-eksigi',
  'uretim-emirleri.terminal-durusta-sayim', 'uretim-emirleri.terminal-muayene-belgesi', 'uretim-emirleri.terminal-kisi-karti',
  'uretim-emirleri.terminal-malzeme-yok', 'uretim-emirleri.terminal-ilk-parca-bitirme', 'uretim-emirleri.terminal-lotta-hurda',
];

// 4988: hatalı ayrılan parçanın önceki operasyonda sayılmamış adedi ve yazısı. Sunucunun sorusu, geçiş defteri, terminal ve kalite aynı sözü söyler.
// gelmedi: önceki operasyon fasondur ya da kalite kararı bekliyor; "sayımında yok" demek yanlış olurdu.
export interface HataliSayilmayan { adet: number; opNo: number; gelmedi: boolean }
export const sayilmayanMetni = (s: HataliSayilmayan): string => `OP ${String(s.opNo)} ${s.gelmedi ? 'adımından gelmedi' : 'sayımında yok'}: ${String(s.adet)} adet`;
