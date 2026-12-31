import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { emirBaslat, emirBitir, emirSayim, hataliKarariVer } from '../uretim-emirleri/disari.ts';
import type { DalAdimi } from './elle-payi-ortak.test.ts';
import { hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';

// 5736, dallı rota: A dalında OP 10 sayılmadan OP 20'de ayrılıp reddedilen parça. 9 adet; parça başına A dalı 5 kg, B dalı 2 kg.
const ADIMLAR: DalAdimi[] = [
  { op: 10, dal: 'A', oncul: [], ham: '5' }, { op: 20, dal: 'A', oncul: [10] }, { op: 40, dal: 'B', oncul: [], ikinci: '2' }, { op: 60, oncul: [20, 40] },
];
describe('5736 dallı rotada sayılmadan geçilen operasyonun reddi (gerçek PostgreSQL)', () => {
  const { kanalSec, kur, o, istek, kim, tx, makineVer, yolla } = hataliElleOrtami('stok_ayrilan_red_atlanan_dalli');
  before(() => { kanalSec('ret'); });

  test('önceki operasyon parça parça sayılır; yalnız reddedilen kırmızı olur, birleşme eksik kalmaz', async () => {
    const x = await kur({ adimlar: ADIMLAR });
    const adim = async (op: number): Promise<number> => (await o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2', [x.id, op]))!.id;
    const basla = async (op: number): Promise<void> => {
      const isEmriId = await adim(op);
      await makineVer(x.id);
      await yolla((db) => emirBaslat(db, kim('operator'), x.id, undefined, undefined, isEmriId));
    };
    const say = async (op: number, adet: number): Promise<void> => {
      const isEmriId = await adim(op);
      assert.equal((await yolla((db) => emirSayim(db, kim('operator'), x.id, { tur: 'saglam', adet }, { isEmriId, ilkParca: 'gerekmez' }))).uyari, null);
    };
    const bitir = async (op: number): Promise<void> => {
      const isEmriId = await adim(op);
      await yolla((db) => emirBitir(db, kim('operator'), x.id, undefined, undefined, isEmriId));
    };
    const hal = async (malzemeId: number): Promise<Record<string, number>> => Object.fromEntries((await o().sahip.sorgu<{ k: string; n: number }>(
      'SELECT kalite_durumu AS k, sum(miktar)::float8 AS n FROM stok_bakiye WHERE malzeme_id = $1 GROUP BY 1 HAVING sum(miktar) <> 0', [malzemeId])).map((s) => [s.k, s.n]));

    await basla(20);
    const h = await istek<{ kayitId: number }>('operator', 'POST', `/uretim-emirleri/${String(x.id)}/hatali`, { hurdaNedeniKodu: 'EP-H', adet: 1, isEmriId: await adim(20), sayilmayanNedeni: 'ORN önceki operasyon sayılmadı' });
    assert.equal(h.durum, 200, JSON.stringify(h.govde));
    await tx((db) => hataliKarariVer(db, kim('yonetici'), h.govde.kayitId, { karar: 'red', not: 'ORN not', ncrKimlik: null }));
    await basla(10);
    await say(10, 5);
    assert.deepEqual(await hal(x.ham), { serbest: 45 }, 'OP 20 8 sayacak, 5 parça geldi');
    await say(10, 4); await bitir(10);
    assert.deepEqual(await hal(x.ham), { red: 5, serbest: 40 });
    await say(20, 8); await bitir(20);
    for (const op of [40, 60]) { await basla(op); await say(op, 8); await bitir(op); }
    assert.deepEqual([await hal(x.ham), await hal(x.ikinci)], [{ red: 5 }, { serbest: 2 }]);
    const urun = (await o().sahip.tek<{ n: number }>('SELECT sum(miktar)::float8 AS n FROM stok_bakiye WHERE malzeme_id NOT IN ($1, $2)', [x.ham, x.ikinci]))!.n;
    assert.equal(urun, 8);
    assert.equal((await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_bakiye WHERE miktar < 0'))!.n, 0);
  });
});
