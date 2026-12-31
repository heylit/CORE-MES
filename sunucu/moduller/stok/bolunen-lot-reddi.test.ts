// 5625, 5641: lotu reddedildikten sonra bölünen iş; her pay yalnız kendi parçasını kabul eder ve sayar. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { ACIK, ayiklamaOrtami } from './ayiklanan-lot-ortak.test.ts';

describe('bölünen lotun reddi (gerçek PostgreSQL)', { timeout: 580_000 }, () => {
  const { kos, olcul } = ayiklamaOrtami('stok_bolunen_lot_reddi');
  test('bölünmüş işte yeniden kabul öteki lotun reddettiği parçayı bırakmaz (iki ayar)', async () => {
    for (const lotlu of [true, false]) for (const d of [
      ['M3 mR3 R5 mK3 mY3', '3/0/5 3,yok'], ['M3 mR3 R5 K5 Y5', '5/0/3 5,yok'], ['M3 mR3 R5 mK3 K5 mY3 Y5', '8/0/0 3,5,yok,yok'], ['M3 mR3 R5 AR8 mK3 mY3 aK mY3 mY3 K5', '8/0/0 0,tutuyor,3,yok,5', ACIK],
      ['M3 R5 mR3 K5 R5 K5 Y5', '5/0/3 5,5,yok'],
      ['M3 mR3 R5 mK3 mR3 AR8 mK3 aK mY3', '3/0/5 3,0,3', ACIK],
    ] as const) await olcul(lotlu, d);
  });
  // 5625: lot reddedildikten sonra iş bölündü; kolun parçası da ana lotun reddindedir. Kolun kararı olsun olmasın ana lot yalnız kendi adedini kaldırır.
  for (const lotlu of [true, false]) test(`reddedildikten sonra bölünen lotun yeniden kabulü kolun parçasını bırakmaz (üretim lotu akışı ${lotlu ? 'açık' : 'kapalı'})`, async () => {
    for (const d of [
      ['R8 M3 K5 Y5', '5/0/3 5,yok'], ['R8 M3 mR3 K5 Y5', '5/0/3 5,yok'], ['R8 M3 K5 T5 Y5', '5/0/3 5,yok'], ['R8 M3 K5 R5 K5 Y5', '5/0/3 5,5,yok'], ['R8 M3 mH1 dR1 K5 Y5', '5/0/3 5,yok'],
      ['R8 H2 M3 K3 Y3 dK2', '5/0/3 3,yok'], ['R8 M3 AR8 K5 Y5 aK Y5 Y5', '5/0/3 0,tutuyor,5,yok', ACIK], ['R8 M3 K5 MI Y8', '8/0/0 5,3'], ['R8 M3 K5 MI Y5', '8/0/0 5,3'],
      // Hatalı parçanın kolu işi bölmüş sayılmaz: ana lotun kalan kırmızısı kendi reddidir.
      ['R8 K5 H2 dW2 Y6', lotlu ? '8/0/0 5,3' : '8/0/0 5,1'],
    ] as const) await olcul(lotlu, d);
  });
  // Ayrılan, başka işe "boşta" görünen parçayı da belirler: kırmızı, kimin payıysa onun ayrılanından düşer. Sayılanın ayrılanı sonraki operasyondadır.
  for (const lotlu of [true, false]) test(`5641: reddedilen lot bölününce ayrılan, kırmızı kimin payıysa ondan düşer${lotlu ? '' : ' (üretim lotu akışı kapalı)'}`, async () => {
    const olan: Record<string, string> = {}, beklenen: Record<string, string> = {
      'J8 R8 M3': '', 'J8 R8 M3 K5': 'ana 5', 'J8 R8 M3 mK3': 'kol 3', 'J8 R8 M3 K5 mK3': 'ana 5, kol 3', 'J8 R8 M3 K5 T2': 'ana 3, ana 2', 'J8 R8 M3 mK3 mT2': 'kol 1, kol 2',
      'J8 R8 M3 mK2 mT2 K5': 'ana 5, kol 2', 'J8 R8 M3 M2 K3': 'ana 3', 'J8 R8 M3 M2 K3 mK2': 'ana 3, kol 2',
      // Lotun yalnız 4'ü reddedilir: kollar (3 ve 2) bu 4'ü paylaşır, sonradan elle kırmızıya alınan 2 ana işindir.
      // Akış açıkken elle kırmızı her kolun lotundan birer alır, ayrılanın ikisi de ilk kolda kalır: toplam doğru, dağılımı bilinen sınırdır.
      'J8 R4 M3 M2 B2': lotlu ? 'kol 2' : 'ana 1, kol 1',
      // Bölünürken kolun lotuna geçen serbest parça kolun ayrılanındadır.
      ...(lotlu ? { 'J8 R4 M3': 'ana 1, kol 3', 'J8 R4 M3 M2': 'kol 3, kol 1', 'J8 R4 M3 mH1': 'ana 1, kol 2', 'J8 R5 M3 mR3': '', 'J8 R6 M3 K5': 'ana 5, kol 2', 'J8 R6 M3 mK3': 'kol 3' } : {}),
    };
    for (const d of Object.keys(beklenen)) olan[d] = (await kos(lotlu, d)).ayrilan;
    assert.deepEqual(olan, beklenen);
  });
  // 5686: işin elinde kalanın hepsi ayrılınca parça kola geçmez; hepsi birden ayırmak tek tek ayırmakla aynı parçayı kızartır.
  test('5686: hatalı parçaları birlikte ayırmak, tek tek ayırmakla aynı sonucu verir (üretim lotu akışı açık)', async () => {
    const sonuc = async (d: string) => { const r = await kos(true, d); return [r.serbest, r.sartli, r.red]; };
    for (const [bas, kim, pay, karar] of [
      ['J8 R8 M3 mK3', 'm', 3, 'K'], ['J8 R8 M3 mK2', 'm', 3, 'K'], ['J8 R8 M3 mK2', 'm', 3, 'R'], ['J8 R8 M3 mK2', 'm', 2, 'K'], ['J8 R8 M3 K3', '', 5, 'K'], ['J8 R8 M3 K5', '', 5, 'R'], ['J8 R8 M3 K3', '', 4, 'K'],
      ['J8 R8 M3 mK3 mH1 dK K2', 'm', 2, 'K'], ['J8 R8 M3', 'm', 3, 'K'],
    ] as const) {
      const kez = (x: string) => Array.from({ length: pay }, () => x).join(' ');
      const birlikte = `${bas} ${kim}H${String(pay)} d${karar}`;
      assert.deepEqual(await sonuc(birlikte), await sonuc(`${bas} ${kez(`${kim}H1`)} ${kez(`d${karar}`)}`), birlikte);
    }
  });
  test('5686: üst iş elinde kalanın hepsini hatalı ayırmışsa kolun kabulü eksik kalmaz (üretim lotu akışı açık)', async () => {
    for (const [d, beklenen] of [
      ['J8 R8 M5 H3 mK5', '5/0/3'], ['J8 R8 M5 H3 dK mK5', '8/0/0'], ['J8 R8 M5 H3 dR mK5', '5/0/3'], ['J8 R8 M5 H1 H1 H1 dK dK dK mK5', '8/0/0'], ['J8 R8 M5 K3 H3 dK mK5', '8/0/0'],
      ['J8 R8 M5 mK2 H3 dW mK1', '6/0/2'], ['J8 R8 M5 H3 dK mK2', '5/0/3'],
    ] as const) {
      const r = await kos(true, d);
      assert.equal([r.serbest, r.sartli, r.red].join('/'), beklenen, `${d}: ${r.lotlar}`);
    }
  });
  test('ana lot ve kolu aynı anda kabul edilince kilitlenmez, toplam aynıdır (iki ayar)', async () => {
    for (const lotlu of [true, false]) for (const d of ['J8 R8 M3 mK3|K5', 'J8 R8 M3 K5|mK3', 'J8 R8 M3 mR3 mK3|K5']) {
      const r = await kos(lotlu, d);
      assert.deepEqual([r.serbest, r.sartli, r.red, [...r.kabuller].sort()], [8, 0, 0, [3, 5]], `${d}: ${r.lotlar}`);
    }
  });
  test('bölünmüş işte ayrılan hatalı parça işin kendi satırından alınır', async () => {
    for (const d of [
      ['J8 R8 M3 mK3 mH1', '2/0/6 3'], ['J8 R8 M3 mK3 mH1 dK K5', '8/0/0 3,5'], ['J8 R8 M3 mK3 mH1 dR K5', '7/0/1 3,5'], ['J8 M3 R5 mH1 dK K5', '8/0/0 5'], ['J8 M3 mR3 mH1', '5/0/3'], ['J8 R8 M3 K5 mH1', '5/0/3 5'],
      ['J8 M5 mR5 H1', '2/0/6'],
    ] as const) await olcul(true, d);
  });
});
