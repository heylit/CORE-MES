// 5630: ölçümle ayrılıp hatalı çıkan parça işten bir kez çıkar. Yoksa sonraki partinin beklemesi ve reddi ürüne az yansır, reddedilen serbest kalır.
// Adetler [serbest, bekleyen, red]. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { BAS, hataliUrunOrtami, SON } from './urun-hesabi-hatali-ortak.test.ts';

describe('5630 hatalı çıkan parçadan sonra ret (gerçek PostgreSQL)', { timeout: 380_000 }, () => {
  const t = hataliUrunOrtami('stok_hesap_hatali');
  const { ac, denge, elleVer, kos } = t;
  const GECTI = '2 adet sonraki adıma geçmişti; orada kırmızıya alındı.';

  for (const lotlu of [false, true]) for (const elle of [true, false]) {
    test(`sonraki partinin reddi ürüne tam yansır (ham madde ${elle ? 'elle verilen' : 'depodan'}, ${lotlu ? 'yeni' : 'eski'} lot akışı)`, async () => {
      for (const [olaylar, urun, ileti] of [
        [`${BAS} H3 10?2 20+2 30+2`, [0, 2, 4]], [`${BAS} H3 ${SON}`, [0, 0, 6], GECTI], [`${BAS} ${SON} H3`, [0, 0, 6]],
        [`${BAS.replace('20ret', '20onay')} H3 ${SON}`, [4, 0, 2], GECTI], [`${BAS} H3 30+2 20+2 10?2 10ret`, [0, 0, 6]],
        [`${BAS} H2 S1 ${SON}`, [1, 0, 6], GECTI], [`${BAS} H2 H1 ${SON}`, [0, 0, 6], GECTI], ['10+7 20+7 30+7 M30 H3 10+2 20?2 30+2 20ret', [0, 4, 2], GECTI],
        [`${BAS} H3 ${SON} 30-2`, [0, 0, 4]],
      ] as const) {
        const e = await ac(lotlu ? { lotlu: true } : {});
        if (elle) await elleVer(e, 35);
        const s = await kos(e, olaylar);
        assert.deepEqual(s.urun, urun, olaylar);
        if (ileti !== undefined) assert.ok(s.ileti.startsWith(ileti), `${olaylar}: ${s.ileti}`);
      }
      await denge();
    });
  }
  test('hatalı parçanın kararı ne olursa olsun sonuç aynı', async () => {
    for (const k of ['kabul', 'hurda', 'red']) {
      const e = await ac();
      await elleVer(e, 35);
      assert.deepEqual((await kos(e, `${BAS} H3 D${k} ${SON}`)).urun, [0, 0, 6], k);
    }
    await denge();
  });
});
