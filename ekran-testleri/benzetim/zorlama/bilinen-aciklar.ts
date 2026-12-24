import type { Ihlal } from './kosucu.ts';

// Kartı açık, düzeltmesi beklenen hata. Düştü yerine "denenmedi, kart no" yazılır ki yeni hata eski hatanın arasında kaybolmasın; koşu yine yeşil olmaz.
// Kart kapanınca satır silinir; hata sürüyorsa yeniden düştü olur. Desen dar yazılır: aynı kuralın başka yerdeki ihlali kapsama girmez.
export interface BilinenAcik {
  kart: number;
  kural: string;
  yer: RegExp;
  // Kural aynı yerde birden çok şey arıyorsa hangisi.
  beklenen?: string;
  // Dizide geçmesi gereken işlemler; biri yoksa ihlal bu hata değildir.
  islemler: readonly (readonly string[])[];
  ne: string;
}

export const BILINEN_ACIKLAR: readonly BilinenAcik[] = [
  { kart: 4979, kural: 'K1', yer: /^HM-.*, statü OP \d+, serbest$/, islemler: [['kismi-fason']], ne: 'fasondan dönen kol parçası üst emrin eksisine teslim edilemiyor' },
  { kart: 4979, kural: 'K5', yer: /^emir \d+, HM-(?!.*, lot ).*, statü OP \d+$/, islemler: [['kismi-fason']], ne: 'fasondan dönen kol parçası üst emrin eksisine teslim edilemiyor' },
  { kart: 4988, kural: 'K11', yer: /^emir \d+$/, beklenen: 'her operasyonda sağlam sayım', islemler: [['hatali-ayir'], ['hatali-karar'], ['bitir']], ne: 'sağlam sayımı olmayan operasyon kapanıyor, sonraki adımda ayrılıp kabul edilen parça sevk ediliyor' },
];

// Kayıtlı dizi yalnız kendi kartıyla bilinir: kapanmış hatanın dönüşü, deseni benzeyen açık kartın arkasında kalmaz.
export const bilinenAcik = (i: Pick<Ihlal, 'kural' | 'yer'> & Partial<Pick<Ihlal, 'beklenen'>>, islemler: ReadonlySet<string>, diziKarti?: string | null): BilinenAcik | null =>
  BILINEN_ACIKLAR.find((b) => (diziKarti === undefined || String(b.kart) === diziKarti) && b.kural === i.kural && b.yer.test(i.yer) && (b.beklenen === undefined || b.beklenen === i.beklenen)
    && b.islemler.every((l) => l.some((x) => islemler.has(x)))) ?? null;
