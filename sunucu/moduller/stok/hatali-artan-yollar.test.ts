import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { hataliLotOrtami, kaliteOrtami } from './hatali-lot-ortak.test.ts';
import { hataliArtanOrtami } from './hatali-artan-ortak.test.ts';

// 5427: kalite kararı bekleyen parça geri verilmez, sonraki istasyona, başka işe, depoya geçmez, elle çıkmaz. Veriler uydurmadır.
describe('5427 hatalı parça çıkış yollarında (gerçek PostgreSQL)', { timeout: 420_000 }, () => {
  const ortam = hataliLotOrtami('stok_hatali_artan_yol');
  const { defterTutar, stok, teslim } = ortam;
  const kalite = kaliteOrtami(ortam);
  const { YOLLAR, artanKur, depo, gonder } = hataliArtanOrtami(ortam, kalite);

  for (const statulu of [true, false]) {
    const yollar = YOLLAR.filter((y) => !(statulu && y.halsiz));
    const hal = statulu ? 'hâl veren adım' : 'hâl vermeyen adım';
    for (const biten of [false, true]) {
      test(`${hal}, ${biten ? 'biten' : 'açık'} iş, payı ana lotta: hiçbir yol hatalıyı çıkarmaz, ileti lotu ve sınırı söyler`, async () => {
        const k = await artanKur({ statulu, eski: true, biten });
        const once = await stok(k.x);
        for (const y of yollar) {
          const r = await y.iste(k, y.ad === 'lot bölme' ? '4' : '5');
          assert.equal(r.durum, 400, `${y.ad} ${JSON.stringify(r.govde)}`);
          assert.equal(r.govde.mesaj, `Burada 2 hatalı parça var (${k.hLot.lotNo}), kalite kararı bekliyor. En çok 3 ${y.eylem}; hatalı için "Kaliteye teslim et"e basın.`, y.ad);
        }
        assert.equal(await stok(k.x), once);
        await defterTutar(k.x);
      });
    }
    test(`${hal}, payı kendi lotunda: sağlamdan fazlası da hatalının lotu da çıkmaz`, async () => {
      const k = await artanKur({ statulu, eski: false });
      const once = await stok(k.x);
      for (const y of yollar) assert.notEqual((await y.iste(k, y.ad === 'lot bölme' ? '4' : '5')).durum, 200, y.ad);
      const ret = `${k.hLot.lotNo} hatalı parçanın lotu, kalite kararı bekliyor; "Kaliteye teslim et"e basın.`;
      for (const hedef of [{ konumId: await depo() }, { istasyonId: k.x.ist[2]!.id }]) {
        for (const ek of [{}, { uretimEmriId: k.x.e }]) {
          const r = await gonder('operator', k, '2', { hedef, ek, parti: k.hParti, kalite: 'karar_bekliyor' });
          assert.equal(r.durum, 400);
          // Hâl vermeyen adımda emirli gönderimi emrin kendi denetimi önce durdurur.
          if (statulu && !('uretimEmriId' in ek)) assert.equal(r.govde.mesaj, ret);
        }
      }
      assert.equal(await stok(k.x), once);
    });
    test(`${hal}: sağlam 3 her yoldan çıkar, sonra 1 bile çıkmaz; toplam stok aynı`, async () => {
      for (const y of yollar.filter((z) => z.ad !== 'lot bölme')) {
        for (const eski of [true, false]) {
          const k = await artanKur({ statulu, eski });
          const r = await y.iste(k, '3');
          assert.equal(r.durum, 200, `${y.ad} ${JSON.stringify(r.govde)}`);
          const bir = await y.iste(k, '1');
          assert.notEqual(bir.durum, 200, y.ad);
          if (eski && y.ad.endsWith('geri verme')) {
            assert.equal(bir.govde.mesaj, `Burada 2 hatalı parça var (${k.hLot.lotNo}), kalite kararı bekliyor. Gönderilemez; hatalı için "Kaliteye teslim et"e basın.`);
            await teslim('depo', r.govde.teslim!, '3');
            assert.equal(await stok(k.x), `B/hm1/${statulu ? 10 : '-'}/serbest=2 depo_zemini/hm1/${statulu ? 10 : '-'}/serbest=3`);
          }
          await defterTutar(k.x);
        }
      }
    });
  }
  test('hatalısı olmayan artan bugünkü gibi bütünüyle verilir', async () => {
    for (const statulu of [true, false]) {
      const k = await artanKur({ statulu, eski: false });
      const g = await gonder('operator', k, '3', { hedef: { konumId: await depo() } });
      assert.equal(g.durum, 200, JSON.stringify(g.govde));
    }
  });
});
