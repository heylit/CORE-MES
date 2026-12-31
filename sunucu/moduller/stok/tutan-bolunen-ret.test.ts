// 5563: iki kat bölünen işte ve kısmi hatalı parça kararında tutma kaydı stokla aynı kalır; stokun aldığı parçayı başka işin reddi tutuyorsa kayıt da onu izler.
// Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { ayiklamaOrtami } from './ayiklanan-lot-ortak.test.ts';
import { dilimOzeti, tutanlarTamam } from './tutan-olcum-ortak.test.ts';

describe('5563 iki kat bölünen işin reddi', { timeout: 240_000 }, () => {
  const o = ayiklamaOrtami('tutan_bolunen_ret', { adimlar: 4 });
  // Diziler ayiklamaOrtami'nın adım diliyle: M böl, R reddet, K yeniden kabul et, H hatalı ayır, d karar; m kolun lotunda, @ kol seçer.
  const DIZILER = [
    'J8 R2 M6 mR6 mM3 @2 mR3 @1 mK3 @2 mK3 K2', 'J8 R1 M7 mR7 mM1 @2 mK1 R1 @2 mR1 @1 mR6 K1', 'J8 R8 M7 mR5 mM6 R1 @1 mK1 R1 @1 mR1 R1 @2 mR6 @2 mK6',
    // Kol bölündükten sonra üst iş bir daha reddedilmiş: üst işin kabulü kolun kaldıracağı eski reddin parçasını almaz.
    'J8 R1 M3 R5 K3 mK3',
    // Kabul edilmişin yanında reddedilmiş parça da ayrılmış: karar hangisi olursa olsun önce reddedilmiş olan ayrılır.
    'J8 R8 M3 mK2 mH2 dH1k dK', 'J8 R8 M3 mK2 mH2 dK1k dH', 'J8 R3 H6 dH2k dH',
  ];
  for (const acik of [true, false]) {
    test(`üretim lotu akışı ${acik ? 'açık' : 'kapalı'}`, async () => {
      for (const d of DIZILER) {
        const s = await o.kos(acik, d);
        assert.ok(s.serbest + s.sartli + s.red <= 8, d);
        await tutanlarTamam(o.t.o(), `${d}: ${JSON.stringify([s.serbest, s.sartli, s.red])}`);
      }
    });
  }
  test('kısmi karardan sonra bekleyen parçayı yalnız hatalı kaydı tutar: reddedilmiş olan önce kararlanmıştır', async () => {
    await o.kos(true, 'J8 R8 M3 mK2 mH2 dK1k');
    const { m } = (await o.t.o().sahip.tek<{ m: number }>('SELECT max(malzeme_id)::int AS m FROM stok_tutan_olayi o JOIN stok_hareketi h ON h.id = o.hareket_id'))!;
    assert.deepEqual(await dilimOzeti(o.t.o(), m), ['karar_bekliyor 1 [hatali:acik]', 'red 5 [lot_reddi:acik]']);
  });
});
