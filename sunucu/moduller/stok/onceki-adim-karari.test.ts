// 5739: önceki operasyon sayılmadan hatalı ayrılan parçanın kararı o operasyonun çıktısından düşer; ham maddeye dokunulmaz, sayımla kapanır.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import { ONCULLU, kararDizisiOrtami } from './karar-dizisi-ortak.test.ts';

const ROTALAR = [['düz', {}], ['öncüllü', { adimlar: ONCULLU }]] as const;
for (const lotlu of [true, false]) describe(`önceki operasyon sayılmadan karar, lot akışı ${lotlu ? 'açık' : 'kapalı'} (gerçek PostgreSQL)`, { timeout: 280_000 }, () => {
  const t = kararDizisiOrtami(`stok_onceki_karar_${lotlu ? 'l' : 'x'}`, lotlu);
  for (const [rota, g] of ROTALAR) {
    for (const [ad, karar] of [['kabul', 'K'], ['hurda', 'H'], ['şartlı kabul', 'S']] as const) test(`${rota}: ${ad} önceki operasyonun çıktısını eksiye düşürür, sayım kapatır`, async () => {
      const x = await t.kurVeYurut(`10:9 A1 ${karar}`, g);
      assert.equal(await t.duran(x), 'ham 20, OP10 45, OP20 -5');
      await t.yurut(x, '20:9');
      assert.equal(await t.duran(x), 'ham 20, OP20 40');
      await t.yurut(x, '30:8');
      assert.equal(await t.duran(x), 'ham 20');
    });
    test(`${rota}: karar operasyon sayıldıktan sonra verilince sayılmış parçadan düşer`, async () => {
      const x = await t.kurVeYurut('10:9 A1 20:9 H', g);
      assert.equal(await t.duran(x), 'ham 20, OP20 40');
      await t.yurut(x, '30:8');
      assert.equal(await t.duran(x), 'ham 20');
    });
    test(`${rota}: iki karar, kısım kısım ve azaltılan sayım`, async () => {
      const x = await t.kurVeYurut('10:9 A1 A1 K H 20:4', g);
      assert.equal(await t.duran(x), 'ham 20, OP10 25, OP20 10');
      await t.yurut(x, '20:5 20:-3');
      assert.equal(await t.duran(x), 'ham 20, OP10 15, OP20 20');
      await t.yurut(x, '20:3 30:7');
      assert.equal(await t.duran(x), 'ham 20');
    });
    test(`${rota}: ilk operasyon da sayılmamışken`, async () => {
      const x = await t.kurVeYurut('10:1 A1 H', g);
      assert.equal(await t.duran(x), 'ham 60, OP10 5, OP20 -5');
      await t.yurut(x, '10:8 20:9 30:8');
      assert.equal(await t.duran(x), 'ham 20');
    });
    test(`${rota}: eksik sayılıp bitirilen operasyonda hurda sayılmış parçadan düşer`, async () => {
      const x = await t.kurVeYurut('10:9 Z10 A1 20:8 Z20 H 30:7', g);
      assert.equal(await t.duran(x), 'ham 20, OP10 5');
    });
    test(`${rota}: karara giden parçadan az sayılırsa eksi görünür kalır`, async () => {
      const x = await t.kurVeYurut('10:9 Z10 A2 K 20:1 Z20', g);
      assert.equal(await t.duran(x), 'ham 20, OP10 40, OP20 -5');
    });
  }
  for (const karar of ['K', 'H']) test(`önceki operasyon fasonda, karar gidişten önce: ${karar === 'K' ? 'kabul' : 'hurda'}`, async () => {
    const f = await t.isKur({ stok: '65' }), x = { k: f.k, emirler: new Map([['', f.k.id]]), bekleyen: [] };
    await t.yurut(x, `10:9 A1 ${karar}`);
    await t.gidis(f, 9);
    assert.equal(await t.duran(x), 'ham 20, OP10 45, OP20 -5');
    await t.donusYazildi(f, 9);
    const donenler = await t.sql<{ konum: number; parti: number | null; statu: number; m: string }>(
      'SELECT konum_id AS konum, parti_id::int AS parti, statu_id AS statu, miktar::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id <> $2 AND miktar > 0', [x.k.ham, x.k.konum]);
    for (const d of donenler) {
      const g = await t.istek<{ teslim: { id: number; surum: number } }>('yonetici', 'POST', '/stok/teslimler/gonder', {
        malzemeId: x.k.ham, miktar: d.m, statuId: d.statu, partiId: d.parti, kaynak: { konumId: d.konum }, hedef: { istasyonId: t.istasyon() }, uretimEmriId: x.k.id, kartOnayi: true, not: null, kaynakKimligi: randomUUID(),
      });
      assert.equal(g.durum, 200, JSON.stringify(g.govde));
      const a = await t.istek('yonetici', 'POST', `/stok/teslimler/${String(g.govde.teslim.id)}/teslim-al`, { surum: g.govde.teslim.surum, alinan: d.m });
      assert.equal(a.durum, 200, JSON.stringify(a.govde));
    }
    assert.deepEqual((await t.istasyonda(f)).map(([, m]) => m), [40, 20]);
    await t.yurut(x, '30:8');
    assert.deepEqual((await t.istasyonda(f)).map(([, m]) => m), [20]);
  });
  test('önceki operasyon başka istasyonda', async () => {
    const x = await t.kurVeYurut('10:9 A1 K', { adimlar: ONCULLU.map((a) => (a.op === 20 ? { ...a, ayriIstasyon: true } : a)) });
    assert.equal(await t.duran(x), 'ham 20, OP10 45, OP20 -5');
    await t.yurut(x, '20:9');
    assert.equal(await t.duran(x), 'ham 20, OP20 40');
  });
  test('parça başına kesirli malzeme artık bırakmaz', async () => {
    const x = await t.kurVeYurut('10:9 A2 H 20:4 20:5 30:7', { birAdet: '1.3333', stok: '20' });
    assert.equal(await t.duran(x), 'ham 8');
  });
  test('dallı rota: sayılmış daldan düşer, sayılmamış dal sayılınca kapanır', async () => {
    const x = await t.kurVeYurut('10:9 A1 K', { dalli: true, ikinciOp: 20 });
    assert.equal(await t.duran(x), 'ham 20, OP10 40');
    assert.equal(await t.duran(x, x.k.ikinci), 'ham 18, OP20 -2');
    await t.yurut(x, '20:9 30:8');
    assert.deepEqual([await t.duran(x), await t.duran(x, x.k.ikinci)], ['ham 20', '']);
  });
  test('"Malzeme istasyonda yok: Durdurur" ayarında karar reddedilir, ham madde yerine geçmez', async () => {
    await t.sql(`INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('uretim-emirleri.terminal-malzeme-yok', '"durdur"', $1)`, [t.yonetici()]);
    try {
      const x = await t.kurVeYurut('10:9 A1');
      await assert.rejects(t.yurut(x, 'H'), /5 eksik/);
      assert.equal(await t.duran(x), 'ham 20, OP10 45');
    } finally { await t.sql("DELETE FROM ayar WHERE anahtar = 'uretim-emirleri.terminal-malzeme-yok'", []); }
  });
});
