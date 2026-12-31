import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { bakilacakIsleriHesapla } from './bakilacak-isler.ts';
import { bolunenKirmiziOrtami } from './bolunen-kirmizi-ortak.test.ts';

// 5772: kırmızı parça üst işin lotunda dururken kol onu sayar; kolun sonraki operasyonu ve ürünü de kırmızı kalır, eksi doğmaz.
describe('bölünen işte üst işin kırmızı parçası', { timeout: 420_000 }, () => {
  const t = bolunenKirmiziOrtami('stok_bolunen_kirmizi');
  for (const [ad, once, teslim] of [
    ['bölünmeden önce kırmızı', true, false], ['bölünmeden önce kırmızı, teslim alınır', true, true],
    ['bölündükten sonra kırmızı', false, false], ['bölündükten sonra kırmızı, teslim alınır', false, true],
  ] as const) test(ad, async () => {
    const { ust, kol } = await t.bol(once);
    if (teslim) await (await t.gonder(kol, 3))();
    await t.say(kol, 20, 3);
    assert.equal(await t.parcalar(ust, kol), 'OP10 red 32, OP20 red 3');
    await t.say(kol, 30, 3);
    assert.equal(await t.parcalar(ust, kol), 'OP10 red 32, ürün red 3');
    await t.defter();
  });

  test('kol önce kendi lotundan sayar', async () => {
    const { ust, kol } = await t.bol(false);
    await t.say(kol, 20, 3);
    assert.equal(await t.parcalar(ust), 'OP10 red 5');
  });

  test('azaltılan sayım kırmızıyı yerine döndürür', async () => {
    const { ust, kol } = await t.bol(true);
    await t.say(kol, 20, 3);
    await t.say(kol, 30, 3);
    await t.yurut(kol, '30-2 20-1');
    assert.equal(await t.parcalar(ust, kol), 'OP10 red 33, OP20 red 1, ürün red 1');
    await t.defter();
  });

  test('üst iş kolun saydığını almaz', async () => {
    const { ust, kol } = await t.bol(true);
    await t.say(kol, 20, 3);
    await t.say(ust, 20, 2);
    await t.say(ust, 30, 2);
    assert.equal(await t.parcalar(ust, kol), 'OP10 red 30, OP20 red 3, ürün red 2');
    await t.say(kol, 30, 3);
    assert.equal(await t.parcalar(ust, kol), 'OP10 red 30, ürün red 5');
    await t.defter();
  });

  test('yoldaki kırmızıyı sayan kol "Bakılacak işler"e yazılır', async () => {
    const { kol } = await t.bol(true);
    await t.gonder(kol, 35);
    await t.say(kol, 20, 3);
    const l = (await t.o().vt.okumaTx((db) => bakilacakIsleriHesapla(db))).filter((s) => s.neden === 'atlanan-kirmizi').map((s) => [s.emirId, s.opNo, Number(s.miktar)]);
    assert.deepEqual(l, [[kol.id, 20, 3]]);
  });
});
