import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { bolunenKararOrtami } from './bolunen-karar-ortak.test.ts';
import { DUZ, ONCULLU } from './gec-karar-ortak.test.ts';

// 5735 ile 5758 birlikte, lot akışı açık: ham maddesinin bir kısmı elle verilmiş işte reddedilen parçanın payı hem hatalı lotunda hem işin kendi
// satırında olabilir; bir kez kullanılmış sayılır. İş 9 parça, parçaya 5 kg. Veriler uydurmadır.
describe('lot akışında elle verilmiş işin reddi (gerçek PostgreSQL)', { timeout: 280_000 }, () => {
  const t = bolunenKararOrtami('stok_elle_red_lotlu', true);

  for (const op of [10, 20, 30] as const) for (const elle of [5, 20]) test(`öncüllü rota, OP ${String(op)}, elle ${String(elle)} kg: üç parça reddedilir, kalan altı sayılır, geri alınıp yeniden sayılır`, async () => {
    const x = await t.isAc(ONCULLU, 'ret'), once = op === 10 ? 'ham' : `OP${String(op - 10)}`, bu = `OP${String(op)} serbest`;
    await t.verildi(x, String(elle));
    for (const o of [10, 20]) if (o < op) await t.say(x.id, o, 9);
    await t.basla(x.id, op);
    await t.kararVer(await t.hatali(x.id, 3), 'red');
    await t.sayimYaz(x.id, 5);
    // İstasyonda 45 kg'dan elle verilen eksik durur; üçü kırmızıdır, altı parçanın kalanı elle verilendendir.
    const beklenen = { [`${once} red`]: 3, [bu]: 6 - elle / 5 };
    assert.deepEqual(await t.parcalar(x), beklenen);
    await t.sayimYaz(x.id, -2);
    await t.sayimYaz(x.id, 2);
    assert.deepEqual(await t.parcalar(x), beklenen);
    await assert.rejects(t.sayimYaz(x.id, 1), /yetmiyor; 5 eksik/u);
    assert.deepEqual(t.uyarilar.splice(0), []);
  });

  // Ayrılırken malzemenin bir kısmı istasyonda yoktur; gelince reddedilenin kalanı hatalı parçanın lotuna kırmızı geçer. O pay iki kez sayılsaydı
  // sayım elle verilene erken geçer, istasyondaki parça işte artardı.
  for (const r of [DUZ, ONCULLU]) for (const [stok, elle, gelen, sira, beklenen] of [
    ['40', '15', '5', 'retten sonra', { 'OP10 serbest': 5, 'ham red': 1 }], ['35', '10', '10', 'retten sonra', { 'OP10 serbest': 5, 'ham red': 2 }],
    ['35', '10', '10', 'retten önce', { 'OP10 serbest': 6, 'ham red': 1 }], ['30', '5', '15', 'retten önce', { 'OP10 serbest': 7, 'ham red': 1 }],
  ] as const) test(`${r.ad} rota, stok ${stok} kg, elle ${elle} kg, ${gelen} kg ${sira} gelir: istasyonda işin parçası artmaz`, async () => {
    const x = await t.miktarlaAc(r, stok), n = stok === '30' ? 5 : 4;
    await t.verildi(x, elle);
    t.kanalSec('terminal');
    await t.basla(x.id);
    await t.sayimYaz(x.id, n - 1);
    const h = await t.hatali(x.id, 2);
    if (sira === 'retten sonra') await t.kararVer(h, 'red');
    await t.lotluVer(x.id, x.ham, gelen);
    if (sira === 'retten önce') await t.kararVer(h, 'red');
    t.kanalSec('ret');
    await t.sayimYaz(x.id, 7 - n);
    assert.deepEqual(await t.parcalar(x), beklenen);
  });
});
