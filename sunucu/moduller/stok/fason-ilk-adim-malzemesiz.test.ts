import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { ilkAdimOrtami } from './fason-ilk-adim-ortak.test.ts';

// 5464 kural 8: ilk operasyonu fason olan ve malzemesi o operasyonda yazılı olmayan iş. Malzeme hiç yazılmamışsa dönen parça emrin ürünü olarak
// girer; sonraki bir operasyonda yazılıysa firmadan dönen, o ham maddenin kendisidir ve yazıldığı operasyonda bir kez düşer.
describe('ilk operasyonu fason, malzemesi orada yazılı olmayan iş', () => {
  const t = ilkAdimOrtami('stok_fason_ilk_malzemesiz');
  const urunNo = async (x: Awaited<ReturnType<typeof t.isKur>>): Promise<number> => (await t.o().sahip.tek<{ m: number }>('SELECT malzeme_no AS m FROM uretim_emri WHERE id = $1', [x.k.id]))!.m;

  for (const kontrol of ['rota', 'karantina', 'eski'] as const) test(`malzeme hiç yazılmamış, ${kontrol} kontrolü: soru gelmez, kısmi dönüş yazılır, ürün 9 kalır`, async () => {
    await t.karantinaAc();
    const x = await t.isKur({ fasonOp: 10, stok: '0', kontrol, adimlar: [{ op: 10 }, { op: 20 }, { op: 30 }] });
    const malzemeId = await urunNo(x);
    await t.gidis(x, 9);
    for (const n of [3, 6]) assert.deepEqual(await t.don(x, n, undefined, { malzemeId }), []);
    if (kontrol !== 'rota') {
      assert.deepEqual(await t.ozetle(x, malzemeId), [['EP-KRN', 'karar_bekliyor', 9]]);
      await t.fasonKarari(x, { serbest: 9 });
    }
    assert.deepEqual(await t.ozetle(x, malzemeId), [['KABUL', 'serbest', 9]]);
    await t.tamamla(x);
    for (const op of [20, 30]) await t.say(x.k.id, 9, 0, op);
    assert.equal(await t.urunAdedi(x), 9, 'son operasyon ürünü ikinci kez açmaz');
  });

  test('malzeme hiç yazılmamış, gönderilenden fazlası için parça açılmaz', async () => {
    const x = await t.isKur({ fasonOp: 10, stok: '0', adimlar: [{ op: 10 }, { op: 20 }] });
    const malzemeId = await urunNo(x);
    await t.gidis(x, 5);
    assert.equal((await t.donusDene(x, 7, undefined, { malzemeId })).durum, 409);
    assert.deepEqual(await t.ozetle(x, malzemeId), []);
    await t.don(x, 5, undefined, { malzemeId });
    assert.equal(await t.urunAdedi(x), 5);
    assert.equal((await t.donusDene(x, 1, undefined, { malzemeId })).durum, 400);
    assert.equal(await t.urunAdedi(x), 5);
  });

  test('tek operasyonlu, malzemesi yazılmamış iş', async () => {
    const x = await t.isKur({ fasonOp: 10, stok: '0', adimlar: [{ op: 10 }] });
    await t.gidis(x, 9);
    await t.don(x, 9, undefined, { malzemeId: await urunNo(x) });
    assert.equal(await t.tamamla(x), 200);
    assert.equal(await t.urunAdedi(x), 9);
  });

  for (const elle of [null, '20', '45'] as const) test(`malzeme sonraki operasyonda, elle verilen ${elle ?? 'yok'}: ham madde olarak döner, sonraki operasyonda düşer`, async () => {
    const x = await t.isKur({ fasonOp: 10, stok: elle ?? '0', adimlar: [{ op: 10 }, { op: 20, ham: '5' }, { op: 30 }] });
    if (elle !== null) await t.verildi(x.k, elle);
    await t.koy(x.k.ham, await t.konumAc(`EP-RAF-${elle ?? '0'}`, 'raf_gozu'), String(100 - Number(elle ?? 0)));
    await t.gidis(x, 9);
    assert.deepEqual(await t.don(x, 9, elle === '45' ? undefined : 'dussun'), []);
    assert.deepEqual((await t.stokOzeti(x)).filter((s) => s[0] === 'KABUL'), [['KABUL', null, 'serbest', 45]], 'ham madde hâlinde döner');
    assert.equal(await t.toplam(x.k.ham), 100, 'dönüş malzemeyi tüketmez');
    assert.equal(await t.tamamla(x), 200);
    await t.bitirKalani(x, 9);
    assert.equal(await t.toplam(x.k.ham), 55);
    assert.equal(await t.urunAdedi(x), 9);
  });
});
