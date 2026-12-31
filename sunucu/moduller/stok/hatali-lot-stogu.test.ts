import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { hataliPayiYok } from './servis/hatali-pay.ts';
import { hataliLotOrtami } from './hatali-lot-ortak.test.ts';

// 5349 dilim 1: hatalı parça ayrılınca payı sağlam lottan -H'nin kendi partisine geçer, "karar bekliyor" durur; geri alınca olduğu gibi döner.
describe('stok: hatalı lot kendi stoğunu taşır (gerçek PostgreSQL)', () => {
  const {
    ayrintili, basla, bitir, defterTutar, dusen, hatali, hataliIste, kayitIptal, kur, lotStogu, o, say, stok, tasi, teslim, yolla,
  } = hataliLotOrtami('stok_hatali_lot');

  for (const statulu of [false, true]) {
    const ad = statulu ? 'hâl veren rota' : 'hâl vermeyen rota';
    test(`H1 ${ad}: 10 parçanın 1'i hatalı; -H'de 1 karar bekliyor, sağlam lotta 9, toplam aynı`, async () => {
      const x = await kur({ statulu });
      await basla(x.e, x.lot.id);
      const h = await hatali(x.e, 1, x.lot);
      assert.equal(h.uyari?.includes('stoksuz') ?? false, false);
      assert.equal(await lotStogu(x, h.hLot!), 'A/hm1/-/karar_bekliyor=1');
      assert.equal(await lotStogu(x, h.lot), 'A/hm1/-/serbest=9');
      await say(x.e, 9, h.lot.id);
      assert.equal(await lotStogu(x, h.hLot!), 'A/hm1/-/karar_bekliyor=1', 'sayım -H\'ye dokunmaz');
      assert.equal(await stok(x), `A/hm1/-/karar_bekliyor=1 A/hm1/${statulu ? '10' : '-'}/serbest=9`);
      await defterTutar(x);
    });

    test(`H3 ${ad}: hatalı OP20'de bulundu; pay parçanın durduğu yerden ve hâlden ayrılır`, async () => {
      const x = await kur({ statulu, adim: 3 });
      await basla(x.e, x.lot.id);
      await say(x.e, 10, x.lot.id);
      await bitir(x.e);
      await tasi(x, x.lot, 10, x.ist[0]!, x.ist[1]!, x.statu(10));
      await basla(x.e, x.lot.id);
      const h = await hatali(x.e, 1, x.lot);
      const hal = statulu ? '10' : '-';
      assert.equal(await lotStogu(x, h.hLot!), `B/hm1/${hal}/karar_bekliyor=1`);
      assert.equal(await lotStogu(x, h.lot), `B/hm1/${hal}/serbest=9`);
      await say(x.e, 9, h.lot.id);
      assert.equal(await stok(x), `B/hm1/${hal}/karar_bekliyor=1 B/hm1/${statulu ? '20' : '-'}/serbest=9`);
      await defterTutar(x);
    });

    test(`H7, E2 ${ad}: ayır ve geri al üç kez; satırlar ilk giriş zamanıyla ilk hâline döner, sonraki sayım aynı düşer`, async () => {
      const x = await kur({ statulu });
      await basla(x.e, x.lot.id);
      await say(x.e, 4, x.lot.id);
      const once = await ayrintili(x);
      let lot = x.lot;
      for (let n = 0; n < 3; n += 1) {
        const h = await hatali(x.e, n + 1, lot);
        assert.equal((await kayitIptal(x.e, h.kayit)).durum, 200);
        assert.equal(await lotStogu(x, h.hLot!), '');
        assert.deepEqual(await ayrintili(x), once, `${n + 1}. geri alma`);
        lot = h.lot;
      }
      await say(x.e, 6, lot.id);
      assert.equal(await stok(x), `A/hm1/${statulu ? '10' : '-'}/serbest=10`);
      await defterTutar(x);
    });
  }

  test('H3 iki girdili ve kesirli: lotun malzemesi ve aynı operasyonun öteki girdisi miktarıyla birlikte ayrılır (5713); son parça da hatalıysa lot kapanmaz', async () => {
    const x = await kur({ adet: 4, girdiler: ['0.25', '2'] });
    await basla(x.e, x.lot.id);
    await say(x.e, 3, x.lot.id);
    const h = await hatali(x.e, 1, x.lot);
    assert.equal(await lotStogu(x, h.hLot!), 'A/hm1/-/karar_bekliyor=0.25 A/hm2/-/karar_bekliyor=2');
    assert.ok(!(await stok(x)).includes('A/hm2/-/serbest'));
    await defterTutar(x);
  });

  test('H4 pay yetmiyor: kayıt durmaz, hiçbiri taşınmaz, -H stoksuz doğar, uyarı ve iz kalır', async () => {
    const x = await kur({ statulu: true });
    await basla(x.e, x.lot.id);
    await say(x.e, 9, x.lot.id);
    const h = await hatali(x.e, 1, x.lot);
    assert.equal(await lotStogu(x, h.hLot!), 'A/hm1/-/karar_bekliyor=1');
    // Verilen 10'un tamamı tüketildi; on birinci hatalı parçanın payı yoktur.
    const y = await kur({ statulu: true, adet: 11, verilen: 10 });
    await basla(y.e, y.lot.id);
    await say(y.e, 10, y.lot.id);
    const once = await stok(y);
    const g = await hatali(y.e, 1, y.lot);
    assert.ok(g.uyari?.includes(hataliPayiYok(g.hLot!.lotNo, y.lot.lotNo)), String(g.uyari));
    assert.equal(await lotStogu(y, g.hLot!), '');
    assert.equal(await stok(y), once);
    const iz = await o().vt.sorgu<{ g: { lot: string; malzemeId: number } }>("SELECT govde AS g FROM denetim_kaydi WHERE yol = '/stok/uretim-lotlari/hatali-payi' ORDER BY id DESC LIMIT 1");
    assert.deepEqual([iz[0]?.g.lot, iz[0]?.g.malzemeId], [g.hLot!.lotNo, y.hm]);
    assert.equal((await kayitIptal(y.e, g.kayit)).durum, 200, 'stoksuz -H de geri alınır');
    assert.equal(await stok(y), once);
    await defterTutar(y);
  });

  test('E4 pay yola çıkmış parçadan alınmaz: 10\'u yoldayken stoksuz, 9\'u yoldayken duran 1 ayrılır ve teslim alınabilir', async () => {
    for (const yolda of [10, 9]) {
      const x = await kur({ adim: 2 });
      await basla(x.e, x.lot.id);
      const t = await yolla(x, x.lot, yolda, x.ist[0]!, x.ist[1]!, null);
      const h = await hatali(x.e, 1, x.lot);
      assert.equal(await lotStogu(x, h.hLot!), yolda === 10 ? '' : 'A/hm1/-/karar_bekliyor=1', `${yolda} yolda`);
      await teslim('operator', t, String(yolda));
      assert.equal(await stok(x), yolda === 10 ? 'B/hm1/-/serbest=10' : 'A/hm1/-/karar_bekliyor=1 B/hm1/-/serbest=9');
      await defterTutar(x);
    }
  });

  test('E7 aynı lotta üç hatalı, ortadaki geri alınır: pay sağlamların bugünkü numarasına döner, ötekiler yerinde', async () => {
    const x = await kur();
    await basla(x.e, x.lot.id);
    const a = await hatali(x.e, 1, x.lot);
    const b = await hatali(x.e, 2, a.lot);
    const c = await hatali(x.e, 3, b.lot);
    assert.deepEqual(await Promise.all([a, b, c].map((h) => lotStogu(x, h.hLot!))), [1, 2, 3].map((n) => `A/hm1/-/karar_bekliyor=${n}`));
    assert.equal((await kayitIptal(x.e, c.kayit)).durum, 200);
    assert.deepEqual([await lotStogu(x, a.hLot!), await lotStogu(x, b.hLot!), await lotStogu(x, c.hLot!)], ['A/hm1/-/karar_bekliyor=1', 'A/hm1/-/karar_bekliyor=2', '']);
    assert.equal(await lotStogu(x, c.lot), 'A/hm1/-/serbest=7');
    await defterTutar(x);
  });

  test('H5 lotsuz sayılan iş bugünkü gibi: -H doğmaz, stok değişmez', async () => {
    const x = await kur();
    await basla(x.e, null);
    const once = await stok(x);
    const r = await hataliIste(x.e, 1, null);
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    if (r.govde.karantinaLotu === null) assert.equal(await stok(x), once);
    assert.deepEqual(await dusen(x), {}, 'hatalı kaydı stoktan düşmez');
    await defterTutar(x);
  });
});
