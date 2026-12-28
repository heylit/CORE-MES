import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { ilkAdimOrtami } from './fason-ilk-adim-ortak.test.ts';

// 5464 ve 5470: malzeme, önünde malzemesiz operasyon olan fason operasyonda. Gönderim stoktan taşımaz; dönüş ilk operasyondaki gibi sorar.
// Eski gönderim elle verileni öndeki operasyonun hâliyle firmaya geçirmişti; o da ham malzeme sayılır.
describe('malzemesi ikinci sıradaki fason operasyonda olan iş', () => {
  const t = ilkAdimOrtami('stok_fason_onde');
  for (const eski of [false, true]) for (const elle of ['45', '20'] as const) test(`elle verilen ${elle} kg, ${eski ? 'eski' : 'yeni'} gönderim`, async () => {
    const x = await t.isKur({ fasonOp: 20, stok: '100', adimlar: [{ op: 10 }, { op: 20, ham: '5' }, { op: 30 }] });
    await t.verildi(x.k, elle);
    await t.say(x.k.id, 9, 0, 10);
    if (eski) await t.ondeEskiGidis(x, 9); else assert.equal(await t.gidis(x, 9), 0);
    assert.equal(await t.toplam(x.k.ham), eski ? 100 : 100 - Number(elle), 'gönderim ham malzemeyi düşmez');
    assert.deepEqual(await t.don(x, 4), [], 'elle verilen yettiği sürece sorulmaz');
    assert.deepEqual(await t.don(x, 5, elle === '45' ? undefined : 'dussun'), []);
    assert.deepEqual(await t.stokOzeti(x), [[`EP-IST-${await istasyonNo(x.k.konum)}`, null, 'serbest', 55], ['KABUL', 20, 'serbest', 45]]);
    assert.equal(await t.tamamla(x), 200);
    await t.bitirKalani(x, 9, [30]);
    assert.equal(await t.toplam(x.k.ham), 55);
    assert.equal(await t.urunAdedi(x), 9);
    assert.equal(await t.dusulmemis(x), 0);
  });
  test('elle verilen yoksa gönderim kabul edilir, malzeme dönüşte bir kez düşer', async () => {
    const x = await t.isKur({ fasonOp: 20, stok: '100', adimlar: [{ op: 10 }, { op: 20, ham: '5' }, { op: 30 }] });
    await t.say(x.k.id, 9, 0, 10);
    assert.equal(await t.gidis(x, 9), 0);
    assert.equal(await t.toplam(x.k.ham), 100);
    await t.don(x, 9, 'dussun');
    assert.equal(await t.tamamla(x), 200);
    await t.bitirKalani(x, 9, [30]);
    await t.denkMi(x.k, 55);
    assert.equal(await t.urunAdedi(x), 9);
  });
  const istasyonNo = async (konumId: number): Promise<string> => (await t.o().sahip.tek<{ kod: string }>('SELECT kod FROM stok_konum WHERE id = $1', [konumId]))!.kod.replace('EP-IST-', '');
});
