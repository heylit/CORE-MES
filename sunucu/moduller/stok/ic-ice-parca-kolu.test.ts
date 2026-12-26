import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { acikAdimKalanlari, bitmisAdimHedefleri, emirBaslat, emirlerinMalzemeIhtiyaci } from '../uretim-emirleri/disari.ts';
import type { DalAdimi } from './elle-payi-ortak.test.ts';
import { hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';

// 5180: partiden de parti ayrılmışken partide ayrılan hatalı parça, partinin adedinden düşmez; ana işin hedefine ikinci kez eklenmez.
describe('5180 partinin içinden ayrılan parça kolu ana işte bir kez sayılır (gerçek PostgreSQL)', () => {
  const t = hataliElleOrtami('stok_ic_ice_parca');
  const DUZ: DalAdimi[] = [{ op: 10, ham: '5' }, { op: 20 }, { op: 30 }, { op: 40 }, { op: 50 }];
  const DALLI: DalAdimi[] = [
    { op: 10, dal: 'A', oncul: [], ham: '5' }, { op: 15, dal: 'B', oncul: [], ikinci: '2' }, { op: 20, oncul: [10, 15] }, { op: 30, oncul: [20] }, { op: 40, oncul: [30] }, { op: 50, oncul: [40] },
  ];
  for (const [ad, adimlar, ilkler] of [['düz', DUZ, [10]], ['dallı', DALLI, [10, 15]]] as const)
    test(`${ad} rota: hedef 8, ana işin kalanı 3, ihtiyaç 40 kg`, async () => {
      const x = await t.kur({ adet: 8, stok: '60', adimlar: [...adimlar] });
      const p = await t.kolAyir(x.id, ilkler.length + 1, 5, 50);
      const q = await t.kolAyir(p, ad === 'düz' ? 3 : 4, 2, 40);
      const adimlari = (e: number): Promise<{ id: number; op: number }[]> =>
        t.o().sahip.sorgu<{ id: number; op: number }>('SELECT id, op_no AS op FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [e]);
      const kalan = async (e: number, op: number): Promise<number | null | undefined> => {
        const id = (await adimlari(e)).find((a) => a.op === op)!.id;
        return t.tx(async (db) => (await acikAdimKalanlari(db, [e])).get(id)?.kalan);
      };
      const hedef = async (op: number): Promise<number | null | undefined> => {
        const id = (await adimlari(x.id)).find((a) => a.op === op)!.id;
        return t.tx(async (db) => (await bitmisAdimHedefleri(db, [x.id])).get(id));
      };
      const ihtiyac = async (emirler: number[]): Promise<number> => {
        const m = await t.tx((db) => emirlerinMalzemeIhtiyaci(db, emirler));
        return [...m.values()].flat().flatMap((b) => (b?.malzemeNo === x.ham ? [b] : [])).reduce((n, b) => n + Number(b.brut), 0);
      };
      assert.equal(await ihtiyac([x.id, p, q]), 40);
      for (const op of ilkler) await t.say(x.id, 8, 0, op);
      await t.makineVer(p);
      await t.yolla((db) => emirBaslat(db, t.kim('operator'), p));
      const h = await t.hatali(p, 1);
      assert.equal(h.kolAcildi, true);
      for (const op of ilkler) assert.equal(await hedef(op), 8);
      assert.deepEqual([await kalan(x.id, 20), await kalan(x.id, 30), await kalan(x.id, 40), await kalan(p, 20)], [3, 3, 3, 4]);
      assert.equal(await ihtiyac([x.id, p, q, h.kol]), 40);
    });
});
