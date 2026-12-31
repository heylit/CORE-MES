import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { type Adim, elleRedOrtami, IKI } from './elle-red-kalan-ortak.test.ts';

describe('5735: elle malzeme verilen işte ret', { timeout: 280_000 }, () => {
  const { t, eksikler, hali, is, uygula } = elleRedOrtami('stok_elle_red_kalan');
  for (const kanal of ['ret', 'terminal'] as const) for (const elle of ['0', '5', '15', '25']) test(`${kanal === 'ret' ? 'terminal dışı' : 'terminal'}, ${elle} kg elle: ret sonrası kalan sayılır, elle verilen biter`, async () => {
    const x = await is(elle);
    t.kanalSec(kanal);
    await t.basla(x.id);
    await uygula(x, [...IKI, { karar: 'red', kacinci: 0 }, { say: 6 }]);
    assert.deepEqual([eksikler(), await hali(x)], [[], { islenen: 35 - Number(elle), karar_bekliyor: 5, red: 5 }]);
  });
  const DIZILER: [string, Adim[], Record<string, number>][] = [
    ['iki parçaya da ret', [...IKI, { karar: 'red', kacinci: 0 }, { karar: 'red', kacinci: 1 }, { say: 6 }], { islenen: 20, red: 10 }],
    ['ret sayımların arasında', [...IKI, { say: 2 }, { karar: 'red', kacinci: 0 }, { say: 1 }, { say: 3 }], { islenen: 20, karar_bekliyor: 5, red: 5 }],
    ['ret en sonda', [...IKI, { say: 6 }, { karar: 'red', kacinci: 0 }], { islenen: 20, karar_bekliyor: 5, red: 5 }],
    ['bir ret bir hurda', [...IKI, { karar: 'red', kacinci: 0 }, { karar: 'hurda', kacinci: 1 }, { say: 6 }], { islenen: 20, red: 5 }],
    ['elle verme retten sonra', [...IKI, { karar: 'red', kacinci: 0 }, { elle: '5' }, { say: 6 }], { islenen: 15, karar_bekliyor: 5, red: 5 }],
  ];
  for (const [ad, adimlar, beklenen] of DIZILER) test(ad, async () => {
    const x = await is('15');
    t.kanalSec('terminal');
    await t.basla(x.id);
    await uygula(x, adimlar);
    assert.deepEqual([eksikler(), await hali(x)], [[], beklenen]);
  });
  test('ret ve kabul: kabul edilenin malzemesi işe döner', async () => {
    const x = await is('15');
    t.kanalSec('terminal');
    await t.basla(x.id);
    await uygula(x, [...IKI, { karar: 'red', kacinci: 0 }, { karar: 'kabul', kacinci: 1 }, { say: 6 }]);
    const h = await hali(x);
    assert.deepEqual([eksikler(), h.eksi ?? 0, h.red, (h.islenen ?? 0) + (h.ham ?? 0)], [[], 0, 5, 25]);
  });

  test('sayımdan sonra gelen retin yerine yeni parça sayılırsa eksik tam bir parçalıktır', async () => {
    const x = await is('15');
    t.kanalSec('terminal');
    await t.basla(x.id);
    await uygula(x, [...IKI, { say: 6 }, { karar: 'red', kacinci: 0 }]);
    assert.deepEqual(eksikler(), []);
    await t.sayimYaz(x.id, 1);
    assert.deepEqual(eksikler(), [5]);
  });
  test('5 kg az verilmişse eksik gizlenmez', async () => {
    const x = await is('15', '40');
    t.kanalSec('terminal');
    await t.basla(x.id);
    await uygula(x, [...IKI, { karar: 'red', kacinci: 0 }, { say: 6 }]);
    assert.deepEqual(eksikler(), [5]);
  });
  test('sayım geri alınınca malzemenin 15 kilosu stoğa, 15 kilosu elle verilene döner; yeniden sayılınca aynı', async () => {
    const x = await is('15');
    t.kanalSec('terminal');
    await t.basla(x.id);
    await uygula(x, [...IKI, { karar: 'red', kacinci: 0 }]);
    const once = await hali(x);
    await t.sayimYaz(x.id, 6);
    const sonra = await hali(x);
    await t.sayimYaz(x.id, -6);
    assert.deepEqual([once, await hali(x)], [{ ham: 15, islenen: 5, karar_bekliyor: 5, red: 5 }, once]);
    await t.sayimYaz(x.id, 6);
    assert.deepEqual([await hali(x), eksikler()], [sonra, []]);
  });
  test('kırmızı parça stoktan çıkmış', async () => {
    const x = await is('15');
    t.kanalSec('terminal');
    await t.basla(x.id);
    await uygula(x, [...IKI, { karar: 'red', kacinci: 0 }]);
    const s = (await t.o().sahip.tek<{ konum: number; parti: number }>("SELECT konum_id AS konum, parti_id::int AS parti FROM stok_bakiye WHERE malzeme_id = $1 AND kalite_durumu = 'red' AND miktar > 0", [x.ham]))!;
    const c = await t.istek('yonetici', 'POST', '/stok/cikis', { malzemeId: x.ham, konumId: s.konum, partiId: s.parti, kaliteDurumu: 'red', miktar: '5', cikisNedeni: 'fire', aciklama: 'ORN' });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    await t.sayimYaz(x.id, 6);
    assert.deepEqual([eksikler(), await hali(x)], [[], { islenen: 20, karar_bekliyor: 5 }]);
  });
});
