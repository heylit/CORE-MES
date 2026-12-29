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
  // Kaydı bozan adım bunlardan biri olmalı. Dizi ilk ihlalde durduğundan bozan, kabul edilen son adımdır; aynı belirtiyi başka adım verirse düştü kalır.
  sonIslem?: readonly string[];
  // Belirtisi başka hatalarla aynı olan kart yalnız kendi kayıtlı dizisinde bilinir; rastgele dizide düştü kalır.
  yalnizDizi?: true;
  ne: string;
}

export const BILINEN_ACIKLAR: readonly BilinenAcik[] = [
  { kart: 5246, kural: 'K5', yer: /^emir \d+, HM-BNZ-\d+, IST-\d+, statü OP \d+$/, islemler: [['emir-bol']], yalnizDizi: true, ne: 'bölünmüş işin kolu başka işin parçasını kullanır' },
  { kart: 5246, kural: 'K6', yer: /^HM-BNZ-\d+, IST-\d+, lot LT-\d+, statü OP \d+, emir \d+$/, islemler: [['emir-bol']], yalnizDizi: true, ne: 'parçası başka işin koluna giden işin ayırması karşılıksız kalır' },
  { kart: 5246, kural: 'K1', yer: /^HM-BNZ-\d+, IST-\d+, statü OP \d+, serbest$/, islemler: [['emir-bol'], ['say-geri']], yalnizDizi: true, ne: 'bölünmüş işin geri sayılan parçası istasyonda dururken yeniden sayım eksi yazar' },
  { kart: 5384, kural: 'K3', yer: /^emir \d+, OP \d+$/, islemler: [['hurda-say']], yalnizDizi: true, ne: 'parçası istasyona gelmeden sayılan hurda oradaki hammaddeden düşer' },
  { kart: 5384, kural: 'K4', yer: /^emir \d+, OP \d+, HM-BNZ-\d+$/, islemler: [['hurda-say']], yalnizDizi: true, ne: 'parçası istasyona gelmeden sayılan hurda işin hammaddesini fazla harcar' },
  { kart: 5479, kural: 'K4', yer: /^emir \d+, OP \d+, HM-BNZ-\d+$/, islemler: [['hurda-erken']], yalnizDizi: true, ne: 'önceki operasyon sayılmadan yazılan hurda, üretim lotu akışı açıkken işin hammaddesinden düşer' },
];

// `islemler` dizinin sırasıyla gelir. Kayıtlı dizi yalnız kendi kartıyla bilinir: kapanmış hatanın dönüşü, deseni benzeyen açık kartın arkasında kalmaz.
export const bilinenAcik = (i: Pick<Ihlal, 'kural' | 'yer'> & Partial<Pick<Ihlal, 'beklenen'>>, islemler: readonly string[], diziKarti?: string | null, liste: readonly BilinenAcik[] = BILINEN_ACIKLAR): BilinenAcik | null =>
  liste.find((b) => (diziKarti === undefined ? b.yalnizDizi !== true : String(b.kart) === diziKarti) && b.kural === i.kural && b.yer.test(i.yer) && (b.beklenen === undefined || b.beklenen === i.beklenen)
    && b.islemler.every((l) => l.some((x) => islemler.includes(x))) && (b.sonIslem === undefined || b.sonIslem.includes(islemler.at(-1) ?? ''))) ?? null;
