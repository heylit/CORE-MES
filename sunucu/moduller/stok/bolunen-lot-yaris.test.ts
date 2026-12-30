import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { bolunenYarisOrtami } from './bolunen-lot-yaris-ortak.test.ts';

describe('5500: bölme ile aynı anda gelen iş', { timeout: 280_000 }, () => {
  const t = bolunenYarisOrtami('stok_bolunen_yaris');
  const { ayniAnda, partiler, ikisiBiter, uc } = t;
  uc('dağıtma iki kez istenir: iş bir kez bölünür', async (r) => {
    const x = await t.isAc(r, 'terminal');
    await t.say(x, x.id, 10, 9);
    const c = await ayniAnda(() => t.dagit(x, x.id, [5, 4]), () => t.dagit(x, x.id, [5, 4]));
    assert.equal(c.filter((k) => k.status === 'fulfilled').length, 1);
    await ikisiBiter(x);
  });
  uc('dağıtma ile gönderme: gönderilen alınır, her parti payını tamamlar', async (r) => {
    const x = await t.isAc(r, 'terminal');
    await t.say(x, x.id, 10, 9);
    const giden: Awaited<ReturnType<typeof t.gonder>>[] = [];
    const c = await ayniAnda(() => t.dagit(x, x.id, [5, 4]), async () => { giden.push(await t.gonder(x, 9, [x.id])); });
    assert.equal(c[0]!.status, 'fulfilled', JSON.stringify(c));
    await t.denetle(x);
    for (const g of giden) { await t.olay(x, 'alma', () => g.al()); await g.tasi(await partiler(x)); }
    assert.deepEqual(await t.tablo(x), { 'p1 OP10': 5, 'p2 OP10': 4 });
    await ikisiBiter(x);
  });
  uc('dağıtma ile teslim alma', async (r) => {
    const x = await t.isAc(r, 'terminal');
    await t.say(x, x.id, 10, 9);
    const g = await t.gonder(x, 9, [x.id]);
    const c = await ayniAnda(() => t.dagit(x, x.id, [5, 4]), () => g.al());
    assert.deepEqual(c.map((k) => k.status), ['fulfilled', 'fulfilled'], JSON.stringify(c.map((k) => k.status === 'rejected' ? String(k.reason) : '')));
    await g.tasi(await partiler(x));
    assert.deepEqual(await t.tablo(x), { 'p1 OP10': 5, 'p2 OP10': 4 });
    await ikisiBiter(x);
  });
});
