import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import type { DalAdimi } from './elle-payi-ortak.test.ts';
import { hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';

// 5292: partiden ayrılan kolun kendisi de parçasını önceki istasyondan alırken öteki partinin parçası yeni istasyonda eksiye düşmez. Partilerin
// son adımları başka istasyondadır, parça teslim alınmadan sayılır. Bir parça 5 kg; hammaddenin 10 kg'ı işe fazladır.
const DUZ: DalAdimi[] = [{ op: 10, ham: '5' }, { op: 20 }, { op: 30 }, { op: 40 }];
const ROTALAR: Record<'düz' | 'öncüllü' | 'dallı', DalAdimi[]> = {
  düz: DUZ,
  öncüllü: DUZ.map((a, i) => ({ ...a, oncul: i === 0 ? [] : [DUZ[i - 1]!.op] })),
  dallı: [{ op: 10, dal: 'A', oncul: [], ham: '5' }, { op: 20, dal: 'A', oncul: [10] }, { op: 25, dal: 'B', oncul: [], ikinci: '2' }, { op: 30, oncul: [20, 25] }, { op: 40, oncul: [30] }],
};
describe('teslim alınmadan sayılan parti parçası, kolun kolu ve planlama kolu (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const t = hataliElleOrtami('stok_teslimsiz_parti_kol');
  before(() => t.kanalSec('terminal'));
  const say = async (e: number, n: number, op?: number): Promise<void> => t.say(e, n, 0, op);
  const kur = async (rota: keyof typeof ROTALAR): Promise<{ ham: number; hal: number; a: number; b: number }> => {
    const k = await t.kur({ adimlar: ROTALAR[rota], adet: 6, stok: '40' });
    await say(k.id, 6, 10);
    const [a, b] = await t.dagit(k.id, [4, 2]);
    for (const [e, adet] of [[a!, 4], [b!, 2]] as const) {
      await say(e, adet, 20);
      if (rota === 'dallı') await say(e, adet, 25);
    }
    // Bütün parça OP 20'den çıkmıştır; stoktaki tek hâl onunkidir.
    const hal = (await t.o().sahip.tek<{ id: number }>('SELECT statu_id AS id FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id IS NOT NULL AND miktar > 0', [k.ham]))!.id;
    return { ham: k.ham, hal, a: a!, b: b! };
  };
  // OP 20'den çıkmış parça yer yer; artı ve eksi ayrı görünür.
  const gelenParca = async ({ ham, hal }: { ham: number; hal: number }): Promise<number[]> => (await t.o().sahip.sorgu<{ m: number }>(
    'SELECT sum(miktar)::float8 AS m FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id = $2 GROUP BY konum_id HAVING sum(miktar) <> 0 ORDER BY 1', [ham, hal])).map((x) => x.m);
  for (const rota of ['düz', 'öncüllü', 'dallı'] as const) {
    test(`${rota}: planlamanın ayırdığı kol sayarken öteki parti sayar`, async () => {
      const x = await kur(rota), { a, b } = x;
      const c = await t.istek<{ altEmirId: number }>('planlama', 'POST', `/adimli-emirler/${String(a)}/bol`, { adimSira: rota === 'dallı' ? 4 : 3, adet: 2, birlesmeOpNo: 40, surum: await t.surum(a) });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      const kol = c.govde.altEmirId;
      await t.makineVer(kol);
      for (const e of [a, b, kol]) await t.baskaIstasyona(e);
      await t.basla(kol, 30);
      await say(b, 2, 30);
      assert.deepEqual(await gelenParca(x), [15], 'kolun ve öteki partinin parçası eski istasyondan alınır');
      await t.sayimYaz(kol, 1);
      await t.bitir(kol);
      await say(a, 2, 30);
      assert.deepEqual(await gelenParca(x), []);
    });
    for (const karar of ['hurda', 'rework'] as const) test(`${rota}: yeniden işlenen parça sonraki adımda hatalı ayrılır, ${karar}`, async () => {
      const x = await kur(rota), { a, b } = x;
      for (const e of [a, b]) await t.baskaIstasyona(e);
      await t.basla(a, 30);
      const ilk = await t.hatali(a, 2);
      await t.karar(ilk, 'rework');
      await say(ilk.kol, 2);
      await t.basla(ilk.kol);
      const ikinci = await t.hatali(ilk.kol, 1);
      await t.karar(ikinci, karar);
      await t.bitir(ilk.kol);
      await t.sayimYaz(a, 1);
      await t.bitir(a);
      await say(b, 2, 30);
      if (karar === 'rework') await t.kalaniSay(ikinci.kol, 1);
      assert.deepEqual(await gelenParca(x), []);
    });
  }
});
