import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { fasonOrtami, type FasonIsi } from './elle-payi-fason-ortak.test.ts';
import type { DalAdimi } from './elle-payi-ortak.test.ts';

// 5065: dalın içinde adet çarpanı değişiyor. A dalı mamul başına 5 kg, üç adım; B dalı birleşmenin öteki kolu. 3 mamul, 15 kg.
const rota = (c: readonly number[]): DalAdimi[] => [
  { op: 5, dal: 'B', oncul: [], ikinci: '1' }, { op: 10, dal: 'A', oncul: [], ham: '5', carpan: c[0]! },
  { op: 12, dal: 'A', oncul: [10], carpan: c[1]! }, { op: 15, dal: 'A', oncul: [12], carpan: c[2]! }, { op: 30, oncul: [5, 15] },
];

describe('5065 dalın içinde değişen adet çarpanı (gerçek PostgreSQL)', () => {
  const t = fasonOrtami('stok_dalli_carpan_degisimi');
  const { o, say, gidis, donusYazildi, firmada, istasyonda, denkMi } = t;
  const halde = async (x: FasonIsi): Promise<(number | string | null)[][]> => (await t.stokOzeti(x)).map((s) => [s[1], s[2], s[3]]);
  const kur = (c: readonly number[], ek: object = {}): Promise<FasonIsi> => t.isKur({ adimlar: rota(c), fasonOp: 15, adet: 3, stok: '15', ...ek });
  // Fasonsuz iş: son dal adımı da atölyede sayılır.
  const icte = async (c: readonly number[]): Promise<FasonIsi> => {
    const x = await kur(c);
    await o().sahip.sorgu(`UPDATE uretim_emirleri_is_emri h SET fason_firma_id = NULL, makine_id = k.makine_id, istasyon_id = k.istasyon_id, ayar_suresi_dk = k.ayar_suresi_dk, birim_sure_dk = k.birim_sure_dk, termin_gun = NULL
      FROM uretim_emirleri_is_emri k WHERE h.id = $1 AND k.uretim_emri_id = h.uretim_emri_id AND k.op_no = 12`, [x.isEmriId]);
    return x;
  };
  for (const c of [[3, 1, 1], [1, 3, 3], [3, 3, 1], [3, 1, 3], [2, 3, 1]]) test(`çarpan ${c.join(', ')}: her adım bütün miktarı geçirir, birleştirmede tükenir`, async () => {
    const x = await icte(c);
    for (const [i, op] of [10, 12, 15].entries()) {
      await say(x.k.id, 3 * c[i]!, 0, op);
      assert.deepEqual(await halde(x), [[op, 'serbest', 15]]);
    }
    await say(x.k.id, 3, 0, 5); await say(x.k.id, 3, 0, 30);
    await denkMi(x.k);
  });
  test('sayım iki parça iki parça gelir, son adım azaltılıp yeniden sayılır; artık kalmaz', async () => {
    const x = await icte([3, 1, 1]);
    await say(x.k.id, 9, 0, 10);
    await say(x.k.id, 3, 0, 12);
    await t.basla(x.k.id, 15);
    await t.sayimYaz(x.k.id, 1);
    assert.deepEqual(await halde(x), [[12, 'serbest', 5], [15, 'serbest', 10]]);
    await t.sayimYaz(x.k.id, -1);
    assert.deepEqual(await halde(x), [[12, 'serbest', 10], [15, 'serbest', 5]]);
    await t.sayimYaz(x.k.id, 2);
    assert.deepEqual(await halde(x), [[15, 'serbest', 15]]);
  });
  test('çarpan değiştikten sonraki adım fasonda: 1 + 2 gider, döner', async () => {
    const x = await kur([3, 1, 1]);
    await say(x.k.id, 9, 0, 10); await say(x.k.id, 3, 0, 12);
    assert.deepEqual([await gidis(x, 1), await firmada(x)], [0, [[12, 5]]]);
    assert.deepEqual([await gidis(x, 2), await firmada(x), await istasyonda(x)], [0, [[12, 15]], []]);
    await donusYazildi(x, 3);
    assert.deepEqual(await firmada(x), []);
  });
});
