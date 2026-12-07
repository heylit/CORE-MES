// 4213-2: kural geçişinin zod'suz sabitleri (istemci gerekçe penceresi değer olarak ithal eder; şema uretim-emirleri.ts'te).

// 4273 (karar 07.12 madde 1-6): gerekçeyle geçilebilen sunucu engelleri. Terminal "Gerekçeyle geç" penceresinde bu kuralları gerekçeyle onaylar.
// hazirlik-maddesi: CNC dışındaki hazırlık maddeleri (madde kodu izde ayrı alanda, Risk t).
export const KURAL_GECISI_KURALLARI = [
  'makine-ayrimi', 'atama-disi', 'cnc-kurulumu', 'hazirlik-maddesi', 'kapsam-disi', 'yetkinlik-yok', 'makine-yetkinligi-yok', 'makine-secilmeli',
] as const;
export type KuralGecisiKurali = (typeof KURAL_GECISI_KURALLARI)[number];
export const KURAL_GECISI_GEREKCE_EN_AZ = 10;
export const KURAL_GECISI_GEREKCE_EN_COK = 500;

// 4271 (karar 07.12 madde 1 ve 2): alışma kipinde veri bozmadan geçilen engeller. 4273'ten sonra her biri kendi satırıyla Uyarır/Durdurur
// (ilk dördü Gerekçeyle geç de) olur; eski izler 'alisma' kipiyle kalır.
export const ALISMA_KURALLARI = ['kapsam-disi', 'yetkinlik-yok', 'makine-yetkinligi-yok', 'makine-secilmeli', 'durusta-sayim', 'muayene-belgesi', 'kisi-karti'] as const;
export type AlismaKurali = (typeof ALISMA_KURALLARI)[number];

// 4273 madde 6: terminalin kendi sorduğu engeller (sunucu denetlemez). Gerekçeyle geç'te gerekçe ve iz sunucuya yazılır; yazılamazsa iş durur.
export const ISTEMCI_GECIS_KURALLARI = ['hedef-asimi', 'eksik-bitirme', 'talimat-eksigi'] as const;
export type IstemciGecisKurali = (typeof ISTEMCI_GECIS_KURALLARI)[number];

// Geçiş defterinin bütün kuralları (Geçilen kurallar listesi).
export const GECIS_DEFTERI_KURALLARI = [...new Set([...KURAL_GECISI_KURALLARI, ...ALISMA_KURALLARI, ...ISTEMCI_GECIS_KURALLARI])] as
  readonly (KuralGecisiKurali | AlismaKurali | IstemciGecisKurali)[];
export type GecisDefteriKurali = KuralGecisiKurali | AlismaKurali | IstemciGecisKurali;

// 4273: satır etkisi. Değerler 4213 kipleriyle aynıdır (durdur: Durdurur, sor: Gerekçeyle geç, gec: Uyarır).
export const TERMINAL_ETKILERI = ['durdur', 'sor', 'gec'] as const;
export type TerminalEtkisi = (typeof TERMINAL_ETKILERI)[number];
export const TERMINAL_ETKI_ADI: Readonly<Record<TerminalEtkisi, string>> = { durdur: 'Durdurur', sor: 'Gerekçeyle geç', gec: 'Uyarır' };
// Sıkılık sırası: kurulum varsayılanından daha gevşek satır sayılır (Risk y).
export const ETKI_SIKILIGI: Readonly<Record<TerminalEtkisi, number>> = { durdur: 2, sor: 1, gec: 0 };
