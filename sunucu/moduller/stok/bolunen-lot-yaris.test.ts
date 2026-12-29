import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { bolunenLotOrtami } from './bolunen-lot-ortak.test.ts';
import { DUZ, ONCULLU } from './gec-karar-ortak.test.ts';

// Bölme lotu, yeri ve ayrılanı kilitler; aynı anda gelen iş bekler. Hangisi önce biterse bitsin ikisi de kilitlenmeden sonuçlanır, pay bir kez
// ayrılır, yoldaki teslim alınabilir. İşler, stok satırları tutulurken başlar: satır bırakılınca hepsi aynı kilidi bekliyordur.
describe('5500: bölme ile aynı anda gelen iş', { timeout: 280_000 }, () => {
  const t = bolunenLotOrtami('stok_bolunen_yaris');
  type X = Awaited<ReturnType<typeof t.isAc>>;
  const ayniAnda = async (...isler: (() => Promise<unknown>)[]): Promise<PromiseSettledResult<unknown>[]> => {
    const bekleyen = async (): Promise<number> => (await t.s().tek<{ n: number }>("SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'"))!.n;
    let sozler: Promise<PromiseSettledResult<unknown>[]> = Promise.resolve([]);
    await t.o().sahip.tx(async (db) => {
      await db.sorgu('SELECT 1 FROM stok_bakiye FOR UPDATE');
      sozler = Promise.allSettled(isler.map((f) => f()));
      for (let i = 0; i < 60 && await bekleyen() < isler.length; i += 1) await new Promise((r) => { setTimeout(r, 50); });
    });
    const c = await sozler;
    for (const r of c) if (r.status === 'rejected') assert.doesNotMatch(String((r.reason as Error).message), /deadlock|40P01|duplicate|SUNUCU_HATASI|"durum":500|500 !== 200/i);
    return c;
  };
  const partiler = async (x: X): Promise<number[]> => (await t.s().sorgu<{ id: number }>('SELECT id FROM uretim_emri WHERE ust_emir_id = $1 ORDER BY id', [x.id])).map((r, i) => t.adla(r.id, `p${String(i + 1)}`));
  const bitir = async (x: X): Promise<void> => {
    const [p1, p2] = await partiler(x) as [number, number];
    await t.olay(x, 'p1', () => t.kalaniSay(p1, 5));
    await t.olay(x, 'p2', () => t.kalaniSay(p2, 4));
    assert.deepEqual(await t.tablo(x), { 'p1 ürün': 5, 'p2 ürün': 4 });
  };
  const uc = (ad: string, f: (r: typeof DUZ) => Promise<void>): void => { test(ad, async () => { for (const r of [DUZ, ONCULLU, DUZ]) await f(r); }); };

  uc('dağıtma iki kez istenir: iş bir kez bölünür', async (r) => {
    const x = await t.isAc(r, 'terminal');
    await t.say(x, x.id, 10, 9);
    const c = await ayniAnda(() => t.dagit(x, x.id, [5, 4]), () => t.dagit(x, x.id, [5, 4]));
    assert.equal(c.filter((k) => k.status === 'fulfilled').length, 1);
    await bitir(x);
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
    await bitir(x);
  });
  uc('dağıtma ile teslim alma', async (r) => {
    const x = await t.isAc(r, 'terminal');
    await t.say(x, x.id, 10, 9);
    const g = await t.gonder(x, 9, [x.id]);
    const c = await ayniAnda(() => t.dagit(x, x.id, [5, 4]), () => g.al());
    assert.deepEqual(c.map((k) => k.status), ['fulfilled', 'fulfilled'], JSON.stringify(c.map((k) => k.status === 'rejected' ? String(k.reason) : '')));
    await g.tasi(await partiler(x));
    assert.deepEqual(await t.tablo(x), { 'p1 OP10': 5, 'p2 OP10': 4 });
    await bitir(x);
  });
  uc('ana işin son sayımı ile ikiye bölme: kolun payı bir kez ayrılır', async (r) => {
    const x = await t.isAc(r, 'terminal');
    await t.basla(x.id, 10);
    const c = await ayniAnda(() => t.kolAyir(x, x.id, 2, 4, 40), async () => { await t.sayimYaz(x.id, 8); await t.bitir(x.id); });
    assert.equal(c[1]!.status, 'fulfilled', JSON.stringify(c.map((k) => k.status === 'rejected' ? String(k.reason) : '')));
    await t.denetle(x);
    assert.deepEqual(await t.tablo(x), c[0]!.status === 'fulfilled' ? { 'ana OP10': 5, 'kol OP10': 4 } : { 'ana OP10': 9 });
  });
  uc('iki parti aynı anda farklı adetle biter: kardeşin farkı bir kez kapanır', async (r) => {
    const x = await t.isAc(r, 'terminal');
    await t.say(x, x.id, 10, 9);
    const [p1, p2] = await t.dagit(x, x.id, [5, 4]) as [number, number];
    const hepsi = async (e: number, n: number): Promise<void> => { for (const op of [20, 30, 40]) await t.olcusuzSay(e, op, n); };
    const c = await ayniAnda(() => hepsi(p1, 6), () => hepsi(p2, 3));
    assert.deepEqual(c.map((k) => k.status), ['fulfilled', 'fulfilled'], JSON.stringify(c.map((k) => k.status === 'rejected' ? String(k.reason) : '')));
    await t.denetle(x);
    assert.deepEqual(await t.tablo(x), { 'p1 ürün': 6, 'p2 ürün': 3 });
  });
  uc('hatalının kararı ile kardeş partinin sayımı', async (r) => {
    const x = await t.isAc(r, 'terminal');
    await t.say(x, x.id, 10, 9);
    const [p1, p2] = await t.dagit(x, x.id, [5, 4]) as [number, number];
    const [h] = await t.hataliylaBitir(p1, 4, 1);
    const c = await ayniAnda(() => t.karar(h!, 'kabul'), () => t.olcusuzSay(p2, 20, 4));
    assert.deepEqual(c.map((k) => k.status), ['fulfilled', 'fulfilled'], JSON.stringify(c.map((k) => k.status === 'rejected' ? String(k.reason) : '')));
    await t.denetle(x);
    await bitir(x);
  });
  uc('katılma operasyonunda biri ana işin, öteki partinin kartını aynı anda sayar', async (r) => {
    const x = await t.isAc(r, 'terminal'), op = r === DUZ ? 40 : 30, hal = r === DUZ ? 'ürün' : 'OP30';
    await t.say(x, x.id, 10, 9);
    const kol = await t.kolAyir(x, x.id, 2, 4, op);
    for (const o of [20, 30].filter((y) => y < op)) { await t.say(x, kol, o, 4); await t.say(x, x.id, o, 5); }
    const ana = await t.lotIdsi(x.id), parti = await t.lotIdsi(kol);
    await t.kartlaBasla(x.id, op, ana);
    const c = await ayniAnda(() => t.kartlaSay(x.id, 4, ana), () => t.kartlaSay(x.id, 4, parti));
    assert.deepEqual(c.map((k) => k.status), ['fulfilled', 'fulfilled'], JSON.stringify(c.map((k) => k.status === 'rejected' ? String(k.reason) : '')));
    await t.denetle(x);
    assert.deepEqual(await t.tablo(x), { [`ana ${hal}`]: 5, [`kol ${hal}`]: 4 });
  });
});
