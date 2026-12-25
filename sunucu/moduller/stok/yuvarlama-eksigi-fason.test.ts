import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { fasonOrtami, type FasonIsi } from './elle-payi-fason-ortak.test.ts';
import type { DalAdimi } from './elle-payi-ortak.test.ts';

// 5072: partilere dağıtılmış işte malzeme tam ihtiyaç kadarsa bütün parçalar fasona gider ve döner; gerçek eksik fasona kalmadan sayımda çıkar.
const ADET = 9;
const ROTA: DalAdimi[] = [
  { op: 5, dal: 'B', oncul: [], ikinci: '1' }, { op: 10, dal: 'A', oncul: [], ham: '1.6666' },
  { op: 12, dal: 'A', oncul: [10] }, { op: 15, dal: 'A', oncul: [12] }, { op: 30, oncul: [5, 15] },
];
describe('5072 yuvarlama eksiği ve fason (gerçek PostgreSQL)', () => {
  const t = fasonOrtami('stok_yuvarlama_fason');
  const sorgu = (q: string, p: unknown[]): Promise<{ id: number }[]> => t.o().sahip.sorgu<{ id: number }>(q, p);
  const partiler = async (stok: string, bol: readonly number[]): Promise<FasonIsi[]> => {
    const x = await t.isKur({ adimlar: ROTA, fasonOp: 15, adet: ADET, stok });
    const [e] = await t.o().sahip.sorgu<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [x.k.id]);
    const c = await t.istek('planlama', 'POST', `/adimli-emirler/${String(x.k.id)}/partilere-dagit`, { surum: e!.surum, partiler: bol.map((adet) => ({ adet })) });
    assert.ok(c.durum < 300, JSON.stringify(c.govde));
    const isler: FasonIsi[] = [];
    for (const { id } of await sorgu('SELECT id FROM uretim_emri WHERE ust_emir_id = $1 ORDER BY id', [x.k.id])) {
      const [adim] = await sorgu('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 15', [id]);
      isler.push({ k: { ...x.k, id }, firma: x.firma, isEmriId: adim!.id });
    }
    return isler;
  };
  for (const kanal of ['ret', 'terminal'] as const) for (const bol of [[2, 2, 5], [1, 1, 1, 6]]) test(`${bol.join(' + ')} parti, ${kanal}: 15 kg ile dokuz parça gider ve döner`, async () => {
    t.kanalSec(kanal);
    try {
      const isler = await partiler('15', bol);
      for (const op of [10, 12]) for (const [i, e] of isler.entries()) await t.say(e.k.id, bol[i]!, 0, op);
      for (const [i, e] of isler.entries()) {
        assert.equal(await t.gidis(e, bol[i]!), 0, 'taşınamayan parça');
        await t.donusYazildi(e, bol[i]!);
        await t.tamamla(e);
      }
      assert.deepEqual(t.uyarilar.splice(0), []);
    } finally { t.kanalSec('ret'); }
  });
  test('14,999 kg: eksik ilk adımın sayımında çıkar', async () => {
    const isler = await partiler('14.999', [2, 2, 5]);
    await t.say(isler[0]!.k.id, 2, 0, 10); await t.say(isler[1]!.k.id, 2, 0, 10);
    await assert.rejects(t.say(isler[2]!.k.id, 5, 0, 10), /eksik/);
  });
});
