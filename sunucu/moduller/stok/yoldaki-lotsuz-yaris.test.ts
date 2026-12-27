import assert from 'node:assert/strict';
import { beforeEach, describe, test } from 'node:test';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { emirSayim, operatorTerminaliyle } from '../uretim-emirleri/disari.ts';
import { kilitteBekleyenler } from '../../test-ortak.ts';
import type { Teslim } from './karar-eksisi-ortak.test.ts';
import { yoldakiLotsuzOrtami } from './yoldaki-lotsuz-ortak.test.ts';

// 5252: alıcı ile operatör aynı anda. Sıra kilitle kurulur: önce başlayan stok satırını beklerken ikincisi arkasına girer. Veriler uydurmadır.
describe('stok: teslim alınırken sayılan lotsuz parça (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { yer, al, basla, denge, kisi, kur, o, say, sonuc, tx, yola, yeniFreze } = yoldakiLotsuzOrtami('stok_yoldaki_lotsuz_yaris');
  beforeEach(yeniFreze);
  const sirayla = async (isler: readonly (() => Promise<unknown>)[]): Promise<PromiseSettledResult<unknown>[]> => {
    const c: Promise<unknown>[] = [];
    await tx(async (db) => {
      await db.sorgu('SELECT id FROM stok_bakiye WHERE malzeme_id = $1 FOR UPDATE', [yer.hm]);
      const { pid } = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!;
      for (const [i, f] of isler.entries()) { c.push(f()); await kilitteBekleyenler(o().sahip, pid, i + 1); }
    });
    return Promise.allSettled(c);
  };
  for (const sayimOnce of [true, false]) test(`${sayimOnce ? 'sayım' : 'alıcı'} önce: ${sayimOnce ? 'sayılan döner' : 'sayım bugünkü gibi eksi yazar'}`, async () => {
    const e = await kur(10);
    const t: Teslim = await yola(e, 10);
    await basla(e.id);
    const isler = [() => say(e.id, 1), async () => { const r = await al(t, 10); assert.equal(r.durum, 200, JSON.stringify(r.govde)); }];
    for (const r of await sirayla(sayimOnce ? isler : isler.reverse())) assert.equal(r.status, 'fulfilled', r.status === 'rejected' ? String(r.reason) : '');
    assert.deepEqual(await sonuc(), sayimOnce ? { freze: [[20, 1]], hedef: [[10, 9]] } : { freze: [[10, -1], [20, 1]], hedef: [[10, 10]] });
    await denge();
  });
  test('iki alıcı aynı anda: bir sayım bir kez döner', async () => {
    const e = await kur(10);
    const [a, b] = [await yola(e, 6), await yola(e, 4)];
    await basla(e.id); await say(e.id, 1);
    const kodlar = (await sirayla([() => al(a, 6), () => al(b, 4)])).map((r) => (r.status === 'fulfilled' ? (r.value as { durum: number }).durum : String(r.reason)));
    assert.deepEqual([kodlar, await sonuc()], [[200, 200], { freze: [[20, 1]], hedef: [[10, 9]] }]);
  });
  test('gönderimden önce başlamış sayım yoldayken sayılmış olmaz: 10 alınamaz, veri değişmez, 9 alınır', async () => {
    const e = await kur(10);
    await basla(e.id);
    const op = await kisi('operator');
    let t: Teslim | undefined;
    await tx(async (db) => {
      await db.sorgu('SELECT 1');
      t = await yola(e, 10);
      await operatorTerminaliyle(db, () => emirSayim(db, op, e.id, sayimGovdesi.parse({ tur: 'saglam', adet: 1 }), { ilkParca: 'gerekmez' }));
    });
    const once = await sonuc();
    assert.deepEqual([(await al(t!, 10)).durum, await sonuc()], [400, once]);
    assert.equal((await al(t!, 9)).durum, 200);
    assert.deepEqual(await sonuc(), { freze: [[20, 1]], hedef: [[10, 9]] });
  });
});
