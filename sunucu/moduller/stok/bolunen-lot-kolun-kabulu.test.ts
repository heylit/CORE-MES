// 5625: lotu reddedildikten sonra bölünen işte kolun parçasını kolun kendi kararı kaldırır. Veriler uydurmadır (ORN-).
import { describe, test } from 'node:test';
import { ayiklamaOrtami, BASKA, type Dizi } from './ayiklanan-lot-ortak.test.ts';

describe('bölünen lotta kolun kabulü (gerçek PostgreSQL)', { timeout: 580_000 }, () => {
  const { olcul } = ayiklamaOrtami('stok_bolunen_lot_kolun_kabulu');
  // Ret ana lotta, kolda ya da ikisinde olabilir. Adet işindir, sıra fark etmez.
  const KOLUN: Record<string, readonly Dizi[]> = {
    'kolun ilk kabulü yalnız kolun payını kaldırır': [
      ['J8 R8 M3 mK3', '3/0/5 3'], ['J8 R8 M3 mK3 K5', '8/0/0 3,5'], ['J8 R8 M3 K5 mK3', '8/0/0 5,3'], ['J8 R8 M3 K5 Y5 mK3', '8/0/0 5,yok,3'], ['J8 R8 M3 mK3 mY3 Y5', '8/0/0 3,yok,5'],
      ['J8 R5 M3 mK3 K5', '8/0/0 0,5'], ['J8 R8 K8 M3 R5 mK3 K5', '8/0/0 8,0,5'], ['J8 R8 M3 K5 R5 mK3 K5', '8/0/0 5,3,5'],
      // Bölmeden sonraki ret kolun parçası değildir; ana lottaki başka kırmızı kolda uyarı olmaz.
      // Önceki operasyondan bölünen kolun ve rework kolunun parçası bu ret değildir.
      ['J20 R8 O12 mK12 K8', '8/0/0 0,8'], ['J8 R8 H2 dW2 mW mK2 K6', '8/0/0 0,6'],
      // Kaldırılamayanın nedeni yazılır; stoktan çıkmış hurda aranmaz.
      ['J8 B2 R6 M3 mK3 K5', '6/0/2 1,5', BASKA], ['J8 B2 R6 M3 K5 mK3', '6/0/2 5,1', BASKA], ['J8 R8 M3 C2 mK3 K5', '6/0/0 1,5'], ['J8 R8 M3 C2 K5 mK3', '6/0/0 5,1'],
      ['J8 M3 B2 R5 K5 mK3', { acik: '6/0/2 3,0', kapali: '6/0/2 5,0', acikUyari: BASKA }], ['J8 M3 R5 mK3 K5', '8/0/0 0,5'],
    ],
    'kol da reddedildiyse ana lotun reddiyle iki kez sayılmaz': [
      ['J8 R8 M3 mR3 K5 Y5 mK3', '8/0/0 5,yok,3'], ['J8 R8 M3 mR3 mK3 K5', '8/0/0 3,5'], ['J8 R8 M3 mK3 mR3 mK3 K5', '8/0/0 3,3,5'],
    ],
    'bir lotun reddi öteki lotun kabul edilmiş parçasını kızartmaz': [
      ['J8 R8 M3 K5 mR3', '5/0/3 5'], ['J8 R8 M3 K5 mR3 mK3', '8/0/0 5,3'], ['J8 R8 M3 mK3 R5', '3/0/5 3'], ['J8 R8 M3 mK3 R5 K5', '8/0/0 3,5'], ['J8 R5 M3 mR3 mK3 K5', '8/0/0 3,5'],
      ['J8 R8 M3 K5 mR3 R5 K5 mK3', '8/0/0 5,5,3'], ['J8 M3 mR3 R5 mK3 K5', '8/0/0 3,5'],
      ['J8 M5 mR5 H1 dK mK5', '8/0/0 5'], ['J8 R8 M3 mK3 mT3 K5', '8/0/0 3,5'], ['J8 R8 M3 K5 mK3 T5 mT3', '8/0/0 5,3'],
    ],
    'birden çok kol, kolun kolu ve partiler yalnız kendi adedini kaldırır': [
      ['J8 R8 M3 M2 mK2 K3', '5/0/3 2,3'], ['J8 R8 D5 mK5 mY5', '5/0/3 5,yok'], ['J8 R8 D5 mM2 mK2 mY2', '2/0/6 2,yok'], ['J8 R8 D5 mK5 mM2 mK2', '5/0/3 5,0'], ['J8 D5 mR5 mM2 mK2', '5/0/3 2'],
    ],
    'kol iptal edilince ya da ana işe katılınca payı ana lota döner': [
      ['J8 R8 M3 K5 MI Y8', '8/0/0 5,3'], ['J8 R8 M3 K5 MB Y8', '8/0/0 5,3'], ['J8 R8 M3 mR3 K5 MB Y8', '8/0/0 5,3'], ['J8 R8 M3 mK3 MB K8', '8/0/0 3,5'],
    ],
    'kolda ya da ana lotta ayrılan hatalı parça yalnız kendi kararıyla kalkar': [
      ['J8 R8 M3 mH1 dR1 K5 Y5 mK2', '7/0/1 5,yok,2'], ['J8 R8 M3 mH1 dK1 mK2 K5', '8/0/0 2,5'], ['J8 R8 H2 M3 K3 Y3 dK2 mK3', '8/0/0 3,yok,3'],
      ['J8 R6 M3 H2 dK2 mK3 K3', '8/0/0 1,3'], ['J8 R5 H2 M3 mK3 dR2 K3', { acik: '6/0/2 2,3', kapali: '6/0/2 0,3' }], ['J8 R8 M3 K5 H2 dK2', '5/0/3 5'], ['J8 R8 M3 K5 H2 dK2 mK3', '8/0/0 5,3'],
      // Ayrılan parça işin kendi kırmızısındandır, öteki lotun kabul edilmişinden değil; miktarı çok olan satır seçilmez.
      ['J8 R8 M3 K5 mH1 dK mK2', '8/0/0 5,2'], ['J8 R8 M3 K5 mH1 dR mK2', '7/0/1 5,2'], ['J8 R8 M3 mK3 H1 dK K4', '8/0/0 3,4'],
      // Önce ayrılan parça sonrakinin payından bir kez düşülür: kolun yeni reddi eksik kalmaz.
      ['J8 R8 M3 mK3 H2 H2 mR3', '0/0/8 3'], ['J8 R8 H2 M3 H2 mK3 mR3', '0/0/8 3'], ['J8 R8 H2 M3 H2 mK3 mR3 K1 Y1 dK2 dK2', '5/0/3 3,1,yok'],
    ],
  };
  for (const [ad, diziler] of Object.entries(KOLUN)) for (const lotlu of [true, false]) test(`${ad} (üretim lotu akışı ${lotlu ? 'açık' : 'kapalı'})`, async () => {
    for (const d of diziler) await olcul(lotlu, d);
  });
});
