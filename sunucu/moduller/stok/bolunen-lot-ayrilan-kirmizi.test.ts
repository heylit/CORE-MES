// 5759: bölünmüş işte bir payın reddedilip ayrılan parçası, öteki payın yeniden kabulünü eksiltmez. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { ayiklamaOrtami } from './ayiklanan-lot-ortak.test.ts';
import { kirmizidanAyrilanlar } from './sorgular/lot-reddi/sorgular.ts';

describe('bölünen lotta ayrılan kırmızı parça (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const { kos, t } = ayiklamaOrtami('stok_bolunen_lot_ayrilan_kirmizi');
  // 5759: üst işin reddettiği parça ayrılıp gidince üst iş onu lotunda tutmuyordur; kolun yeniden kabulünden düşülmez.
  test('5759: üst işin ayrılıp hurda olan parçası kolun yeniden kabulünü eksiltmez', async () => {
    for (const [d, beklenen, kabul] of [
      ['J8 R2 M2 mR2 H1 dH mK2', '6/0/1', 2], ['J8 R2 M2 mR1 H1 dH mK1', '6/0/1', 1], ['J8 R4 M3 mR3 H2 dH mK3', '4/0/2', 3], ['J8 R2 M2 mR2 H2 dH1k dH mK2', '6/0/0', 2],
      ['J8 R2 M2 mR2 H1 dR mK2', '6/0/2', 2], ['J8 R2 M2 mR2 H1 dK mK2', '7/0/1', 2], ['J8 R2 M2 mR2 H2 dK1k dH mK2', '7/0/0', 2], ['J8 R4 M2 mR2 H3 dK1k dR mK2', '5/0/3', 2],
      // Karar beklerken de, karardan sonra da aynıdır; üst işin elinde kalan kırmızı kabulüne kadar durur.
      ['J8 R2 M2 mR2 H1 mK2', '6/0/2', 2], ['J8 R2 M2 mR2 H1 mK2 dH', '6/0/1', 2], ['J8 R2 M2 mR2 H1 dH mK2 K1', '7/0/0', 1], ['J8 R2 M2 mR2 H1 dH K1', '5/0/2', 1],
    ] as const) {
      const r = await kos(true, d);
      assert.deepEqual([[r.serbest, r.sartli, r.red].join('/'), r.kabuller.at(-1)], [beklenen, kabul], `${d}: ${r.lotlar}`);
    }
  });
  test('5759: kolun ayrılıp hurda olan parçası üst işin yeniden kabulünü eksiltmez', async () => {
    for (const [d, beklenen] of [
      ['J8 R2 M2 mR2 mH1 dH K2', '6/0/1'], ['J8 R2 M2 mR2 mH1 dH K2 mK1', '7/0/0'], ['J8 R2 M2 mR2 mH1 dH mK1 K2', '7/0/0'], ['J8 R2 M2 mR2 mH2 dH K2', '6/0/0'], ['J8 R4 M3 mR3 mH2 dH K4 mK1', '6/0/0'],
    ] as const) {
      const r = await kos(true, d);
      assert.equal([r.serbest, r.sartli, r.red].join('/'), beklenen, `${d}: ${r.lotlar}`);
    }
  });
  test('5759: lotun kırmızısından ayrılıp giden sayılır, lota geri dönen sayılmaz', async () => {
    for (const [d, giden] of [['J8 R8 H2', 2], ['J8 R8 H2 dR', 2], ['J8 R8 H2 dH', 2], ['J8 R8 H2 dK', 0], ['J8 R8 H2 dI', 0], ['J8 R8 H2 dK1k dH', 1], ['J8 R8 H2 dK1k dR', 1]] as const) {
      await kos(true, d);
      const vt = t.o().vt, h = (await vt.tek<{ emir: number; malzeme: number; konum: number }>(
        `SELECT r.uretim_emri_id AS emir, h.malzeme_id AS malzeme, h.kaynak_konum_id AS konum FROM stok_hareketi h JOIN stok_parti p ON p.id = h.hedef_parti_id JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id
          WHERE h.kaynak_kalite_durumu = 'red' ORDER BY h.id DESC LIMIT 1`))!;
      const adet = (await kirmizidanAyrilanlar(vt, h.konum, [h.malzeme], h.emir)).reduce((n, x) => n + Number(x.miktar), 0);
      assert.equal(adet, giden, d);
    }
  });
});
