import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { emirBaslat, emirSayim } from '../uretim-emirleri/disari.ts';
import { bolunenKararOrtami, KARARLAR } from './bolunen-karar-ortak.test.ts';
import { DALLI, DUZ } from './gec-karar-ortak.test.ts';

describe('stok: bölünen işin partisinde kararın öteki dizileri, lot akışı açık (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const t = bolunenKararOrtami('stok_bolunen_karar_dizi', true);
  const { bol, kararVer, parcalar } = t;
  // İlk operasyon ana işte sayılır, iş dağıtılır, partinin ikinci operasyonunda hatalılar ayrılır.
  const dagitilmis = async (...hatalilar: number[]) => {
    const x = await t.isAc(DUZ, 'ret');
    await t.say(x.id, 10, 9);
    const p = await bol(x, 'dağıt', 2);
    return { x, ...p, h: await t.hataliylaBitir(p.parti, 5 - hatalilar.reduce((n, m) => n + m, 0), ...hatalilar) };
  };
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

  for (const k of KARARLAR) test(`partilerin ikisi de ilerledikten sonra ${k}: karar kabul edilir, ürün parçadan çok olmaz`, async () => {
    const { x, parti, oteki, h } = await dagitilmis(1);
    t.kanalSec('terminal');
    await t.kalaniSay(parti, 4);
    await t.kalaniSay(oteki, 4);
    await t.karar(h[0]!, k);
    if (k !== 'hurda') await t.kalaniSay(h[0]!.kol, 1);
    const { 'ürün serbest': serbest = 0, 'ürün sartli': sartli = 0, ...artik } = await parcalar(x);
    assert.deepEqual([serbest, sartli, artik], [k === 'kabul' || k === 'rework' ? 9 : 8, k === 'sartli_kabul' ? 1 : 0, {}]);
  });

  for (const k of KARARLAR) test(`dallı rota, birleşme operasyonundan önce dağıtılmış iş: ${k}`, async () => {
    const x = await t.isAc(DALLI, 'ret');
    for (const op of [10, 20, 25]) await t.say(x.id, op, 9);
    t.kanalSec('terminal');
    const [parti, oteki] = await t.dagit(x.id, [5, 4]);
    const [h] = await t.hataliylaBitir(parti!, 4, 1);
    await t.karar(h!, k);
    if (k === 'rework') await t.kalaniSay(h!.kol, 1);
    await t.kalaniSay(parti!, 5);
    await t.kalaniSay(oteki!, 4);
    const { 'ürün serbest': serbest = 0, 'ürün sartli': sartli = 0 } = await parcalar(x);
    assert.deepEqual([serbest, sartli], [k === 'kabul' || k === 'rework' ? 9 : 8, k === 'sartli_kabul' ? 1 : 0]);
  });

  for (const yer of ['yolda', 'karantinada'] as const) for (const k of ['kabul', 'sartli_kabul', 'hurda', 'red'] as const) test(`parça kaliteye teslim edilmiş, ${yer}: ${k} alır, istasyondakiyle aynı sonuç`, async () => {
    const vt = t.o().sahip;
    await vt.sorgu("INSERT INTO istasyon (kod, ad, is_merkezi_id, tip) SELECT 'EPI-KLT', 'Deneme kalite', min(id), 'kalite' FROM is_merkezi HAVING NOT EXISTS (SELECT 1 FROM istasyon WHERE kod = 'EPI-KLT')");
    await vt.sorgu("INSERT INTO stok_konum (depo_id, kod, tur) SELECT min(id), 'EP-KRN', 'karantina' FROM stok_depo HAVING NOT EXISTS (SELECT 1 FROM stok_konum WHERE kod = 'EP-KRN')");
    const { x, h } = await dagitilmis(1);
    const g = await t.istek<{ teslimler: { id: number; surum: number; miktar: string }[] }>('operator', 'POST', `/stok/hatali-parcalar/${h[0]!.kayit}/kaliteye-teslim`, {});
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    const [teslim] = g.govde.teslimler;
    if (yer === 'karantinada') {
      const a = await t.istek('yonetici', 'POST', `/stok/teslimler/${teslim!.id}/teslim-al`, { surum: teslim!.surum, alinan: teslim!.miktar });
      assert.equal(a.durum, 200, JSON.stringify(a.govde));
    }
    await kararVer(h[0]!, k);
    assert.deepEqual(await parcalar(x), {
      kabul: { 'OP10 serbest': 4, 'OP20 serbest': 5 },
      sartli_kabul: { 'OP10 serbest': 4, 'OP20 serbest': 4, 'OP20 sartli': 1 },
      hurda: { 'OP10 serbest': 4, 'OP20 serbest': 4 },
      red: { 'OP10 serbest': 4, 'OP10 red': 1, 'OP20 serbest': 4 },
    }[k]);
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
