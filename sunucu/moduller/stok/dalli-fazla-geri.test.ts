import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import type { DalAdimi } from './elle-payi-ortak.test.ts';
import { hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';

// 5152: partilere dağıtılmış dallı işte üst işin parçasından fazla sayılan, stoktan düşülmez; geri alınınca da stoğa dönmez. Her dizi, fazlası hiç
// yazılmamış işle aynı stoğu bırakır. 3 mamul, partiler 2 ve 1; dal A mamulde 6 kg, OP 12'de mamulde 3 parça. Sayılar kabul maddeleridir.
type Tur = 'saglam' | 'hurda';
type Girdi = readonly [parti: 0 | 1, adet: number, tur?: Tur];
const rota = (op10: number): DalAdimi[] => [
  { op: 5, dal: 'B', oncul: [], ikinci: '2' }, { op: 10, dal: 'A', oncul: [], ham: '6', carpan: op10 }, { op: 12, dal: 'A', oncul: [10], carpan: 3 }, { op: 30, oncul: [5, 12] }];
const PAY = { 12: [6, 3], 30: [2, 1] } as const;
// Partiler paylarını saydıktan sonra girilenler; payi: küçük partinin payını saydığı yer.
const payi = 'payi' as const;
const DIZILER: Record<string, readonly (Girdi | typeof payi)[]> = {
  'fazla sayılır, geri alınır': [[0, 1], [0, -1], payi],
  '2 fazla sayılır, 3 geri alınır, 1 yeniden sayılır': [[0, 2], [0, -3], [0, 1], payi],
  'haklı sayım geri alınır, yeniden sayılır': [[0, -1], [0, 1], payi, [1, -1], [1, 1]],
  'fazla sağlam ve hurda karışık geri alınır': [[0, 1], [0, 1, 'hurda'], [0, -1], [0, -1, 'hurda'], payi],
  'fazla sağlam yazılır, yerine sayılmış hurda geri alınır': [[0, -1], [0, 1, 'hurda'], [0, 1], [0, -1, 'hurda'], payi],
  'araya öteki parti girer': [[0, 1], payi, [0, -1]],
  'iki parti de fazla sayar, ilk sayan önce geri alır': [[0, 1], payi, [1, 1], [0, -1], [1, -1]],
  'iki parti de fazla sayar, son sayan önce geri alır': [[0, 1], payi, [1, 1], [1, -1], [0, -1]],
  '2 fazla birer birer geri alınır': [[0, 2], payi, [0, -1], [0, -1]],
};
type Durum = readonly [op: 12 | 30, elle: number, op10: number, diziler: readonly string[]];
const HEPSI = Object.keys(DIZILER);
const [FAZLA, , , , YERINE, ARAYA] = HEPSI as [string, string, string, string, string, string];
const PAKETLER: Record<string, readonly Durum[]> = {
  'ara adımda, tek parti': [[12, 0, 3, HEPSI.slice(0, 5)]],
  'ara adımda, iki parti': [[12, 0, 3, HEPSI.slice(5)]],
  'ara adımda, parça sayısı değişen dal': [[12, 0, 1, HEPSI.slice(0, 3)]],
  'dalların birleştiği son adımda, tek parti': [[30, 0, 3, HEPSI.slice(0, 3)]],
  'dalların birleştiği son adımda, tek parti, öteki sıralar': [[30, 0, 3, HEPSI.slice(3, 5)]],
  'dalların birleştiği son adımda, iki parti': [[30, 0, 3, HEPSI.slice(5, 7)]],
  'dalların birleştiği son adımda, iki parti, öteki sıralar': [[30, 0, 3, HEPSI.slice(7)]],
  'malzemesi elle verilmişken ara adımda': [[12, 6, 3, HEPSI.slice(0, 3)]],
  'malzemesi elle verilmişken ara adımda, birden çok geri alma': [[12, 6, 3, HEPSI.slice(3, 5)]],
  'malzemesi elle verilmişken son adımda': [[30, 6, 3, [FAZLA, YERINE]]],
  'malzemesi elle verilmişken son adımda, araya giren parti ve hepsi verilen': [[30, 6, 3, [ARAYA]], [30, 18, 3, [FAZLA]]],
};
for (const [n, [paket, durumlar]] of Object.entries(PAKETLER).entries()) describe(`5152 dallı işte geri alınan fazla sayım, ${paket} (gerçek PostgreSQL)`, { timeout: 180_000 }, () => {
  const { kanalSec, kur, dagit, verildi, uyarilar, sayimYaz, basla, bitir, say, stok, toplam } = hataliElleOrtami(`stok_dalli_fazla_geri_${n}`);
  before(() => { kanalSec('terminal'); });
  for (const [hedefOp, elle, op10, diziler] of durumlar) for (const ad of diziler) test(`OP ${hedefOp}, ${elle === 0 ? '' : `elle ${elle} kg, `}${op10 === 3 ? '' : 'parça sayısı değişen dal, '}${ad}`, async () => {
    const k = await kur({ adimlar: rota(op10), adet: 3, stok: '18' });
    if (elle > 0) await verildi(k, String(elle));
    await say(k.id, 3, 0, 5);
    await say(k.id, 3 * op10, 0, 10);
    const partiler = await dagit(k.id, [2, 1]) as [number, number];
    for (const op of [12, 30] as const) {
      const payiSay = async (i: 0 | 1): Promise<void> => {
        await basla(partiler[i], op);
        if (PAY[op][i] > 1) await sayimYaz(partiler[i], PAY[op][i] - 1);
      };
      uyarilar.splice(0);
      await payiSay(0);
      assert.deepEqual(uyarilar.splice(0), []);
      for (const g of op === hedefOp ? DIZILER[ad]! : [payi]) {
        if (g === payi) { await payiSay(1); continue; }
        const once = uyarilar.length;
        await sayimYaz(partiler[g[0]], g[1], g[2] ?? 'saglam');
        assert.ok(uyarilar.length <= once + (g[1] > 0 ? 1 : 0), 'geri alma uyarmaz');
      }
      for (const p of partiler) await bitir(p);
      assert.deepEqual(Object.values(await stok(k.ham)), op === 12 && elle < 18 ? [18 - elle] : [], `OP ${op} sonrası`);
    }
    assert.equal(await toplam(k.ikinci), 12, 'öteki dalın parçası bitti');
  });
});

// Kabul edilen, rework'ten geçen ve birleşen kolda sayılan parça da adımın sayılanıdır: fazlası için geri alınacak yer açmaz.
describe('5152 dallı işte geri alınan fazla sayım, hatalı parça ve birleşen kol (gerçek PostgreSQL)', { timeout: 180_000 }, () => {
  const { kanalSec, kur, dagit, kolAyir, uyarilar, sayimYaz, basla, bitir, say, stok, toplam, hatali, karar, kalaniSay } = hataliElleOrtami('stok_dalli_fazla_geri_kol');
  before(() => { kanalSec('terminal'); });
  for (const durum of ['kabul', 'rework', 'kol'] as const) for (const fazla of [false, true]) test(`${{ kabul: 'hatalı parça kabul edilir', rework: "hatalı parça rework'ten geçer", kol: 'ayrılan kol sayıp birleşir' }[durum]}, ${fazla ? 'fazla sayılır, geri alınır' : 'haklı sayım geri alınır, yeniden sayılır'}`, async () => {
    const k = await kur({ adimlar: rota(3), adet: 3, stok: '18' });
    await say(k.id, 3, 0, 5);
    await say(k.id, 9, 0, 10);
    const kol = durum === 'kol' ? await kolAyir(k.id, 3, 1) : null;
    const [ana, oteki] = kol === null ? await dagit(k.id, [2, 1]) as [number, number] : [k.id, null];
    await basla(ana, 12);
    await sayimYaz(ana, kol === null ? 4 : 5);
    if (kol !== null) await say(kol, 3, 0, 12);
    else {
      const h = await hatali(ana, 1);
      await karar(h, durum === 'rework' ? 'rework' : 'kabul');
      if (durum === 'rework') await kalaniSay(h.kol, 1);
    }
    uyarilar.splice(0);
    await sayimYaz(ana, fazla ? 1 : -1);
    await sayimYaz(ana, fazla ? -1 : 1);
    await bitir(ana);
    if (oteki !== null) await say(oteki, 3, 0, 12);
    assert.deepEqual(Object.values(await stok(k.ham)), [18]);
    uyarilar.splice(0);
    await say(ana, oteki === null ? 3 : 2, 0, 30);
    if (oteki !== null) await say(oteki, 1, 0, 30);
    assert.deepEqual([uyarilar.splice(0), await stok(k.ham), await toplam(k.ikinci)], [[], {}, 12]);
  });
  test('payının biri hurda olmuş parti fazla sağlam yazıp geri alınca stok önceki gibidir', async () => {
    const k = await kur({ adimlar: rota(3), adet: 3, stok: '18' });
    await say(k.id, 3, 0, 5);
    await say(k.id, 9, 0, 10);
    const [a, b] = await dagit(k.id, [2, 1]) as [number, number];
    await basla(b, 12);
    await sayimYaz(b, 2);
    await basla(a, 12);
    await sayimYaz(a, 4);
    await sayimYaz(a, 1, 'hurda');
    uyarilar.splice(0);
    const once = await stok(k.ham);
    await sayimYaz(a, 1);
    assert.equal(uyarilar.splice(0).length, 1, 'parça bulunamadı');
    await sayimYaz(a, -1);
    assert.deepEqual([uyarilar, await stok(k.ham)], [[], once]);
  });
});
