import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { hataliKarariVer } from '../uretim-emirleri/disari.ts';
import { fasonOrtami } from './elle-payi-fason-ortak.test.ts';

// 5508: ilk operasyonu ana işte sayılmış iş dağıtılır; partide fasondan önceki operasyonda ayrılan parça karar alır.
describe('stok: bölünen işin partisinde hatalı parça, sıradaki operasyon fason, lot akışı açık (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const t = fasonOrtami('stok_bolunen_karar_fason', { lotlu: true });
  for (const [karar, kalite] of [['kabul', 'serbest'], ['sartli_kabul', 'sartli'], ['hurda', null]] as const) test(`${karar}: karar geçer, parça kararın kalitesinde durur; şartlı parça firmaya şartlı gider`, async () => {
    const x = await t.isKur({ stok: '45', fasonOp: 30, adimlar: [{ op: 10, ham: '5' }, { op: 20 }, { op: 30 }, { op: 40 }] });
    await t.say(x.k.id, 9, 0, 10);
    const [parti] = await t.dagit(x.k.id, [5, 4]);
    await t.basla(parti!);
    await t.sayimYaz(parti!, 3);
    const h = await t.istek<{ kayitId: number }>('operator', 'POST', `/uretim-emirleri/${parti!}/hatali`, { hurdaNedeniKodu: 'EP-H', adet: 1 });
    assert.equal(h.durum, 200, JSON.stringify(h.govde));
    await t.bitir(parti!);
    await t.tx((db) => hataliKarariVer(db, t.kim('yonetici'), h.govde.kayitId, { karar, not: 'ORN not', ncrKimlik: null }));
    const hal = async (): Promise<Record<string, number>> => {
      const s: Record<string, number> = {};
      for (const [, op, k, m] of await t.stokOzeti(x)) s[`${String(op)} ${k}`] = (s[`${String(op)} ${k}`] ?? 0) + m / 5;
      return s;
    };
    const iyi = kalite === 'sartli' ? { '20 serbest': 4, '20 sartli': 1 } : { '20 serbest': kalite === null ? 4 : 5 };
    assert.deepEqual(await hal(), { '10 serbest': 4, ...iyi });
    if (kalite !== 'sartli') return;
    await t.gidis({ ...x, isEmriId: await t.adimi(parti!, 30) }, 5);
    assert.deepEqual((await t.stokOzeti(x)).filter(([konum, , k]) => konum.startsWith('YLD') && k === 'sartli').map(([, ...satir]) => satir), [[20, 'sartli', 5]]);
  });
});
