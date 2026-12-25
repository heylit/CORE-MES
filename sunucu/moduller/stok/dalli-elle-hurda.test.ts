import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { hataliKarariVer } from '../uretim-emirleri/disari.ts';
import { dalliElleKabulOrtami, YERLER } from './dalli-elle-kabul-ortak.test.ts';
import type { Ayrilan } from './hatali-parca-elle-ortak.test.ts';

// 5078: dallı işte hammadde emre elle verilmişken kola ayrılan hatalı parça hurda kararı alır. Hurda elle verilenden karşılanır: hiçbir hâlde
// eksi kalmaz, kalan parçalar durmadan biter.
for (const kanal of ['ret', 'terminal'] as const) describe(`5078 dallı işte elle verilen hammadde, hatalı parça hurda, ${kanal} (gerçek PostgreSQL)`, () => {
  const t = dalliElleKabulOrtami(`stok_dalli_elle_hurda_${kanal}`);
  const { kanalSec, karar, hataliylaBitir, kurVer, say, denkMi } = t;
  before(() => { kanalSec(kanal); });
  for (const [n, once] of YERLER.slice(1)) for (const elle of ['10', '45'] as const) test(`${String(n)} adımlı dalın OP ${String((once + 1) * 10)} adımında 3 parça hurda, elle ${elle} kg`, async () => {
    const x = await kurVer(n, elle, once);
    const [h] = await hataliylaBitir(x.id, 6, 3) as [Ayrilan];
    await karar(h, 'hurda');
    for (let op = (once + 2) * 10; op <= n * 10; op += 10) await say(x.id, 6, 0, op);
    await say(x.id, 6, 0, 40); await say(x.id, 6, 0, 60);
    await denkMi(x); await denkMi(x, 6, x.ikinci);
  });
  if (kanal === 'ret') for (const elle of ['10', '45']) test(`3 parçanın biri kabul, ikisi hurda, elle ${elle} kg`, async () => {
    const x = await kurVer(2, elle, 1);
    const [h] = await hataliylaBitir(x.id, 6, 3) as [Ayrilan];
    const c = await t.tx((db) => hataliKarariVer(db, t.kim('yonetici'), h.kayit, { karar: 'kabul', not: null, ncrKimlik: null, adet: 1, beklenenAdet: 3 }));
    assert.ok(c.kalan !== null && c.kalan !== undefined);
    const kalan = c.kalan.kayitId;
    await t.tx((db) => hataliKarariVer(db, t.kim('yonetici'), kalan, { karar: 'hurda', not: 'ORN', ncrKimlik: null, beklenenAdet: 2 }));
    await say(x.id, 9, 0, 40); await say(x.id, 7, 0, 60);
    await denkMi(x); await denkMi(x, 4, x.ikinci);
  });
});
