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
  {
    kart: 5208, kural: 'K1', yer: /^HM-BNZ-\d+, IST-\d+, statü OP \d+, serbest$/, islemler: [['teslim-geri-cek', 'teslim-reddet'], ['say-saglam', 'hurda-say']],
    ne: 'yoldayken eksi yazdıran parça, teslim geri çekilince ya da reddedilince istasyona döner; eksi kapanmaz',
  },
];

// Kayıtlı dizi yalnız kendi kartıyla bilinir: kapanmış hatanın dönüşü, deseni benzeyen açık kartın arkasında kalmaz.
export const bilinenAcik = (i: Pick<Ihlal, 'kural' | 'yer'> & Partial<Pick<Ihlal, 'beklenen'>>, islemler: ReadonlySet<string>, diziKarti?: string | null, liste: readonly BilinenAcik[] = BILINEN_ACIKLAR): BilinenAcik | null =>
  liste.find((b) => (diziKarti === undefined || String(b.kart) === diziKarti) && b.kural === i.kural && b.yer.test(i.yer) && (b.beklenen === undefined || b.beklenen === i.beklenen)
    && b.islemler.every((l) => l.some((x) => islemler.has(x)))) ?? null;
