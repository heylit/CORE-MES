import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { IsMalzemeleriCevabi } from '#paylasilan/sozlesme/stok.ts';
import { bolunenKararOrtami } from './bolunen-karar-ortak.test.ts';
import { DUZ } from './gec-karar-ortak.test.ts';

// 5717: reddedilen parçanın kırmızısını sonraki sayım yemez, sağlam parça kırmızı olmaz. Parça başına 5 birim, iş 9 parça.
describe('stok: redden sonra malzemesi yetmeden sayılan sağlam parça (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const t = bolunenKararOrtami('ayrilan_red_sayim', false);
  for (const [ilk, ayrilan, saglam, gelen, ek] of [['10', 1, 2, '35', 5], ['20', 2, 3, '25', 3]] as const) test(`${ilk} gelir, 1 sağlam, ${ayrilan} red, ${saglam} sağlam sayılır, ${gelen} gelir`, async () => {
    t.kanalSec('ret');
    const x = await t.miktarlaAc(DUZ, ilk);
    t.kanalSec('terminal');
    await t.basla(x.id);
    await t.kararVer(await t.hatali(x.id, ayrilan), 'red');
    await t.sayimYaz(x.id, saglam);
    const ara = await t.parcalar(x);
    assert.deepEqual([ara['OP10 serbest'], ara['OP10 red'], ara['ham red']], [1 + saglam, undefined, ayrilan], JSON.stringify(ara));
    await t.lotluVer(x.id, x.ham, gelen);
    await t.sayimYaz(x.id, ek);
    const adet = 1 + saglam + ek;
    assert.deepEqual(await t.parcalar(x), { 'OP10 serbest': adet, 'ham red': ayrilan });
  });
  test('terminal dışı kanalda da: istasyondaki kırmızı yetiyor sayılmaz', async () => {
    t.kanalSec('ret');
    const x = await t.miktarlaAc(DUZ, '20');
    await t.basla(x.id);
    await t.kararVer(await t.hatali(x.id, 2), 'red');
    await assert.rejects(t.sayimYaz(x.id, 3), /yetmiyor; 10 eksik/);
    assert.deepEqual(await t.parcalar(x), { 'OP10 serbest': 1, 'ham red': 2, 'ham serbest': 1 });
  });
  // Hurda ve öteki iş de kırmızıyı almaz.
  for (const kanal of ['ret', 'terminal'] as const) test(`${kanal === 'ret' ? 'terminal dışı' : 'terminal'}: redden sonra yazılan hurda reddedileni düşmez`, async () => {
    t.kanalSec('ret');
    const x = await t.miktarlaAc(DUZ, '15');
    t.kanalSec(kanal);
    await t.basla(x.id);
    await t.sayimYaz(x.id, 1);
    await t.kararVer(await t.hatali(x.id, 1), 'red');
    await t.sayimYaz(x.id, 1, 'hurda');
    // Terminal dışında ham maddesi kalmamış hurda, reddedilen parça hiç yokken de işlenmişten düşer.
    if (kanal === 'ret') assert.deepEqual(await t.parcalar(x), { 'OP10 serbest': 1, 'ham red': 1 });
    else {
      assert.deepEqual(await t.parcalar(x), { 'OP10 serbest': 2, 'ham red': 1, 'ham serbest': -1 });
      await t.bitir(x.id);
      await t.lotluVer(x.id, x.ham, '40');
      assert.deepEqual(await t.parcalar(x), { 'OP10 serbest': 2, 'ham red': 1, 'ham serbest': 7 });
    }
  });
  for (const kanal of ['ret', 'terminal'] as const) test(`${kanal === 'ret' ? 'terminal dışı' : 'terminal'}: redden sonra hurda denen parça reddedileni düşmez; malzeme gelince kırmızı da işin ayrılanı da tamdır`, async () => {
    t.kanalSec('ret');
    const x = await t.miktarlaAc(DUZ, '15');
    t.kanalSec(kanal);
    await t.basla(x.id);
    await t.sayimYaz(x.id, 1);
    await t.kararVer(await t.hatali(x.id, 1), 'red');
    await t.kararVer(await t.hatali(x.id, 1), 'hurda');
    assert.equal((await t.parcalar(x))['ham red'], 1);
    await t.bitir(x.id);
    await t.lotluVer(x.id, x.ham, '40');
    assert.deepEqual(await t.parcalar(x), { 'OP10 serbest': 2, 'ham red': 1, 'ham serbest': 7 });
    assert.deepEqual(await t.o().sahip.sorgu('SELECT statu_id IS NULL AS ham, uretim_emri_id = $2 AS kendi, miktar::float8 AS m FROM stok_rezerve WHERE malzeme_id = $1 AND miktar <> 0', [x.ham, x.id]), [{ ham: false, kendi: true, m: 10 }]);
  });
});

// Üretim lotu numarası taşıyan malzemede hatalı parça kendi lotuna ayrılır ya da hangi lottan olduğu bilinmez.
describe('stok: üretim lotu numaralı işte ayrılmış parça (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const t = bolunenKararOrtami('ayrilan_red_numarali', true);
  test('kendi lotuna ayrılmış parça karar beklerken işin gördüğü malzemeden bir daha düşülmez', async () => {
    const x = await t.isAc(DUZ, 'ret');
    await t.basla(x.id);
    await t.sayimYaz(x.id, 2);
    await t.hatali(x.id, 2);
    const c = await t.istek<IsMalzemeleriCevabi>('yonetici', 'GET', `/stok/teslim-kutusu/is-malzemeleri?istasyonId=${String(t.istasyon())}`);
    assert.deepEqual(c.govde.isler.filter((i) => i.uretimEmriId === x.id && i.opNo === 10).map((i) => i.malzemeler.map((m) => [m.gereken, m.istasyonda, m.eksik])), [[['20', '20', false]]]);
  });
  test('istasyonda iki lot varken lotu yazılmadan ayrılan reddedilir: hiçbir lotun parçası kırmızı olmaz, karar verene söylenir', async () => {
    t.kanalSec('ret');
    const x = await t.miktarlaAc(DUZ, '10');
    await t.basla(x.id);
    await t.lotluVer(x.id, x.ham, '20');
    const { uyari } = await t.kararVer(await t.hatali(x.id, 2), 'red');
    assert.match(uyari ?? '', /^Reddedilen parçanın 10 kg kadarı \(.+\) hangi lottan ayrıldığı yazılmadığı için kırmızıya alınmadı; lotta serbest duruyor\.$/);
    assert.deepEqual(await t.parcalar(x), { 'OP10 serbest': 1, 'ham serbest': 5 });
  });
});
