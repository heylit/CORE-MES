import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { emirBaslat } from '../uretim-emirleri/disari.ts';
import type { DalAdimi } from './elle-payi-ortak.test.ts';
import { hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';

// 5085: dallı rotada tekrar işlenen parçanın bir kısmı yeniden hatalı. Bir adette 5 kg hammadde (dal A) ve 2 kg ikinci malzeme (dal B). Veriler uydurmadır.
const IKI_DAL: DalAdimi[] = [{ op: 10, dal: 'A', oncul: [], ham: '5' }, { op: 20, dal: 'B', oncul: [], ikinci: '2' }, { op: 30, oncul: [10, 20] }];

describe('5085 dallı rotada art arda tekrar işleme (gerçek PostgreSQL)', () => {
  const t = hataliElleOrtami('stok_hatali_dar_op_dalli');
  before(() => { t.kanalSec('ret'); });
  const bekleyenOplar = async (e: number): Promise<number[]> => (await t.o().sahip.sorgu<{ op: number }>(
    "SELECT i.op_no AS op FROM uretim_emirleri_is_emri i JOIN uretim_emri u ON u.id = i.uretim_emri_id WHERE i.uretim_emri_id = $1 AND i.durum = 'bekliyor' AND u.durum <> 'iptal' ORDER BY i.sira", [e])).map((x) => x.op);

  for (const op of [10, 30]) for (const elle of [null, '10', '45']) for (const son of ['rework', 'kabul', 'hurda'] as const) {
    test(`KN-6 OP ${String(op)}, ${elle === null ? 'elle malzeme yok' : `${elle} kg elle`}: tekrar adımında 9'un 4'ü hatalı, ${son}`, async () => {
      const k = await t.kur({ adimlar: IKI_DAL });
      if (elle !== null) await t.verildi(k, elle);
      if (op === 30) for (const x of [10, 20]) await t.say(k.id, 9, 0, x);
      const adim = async (no: number): Promise<number> => (await t.o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2', [k.id, no]))!.id;
      await t.makineVer(k.id);
      const ie = await adim(op);
      await t.tx((db) => emirBaslat(db, t.kim('operator'), k.id, undefined, undefined, ie));
      await t.karar(await t.hatali(k.id, 9), 'rework');
      const [rework, tekrar] = (await bekleyenOplar(k.id)).filter((x) => x > op && x < op + 10 && x % 10 !== 0) as [number, number];
      await t.say(k.id, 9, 0, rework);
      await t.basla(k.id, tekrar);
      const h = await t.hatali(k.id, 4);
      assert.equal(h.kolAcildi, true);
      await t.karar(h, son);
      for (const x of await bekleyenOplar(h.kol)) await t.say(h.kol, 4, 0, x);
      await t.sayimYaz(k.id, 4); await t.bitir(k.id);
      for (const x of await bekleyenOplar(k.id)) await t.say(k.id, son === 'hurda' ? 5 : 9, 0, x);
      await t.denkMi(k);
      // OP 10'da hurdaya ayrılan parçanın ikinci malzemesi hiç kullanılmamıştır.
      await t.denkMi(k, op === 10 && son === 'hurda' ? 8 : 0, k.ikinci);
    });
  }

  for (const elle of [null, '45']) test(`KN-7 OP 10, ${elle === null ? 'elle malzeme yok' : `${elle} kg elle`}: ayrılan parti kendi içinde hepsiyle, sonra bir kısmıyla yine hatalı`, async () => {
    const k = await t.kur({ adimlar: IKI_DAL });
    if (elle !== null) await t.verildi(k, elle);
    await t.basla(k.id, 10);
    const h = await t.hatali(k.id, 5);
    await t.karar(h, 'rework');
    for (const x of (await bekleyenOplar(h.kol)).slice(0, -1)) await t.say(h.kol, 5, 0, x);
    const son = (await bekleyenOplar(h.kol))[0]!;
    await t.makineVer(h.kol);
    await t.tx((db) => emirBaslat(db, t.kim('operator'), h.kol));
    await t.karar(await t.hatali(h.kol, 5), 'rework');
    const [rework, tekrar] = (await bekleyenOplar(h.kol)).filter((x) => x > son) as [number, number];
    await t.say(h.kol, 5, 0, rework);
    await t.basla(h.kol, tekrar);
    const ic = await t.hatali(h.kol, 2);
    await t.karar(ic, 'rework');
    for (const x of await bekleyenOplar(ic.kol)) await t.say(ic.kol, 2, 0, x);
    await t.sayimYaz(h.kol, 2); await t.bitir(h.kol);
    await t.sayimYaz(k.id, 3); await t.bitir(k.id);
    for (const x of await bekleyenOplar(k.id)) await t.say(k.id, 9, 0, x);
    await t.denkMi(k);
    await t.denkMi(k, 0, k.ikinci);
  });
});
