import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { malzemesizIlkAdimOrtami, ONCULLU, ROTALAR, type Is, type Rota } from './malzemesiz-ilk-adim-ortak.test.ts';

describe('stok: önünde malzemesiz operasyon olan işte ham malzeme bir kez düşer (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const t = malzemesizIlkAdimOrtami('stok_malzemesiz_ilk_adim');
  const { sayAdim, duzelt, oplar, eslesir } = t;
  const malzemeliOp = (r: Rota): number => r.adimlar.find((a) => a.ham !== undefined)!.op;
  const kanalda = async (kanal: 'ret' | 'terminal', fn: () => Promise<unknown>): Promise<void> => { t.kanalSec(kanal); try { await fn(); } finally { t.kanalSec('ret'); } };
  for (const rota of ROTALAR) for (const kanal of ['ret', 'terminal'] as const) {
    test(`${rota.ad}: tam sayım, stok tam yetiyor (${kanal})`, () => kanalda(kanal, async () => {
      const [x] = await eslesir(rota, '45', oplar(rota).map((op) => (y: Is) => sayAdim(y, op, [9])));
      assert.deepEqual(await t.stok(x.ham).then((s) => Object.values(s).filter((m) => m !== 0)), []);
    }));
    test(`${rota.ad}: parça parça sayım ve azaltma (${kanal})`, () => kanalda(kanal, async () => {
      const m = malzemeliOp(rota);
      await eslesir(rota, '100', [
        ...oplar(rota).filter((op) => op <= m).map((op) => (y: Is) => sayAdim(y, op, [4, 5])),
        (y) => duzelt(y, m, -2), (y) => duzelt(y, m, 0), ...oplar(rota).filter((op) => op > m).map((op) => (y: Is) => sayAdim(y, op, [4, 2])),
      ]);
    }));
    test(`${rota.ad}: hurda (${kanal})`, () => kanalda(kanal, async () => {
      const m = malzemeliOp(rota);
      await eslesir(rota, '100', oplar(rota).map((op) => (y: Is) => sayAdim(y, op, [op <= m ? 8 : 7], op < m ? 0 : op === m ? 1 : 0)));
    }));
  }
  for (const rota of [...ROTALAR, ONCULLU]) test(`${rota.ad}: stok yetmezse tablo durur, terminal eksiği bir kat yazar`, async () => {
    const m = malzemeliOp(rota);
    const x = await t.isAc(rota, '40', false);
    for (const op of oplar(rota).filter((p) => p < m)) await sayAdim(x, op, [9]);
    await assert.rejects(sayAdim(x, m, [9]), /Hammadde.*yetmiyor|yetmiyor.*Hammadde/s);
    await kanalda('terminal', () => eslesir(rota, '40', oplar(rota).filter((p) => p <= m).map((op) => (y: Is) => sayAdim(y, op, [9])), { eksi: true }));
  });
  for (const rota of ROTALAR) for (const elle of ['45', '20']) test(`${rota.ad}: ${elle} kg önceden elle verilmiş`, async () => {
    await eslesir(rota, '100', [async (y) => { await t.verildi(y, elle); }, ...oplar(rota).map((op) => (y: Is) => sayAdim(y, op, [4, 5]))]);
  });
  test('elle verildikten sonra başa ek konur', async () => {
    await eslesir(ROTALAR[0]!, '100', [async (y) => { await t.verildi(y, '30'); if (!y.es) await t.ekKoy(y.id); }, ...[5, 10, 20, 30].map((op) => (y: Is) => sayAdim(y, op, [9]))], { ekSonra: true });
  });
  test('aynı kart ikinci operasyonda da girer: iki adımın sarfı ayrı ve birer kez (5434)', async () => {
    const rota: Rota = { ad: 'aynı kart iki adımda', adimlar: [{ op: 10, ham: '5' }, { op: 20, ham: '2' }, { op: 30 }], ek: 5, malzemesiz: [5] };
    await eslesir(rota, '100', [(y) => sayAdim(y, 5, [9]), (y) => sayAdim(y, 10, [9]), (y) => sayAdim(y, 20, [6]), (y) => duzelt(y, 20, -2), (y) => duzelt(y, 10, -2), (y) => sayAdim(y, 30, [4])]);
  });
  // 5443: her hurda ve sağlam ayrı yuvarlanır (0,0175 x 9 = 0,158); öndeki operasyonun hurdası da malzemeden düştüğü için eksik onunla birlikte ölçülür.
  for (const oncullu of [false, true]) for (const kanal of ['ret', 'terminal'] as const) test(`${oncullu ? 'öncüllü, ' : ''}küsuratlı birim, önde hurda: stok tam yetiyor, sayım durmaz (${kanal})`, () => kanalda(kanal, async () => {
    const rota: Rota = { ad: 'küsuratlı', adimlar: (oncullu ? ONCULLU : ROTALAR[1]!).adimlar.map((a) => (a.op === 20 ? { ...a, ham: '0.0175' } : a)), malzemesiz: [10] };
    const x = await t.isAc(rota, '0.158', false);
    t.uyarilar.splice(0);
    await sayAdim(x, 10, [4, 3], 2);
    await sayAdim(x, 20, [3, 3], 1);
    await sayAdim(x, 30, [6]);
    assert.deepEqual([(await t.stok(x.ham)), t.uyarilar.splice(0)], [{}, []]);
    const z = await t.isAc(rota, '0.120', false);
    await sayAdim(z, 10, [7], 2);
    if (kanal === 'ret') await assert.rejects(sayAdim(z, 20, [7]), /yetmiyor/);
  }));
});
