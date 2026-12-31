// 5563: reddedilen, bölünen ve yeniden kabul edilen lotta tutma kaydı stokla aynı kalır; her ret kendi kaydıdır, hangi parçanın kırmızıya alınacağını stok söyler.
// Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { ayiklamaOrtami } from './ayiklanan-lot-ortak.test.ts';
import { tutanlarTamam } from './tutan-olcum-ortak.test.ts';

describe('5563 bölünen lotun reddi', { timeout: 240_000 }, () => {
  const o = ayiklamaOrtami('tutan_lot_reddi', { adimlar: 4 });
  // Diziler ayiklamaOrtami'nın adım diliyle: M böl, R reddet, K yeniden kabul et, H hatalı ayır; m kolun lotunda.
  const DIZILER = ['J8 R8 K8', 'J8 R8 M3 K5 mK3', 'J8 M3 R5 mR3 mK3 K5', 'J8 R8 M4 mK4 M2 mK2 K2', 'J8 R8 M3 mK3 mH1 dR', 'J8 R3 M4 mR4 K4', 'J8 R8 K5 M4 mR4',
    // Kol kabul edilirken üst işin daha eski reddi yerinde kalır, üst iş sonra kendi parçasını kabul eder.
    'J8 R2 M4 mR4 mK2 K2', 'J8 R1 M7 mR7 mK1 K1', 'J8 R1 K1 M4 mR4 mR4', 'J8 M4 R1 mR4 mM3 mK3 R4'];
  for (const acik of [true, false]) {
    test(`üretim lotu akışı ${acik ? 'açık' : 'kapalı'}`, async () => {
      for (const d of DIZILER) {
        const s = await o.kos(acik, d);
        assert.equal(s.serbest + s.sartli + s.red, 8, d);
        await tutanlarTamam(o.t.o(), `${d}: ${JSON.stringify([s.serbest, s.sartli, s.red])}`);
      }
    });
  }
});
