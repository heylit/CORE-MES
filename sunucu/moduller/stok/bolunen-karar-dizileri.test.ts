import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { emirBaslat, emirSayim } from '../uretim-emirleri/disari.ts';
import { bolunenKararOrtami } from './bolunen-karar-ortak.test.ts';
import { DUZ } from './gec-karar-ortak.test.ts';

describe('stok: bölünen işin partisinde kararın öteki dizileri, lot akışı açık (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const t = bolunenKararOrtami('stok_bolunen_karar_dizi', true);
  const { dagitilmis, kararVer, parcalar } = t;
  const anaLot = async (emir: number): Promise<number> =>
    (await t.o().sahip.tek<{ id: number }>('SELECT id FROM stok_refakat_partisi WHERE uretim_emri_id = $1 AND lot_no IS NOT NULL ORDER BY id LIMIT 1', [emir]))!.id;

  test('red: parça reddedilmiş durur, öteki parçalar serbest kalır', async () => {
    const { x, h } = await dagitilmis(1);
    await kararVer(h[0]!, 'red');
    assert.deepEqual(await parcalar(x), { 'OP10 serbest': 4, 'OP10 red': 1, 'OP20 serbest': 4 });
  });

  for (const ikinci of ['kabul', 'sartli_kabul', 'hurda', 'red'] as const) test(`iki hatalıdan biri şartlı kabul, kalanı ${ikinci}: her parça kendi kararını taşır`, async () => {
    const { x, h } = await dagitilmis(2);
    const c = await kararVer(h[0]!, 'sartli_kabul', { adet: 1, beklenenAdet: 2 });
    assert.deepEqual([c.kalan?.kayitId, c.kalan?.adet], [h[0]!.kayit, 1]);
    assert.deepEqual(await parcalar(x), { 'OP10 serbest': 4, 'OP10 karar_bekliyor': 1, 'OP20 serbest': 3, 'OP20 sartli': 1 });
    await kararVer(h[0]!, ikinci, { adet: 1, beklenenAdet: 1 });
    assert.deepEqual(await parcalar(x), {
      kabul: { 'OP10 serbest': 4, 'OP20 serbest': 4, 'OP20 sartli': 1 },
      sartli_kabul: { 'OP10 serbest': 4, 'OP20 serbest': 3, 'OP20 sartli': 2 },
      hurda: { 'OP10 serbest': 4, 'OP20 serbest': 3, 'OP20 sartli': 1 },
      red: { 'OP10 serbest': 4, 'OP10 red': 1, 'OP20 serbest': 3, 'OP20 sartli': 1 },
    }[ikinci]);
  });

  test('iki ayrı kayıt art arda hurda ve şartlı kabul; karar verilmiş kayda ikinci karar yazılmaz, stok oynamaz', async () => {
    const { x, h } = await dagitilmis(1, 1);
    await t.karar(h[0]!, 'hurda');
    await t.karar(h[1]!, 'sartli_kabul');
    const beklenen = { 'OP10 serbest': 4, 'OP20 serbest': 3, 'OP20 sartli': 1 };
    assert.deepEqual(await parcalar(x), beklenen);
    await assert.rejects(kararVer(h[1]!, 'kabul'));
    assert.deepEqual(await parcalar(x), beklenen);
  });

  test('terminalde iki ayrı kayıt düz kabul: partide ikinci lot açılmaz, sayım kart sormadan biter', async () => {
    const { x, parti, oteki, h } = await dagitilmis(1, 2);
    t.kanalSec('terminal');
    for (const a of h) await t.karar(a, 'kabul');
    await t.kalaniSay(parti, 5);
    await t.kalaniSay(oteki, 4);
    assert.deepEqual(await parcalar(x), { 'ürün serbest': 9 });
  });

  test('aynı kayda aynı anda iki karar ve öteki partide sayım: tek karar yazılır, sayım geçer', async () => {
    const { x, oteki, h } = await dagitilmis(1);
    t.kanalSec('terminal');
    await t.basla(oteki);
    const c = await Promise.allSettled([t.karar(h[0]!, 'sartli_kabul'), t.karar(h[0]!, 'sartli_kabul'), t.sayimYaz(oteki, 1)]);
    assert.deepEqual(c.map((r) => r.status).sort(), ['fulfilled', 'fulfilled', 'rejected']);
    assert.equal(c[2].status, 'fulfilled');
    assert.deepEqual(await parcalar(x), { 'OP10 serbest': 2, 'OP20 serbest': 6, 'OP20 sartli': 1 });
  });

  for (const kanal of ['ret', 'terminal'] as const) test(`${kanal === 'ret' ? 'terminal dışı' : 'terminal'}: yalnız karar üst işin lotuna uzanır; ana işin ve başka işin kartıyla iş başlamaz, sayım yazılmaz`, async () => {
    const { x, h } = await dagitilmis(1);
    const y = await t.isAc(DUZ, kanal);
    await t.karar(h[0]!, 'rework');
    const kol = h[0]!.kol, lotlar = [await anaLot(x.id), await anaLot(y.id)];
    await t.makineVer(kol);
    const once = await parcalar(x);
    for (const lot of lotlar) await assert.rejects(
      t.yolla((db) => emirBaslat(db, t.kim('operator'), kol, undefined, undefined, undefined, { refakatPartisiId: lot, gerekce: null })), /bu iş emrinin değil/);
    await t.yolla((db) => emirBaslat(db, t.kim('operator'), kol));
    for (const lot of lotlar) await assert.rejects(t.yolla((db) => emirSayim(db, t.kim('operator'), kol, { tur: 'saglam', adet: 1, refakatPartisiId: lot })), /başka bir emrin/);
    assert.deepEqual(await parcalar(x), once);
  });
});
