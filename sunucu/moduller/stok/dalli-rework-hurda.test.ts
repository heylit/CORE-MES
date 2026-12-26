import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { emirBaslat } from '../uretim-emirleri/disari.ts';
import type { DalAdimi } from './elle-payi-ortak.test.ts';
import { hataliElleOrtami, type Ayrilan } from './hatali-parca-elle-ortak.test.ts';

// 5112: dallı rotada hatalı parça rework'ün ara adımında hurda olunca malzemesi, kalite kararıyla hurdadaki gibi stoktan düşer.
const PARCA = 27;
const DAL: DalAdimi[] = [
  { op: 10, dal: 'A', oncul: [], ham: '5', carpan: 3 }, { op: 20, dal: 'A', oncul: [10], carpan: 3 },
  { op: 40, dal: 'B', oncul: [], ikinci: '2' }, { op: 60, oncul: [20, 40] },
];
describe('5112 dallı rotada rework\'ün ara adımında hurda (gerçek PostgreSQL)', () => {
  const t = hataliElleOrtami('stok_dalli_rework_hurda');
  const yap = async (g: { op: number; adet: number; elle: string }, yol: 'karar' | 'rework' | 'geri'): Promise<{ ara: number[]; son: number[] }> => {
    const x = await t.kur({ adimlar: DAL });
    const miktarlar = async (): Promise<number[]> => Object.values(await t.stok(x.ham)).map(Number);
    if (g.elle !== '0') await t.verildi(x, g.elle);
    if (g.op === 20) await t.say(x.id, PARCA, 0, 10);
    const [h] = await t.hataliylaBitir(x.id, PARCA - g.adet, g.adet) as [Ayrilan];
    await t.karar(h, yol === 'karar' ? 'hurda' : 'rework');
    const basla = async (): Promise<void> => { await t.makineVer(h.kol); await t.yolla((db) => emirBaslat(db, t.kim('operator'), h.kol)); };
    if (yol !== 'karar') {
      await basla();
      await t.sayimYaz(h.kol, g.adet, 'hurda');
      if (yol === 'geri') { await t.sayimYaz(h.kol, -g.adet, 'hurda'); await t.sayimYaz(h.kol, g.adet, 'hurda'); }
      await t.bitir(h.kol);
      // 5166: bütün parçaları hurda olan kol, boş tekrar adımı beklemeden kapanır.
      await assert.rejects(basla(), /Yalnız planlı emir başlatılır/);
    }
    const ara = await miktarlar();
    if (g.op === 10) await t.say(x.id, PARCA - g.adet, 0, 20);
    await t.say(x.id, 9, 0, 40);
    await t.say(x.id, 9 - Math.ceil(g.adet / 3), 0, 60);
    assert.deepEqual(t.uyarilar.splice(0), []);
    return { ara, son: await miktarlar() };
  };
  // 4 hurda: iki mamul eksilir, tamamlanamayan ikinci mamulün 2 parçası (3,334 kg) durur.
  for (const [g, ara, son] of [
    [{ op: 10, adet: 3, elle: '0' }, [40], []], [{ op: 10, adet: 4, elle: '0' }, [38.334], [3.334]], [{ op: 10, adet: 3, elle: '10' }, [35], []],
    [{ op: 20, adet: 3, elle: '0' }, [40], []], [{ op: 20, adet: 4, elle: '0' }, [38.334], [3.334]], [{ op: 20, adet: 3, elle: '45' }, [], []],
  ] as const) for (const yol of ['karar', 'rework', 'geri'] as const) {
    test(`OP ${String(g.op)}, ${String(g.adet)} parça, ${g.elle} kg elle: ${yol === 'karar' ? 'kalite kararıyla hurda' : yol === 'rework' ? 'rework\'te hurda' : 'rework\'te hurda, geri alınıp yeniden'}`, async () => {
      assert.deepEqual(await yap(g, yol), { ara: [...ara], son: [...son] });
    });
  }

  // Ayrılan 6 parçanın bir kısmı iki ara adımda ayrı ayrı hurda olur (üçü bir mamul): kalan sağlam ayrı yuvarlanır, iş 1-2 g eksik diye durmaz.
  const kismen = async (op: number, ara: readonly [number, number], eksilt?: string): Promise<number[]> => {
    const x = await t.kur({ adimlar: DAL });
    const hurda = ara[0] + ara[1];
    if (op === 20) await t.say(x.id, PARCA, 0, 10);
    const [h] = await t.hataliylaBitir(x.id, PARCA - 6, 6) as [Ayrilan];
    await t.karar(h, 'rework');
    let kalan = 6;
    for (const n of [...ara, 0]) {
      await t.makineVer(h.kol); await t.yolla((db) => emirBaslat(db, t.kim('operator'), h.kol));
      if (n > 0) await t.sayimYaz(h.kol, n, 'hurda');
      kalan -= n;
      await t.sayimYaz(h.kol, kalan);
      await t.bitir(h.kol);
      if ((await t.o().sahip.sorgu("SELECT 1 FROM uretim_emri WHERE id = $1 AND durum IN ('planli', 'basladi')", [h.kol])).length === 0) break;
    }
    if (eksilt !== undefined) await t.o().sahip.sorgu('UPDATE stok_bakiye SET miktar = miktar - $2 WHERE malzeme_id = $1 AND miktar > 10', [x.ham, eksilt]);
    if (op === 10) await t.say(x.id, PARCA - hurda, 0, 20);
    await t.say(x.id, 9, 0, 40);
    await t.say(x.id, 9 - Math.ceil(hurda / 3), 0, 60);
    assert.deepEqual(t.uyarilar.splice(0), []);
    return Object.values(await t.stok(x.ham)).map(Number);
  };
  for (const op of [10, 20]) for (const [ara, artan] of [[[1, 0], [3.333]], [[0, 2], [1.666]], [[1, 1], [1.666]], [[1, 2], []], [[2, 2], [3.332]]] as const) {
    test(`OP ${String(op)}, ayrılan 6 parçadan ${ara.join(' + ')} hurda`, async () => { assert.deepEqual(await kismen(op, ara), [...artan]); });
  }
  test('yarı mamul gerçekten 0,003 kg eksilmişse iş durur', async () => { await assert.rejects(kismen(10, [1, 2], '0.003'), /eksik/); });

  // Adımın bütün parçaları hatalıysa kol açılmaz, rework işin (ya da partinin) kendi üstünde açılır: malzeme yine kalite kararıyla hurdadaki gibi düşülür.
  const HEPSI: DalAdimi[] = [
    { op: 10, dal: 'A', oncul: [], ham: '5' }, { op: 20, dal: 'A', oncul: [10] }, { op: 40, dal: 'B', oncul: [], ikinci: '2' }, { op: 50, dal: 'B', oncul: [40] }, { op: 60, oncul: [20, 50] },
  ];
  const KESIRLI = '1.6666';
  const hepsi = async (g: { op: number; hurda: number; elle: string; parti?: true; kesirli?: true; karar?: true }): Promise<{ ham: number[]; ikinci: number[] }> => {
    const x = await t.kur(g.kesirli
      ? { birAdet: KESIRLI, stok: '15', adimlar: HEPSI.map((a) => ({ ...a, ...(a.ham === undefined ? {} : { ham: KESIRLI }), ...(a.ikinci === undefined ? {} : { ikinci: KESIRLI }) })) }
      : { adimlar: HEPSI });
    if (g.kesirli) await t.o().sahip.sorgu("UPDATE stok_bakiye SET miktar = '15' WHERE malzeme_id = $1", [x.ikinci]);
    if (g.elle !== '0') await t.verildi(x, g.elle);
    const p = g.parti ? await t.dagit(x.id, [4, 5]) : [x.id];
    const son = p.at(-1)!, adet = g.parti ? 5 : 9, kalan = adet - g.hurda;
    for (const op of [10, 20, 40, 50, 60]) for (const e of p) {
      if (op !== g.op || e !== son) { const n = e !== son ? 4 : op > g.op ? kalan : adet; if (n > 0) await t.say(e, n, 0, op); continue; }
      const is = await t.o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2', [e, op]);
      const basla = async (id?: number): Promise<void> => { await t.makineVer(e); await t.yolla((db) => emirBaslat(db, t.kim('operator'), e, undefined, undefined, id)); };
      await basla(is!.id);
      if (g.karar) {
        const [hurda, rework] = [await t.hatali(e, g.hurda), await t.hatali(e, kalan)];
        await t.karar(hurda, 'hurda'); await t.karar(rework, 'rework');
        await t.say(e, kalan); await t.say(e, kalan);
        continue;
      }
      const h = await t.hatali(e, adet);
      assert.equal(h.kolAcildi, false);
      await t.karar(h, 'rework');
      await basla(); await t.sayimYaz(e, g.hurda, 'hurda');
      if (kalan > 0) await t.sayimYaz(e, kalan);
      await t.bitir(e);
      if (kalan === 0) { await assert.rejects(basla(), /Emir durdu/); continue; }
      await basla(); await t.sayimYaz(e, kalan); await t.bitir(e);
    }
    assert.deepEqual(t.uyarilar.splice(0), []);
    return { ham: Object.values(await t.stok(x.ham)).map(Number), ikinci: Object.values(await t.stok(x.ikinci)).map(Number) };
  };
  // Artan, öteki dalda hiç işlenmeyen parçanın malzemesidir.
  for (const g of [
    { op: 10, hurda: 9, elle: '5' }, { op: 10, hurda: 2, elle: '5' }, { op: 10, hurda: 2, elle: '45' }, { op: 20, hurda: 9, elle: '0' }, { op: 20, hurda: 2, elle: '5' },
    { op: 50, hurda: 2, elle: '0' }, { op: 20, hurda: 5, elle: '0', parti: true as const }, { op: 10, hurda: 2, elle: '5', parti: true as const },
  ]) test(`OP ${String(g.op)}: ${'parti' in g ? '4 + 5 partinin 5\'i' : 'hepsi'} ayrılır, ${String(g.hurda)} hurda, ${g.elle} kg elle`, async () => {
    assert.deepEqual(await hepsi(g), g.op === 50 ? { ham: [g.hurda * 5], ikinci: [] } : { ham: [], ikinci: [g.hurda * 2] });
  });
  // Kalan 7 parçanın ihtiyacı 11,667 kg, hurdası ayrı yuvarlanıp düşülünce duran 11,666 kg: sonraki adım durmaz, eksiye de yazılmaz.
  for (const [op, parti, kanal] of [[10, false, 'ret'], [20, false, 'terminal'], [50, false, 'ret'], [10, true, 'terminal'], [20, true, 'ret']] as const)
    test(`1,6666 kg, OP ${String(op)}: ${parti ? '4 + 5 partinin 5\'i' : 'hepsi'} ayrılır, 2 hurda (${kanal})`, async () => {
      t.kanalSec(kanal);
      try {
        const son = await hepsi({ op, hurda: 2, elle: '0', kesirli: true, ...(parti ? { parti } : {}) });
        assert.deepEqual(son, op === 50 ? { ham: [3.333], ikinci: [] } : { ham: [], ikinci: [3.333] });
      } finally { t.kanalSec('ret'); }
    });
  // Hatalı adım da tekrarı da işin kendisindedir; adet iki kez sayılsaydı yuvarlama eksiği 0,001 kg eksiye yazılırdı (5139).
  test('1,6666 kg, OP 10: hepsi ayrılır, 2\'si kalite kararıyla hurda, 7\'si rework, malzemenin tamamı elle', async () => {
    assert.deepEqual(await hepsi({ op: 10, hurda: 2, elle: '15', kesirli: true, karar: true }), { ham: [], ikinci: [3.333] });
  });
  // Depoda işin olmayan 15 kg boşta: üst işte elle verilenle yapılmış parçanın hurdası oradan düşmez.
  for (const [elle, gecince, sonra] of [['5', 55, 50], ['45', 15, 15]] as const) for (const yol of ['karar', 'rework'] as const)
    test(`${elle} kg elle verilmiş, OP 20'de ayrılan 2 parça ${yol === 'karar' ? 'kalite kararıyla' : 'rework\'te'} hurda: boştaki hammadde yerinde kalır`, async () => {
      const x = await t.kur({ adimlar: HEPSI });
      await t.o().sahip.sorgu("UPDATE stok_bakiye SET miktar = '60' WHERE malzeme_id = $1", [x.ham]);
      await t.verildi(x, elle);
      const toplam = async (): Promise<number> => Object.values(await t.stok(x.ham)).reduce((a, m) => a + Number(m), 0);
      await t.say(x.id, 9, 0, 10);
      assert.equal(await toplam(), gecince);
      const [h] = await t.hataliylaBitir(x.id, 7, 2) as [Ayrilan];
      await t.karar(h, yol === 'karar' ? 'hurda' : 'rework');
      if (yol === 'rework') { await t.makineVer(h.kol); await t.yolla((db) => emirBaslat(db, t.kim('operator'), h.kol)); await t.sayimYaz(h.kol, 2, 'hurda'); }
      assert.equal(await toplam(), sonra);
      assert.deepEqual(t.uyarilar.splice(0), []);
    });
});
