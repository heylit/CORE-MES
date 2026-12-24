import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { fasonOrtami, type FasonIsi } from './elle-payi-fason-ortak.test.ts';
import type { DalAdimi } from './elle-payi-ortak.test.ts';

// 5019 A4: dallı rotada elle verilen malzemeyle üretilip fasona giden parça. Dal A: OP 10 ve fason OP 15; dal B: OP 20; birleşme OP 30. 9 parça.
const ROTA: DalAdimi[] = [
  { op: 10, dal: 'A', oncul: [], ham: '5' }, { op: 15, dal: 'A', oncul: [10] }, { op: 20, dal: 'B', oncul: [], ikinci: '2' }, { op: 30, oncul: [15, 20] },
];
// Dal B önce: dağıtma, sonraki adım başlamışken yapılmadığından fasondan önce iki dal da ancak bu sırayla sayılır.
const DAL_B_ONCE: DalAdimi[] = [{ op: 5, dal: 'B', oncul: [], ikinci: '2' }, ...ROTA.slice(0, 2), { op: 30, oncul: [5, 15] }];

describe('5019 dallı rotada elle verilen malzeme ve fason (gerçek PostgreSQL)', () => {
  const t = fasonOrtami('stok_dalli_bolme_fason');
  const { verildi, say, dagit, isKur, adimi, gidis, eskiGidis, donusYazildi, tamamla, firmada, elleKalan, denkMi, istasyonaAl } = t;
  const kurVeVer = async (elle: string, adimlar = ROTA): Promise<FasonIsi> => {
    const x = await isKur({ adimlar, fasonOp: 15 });
    if (elle !== '0') await verildi(x.k, elle);
    return x;
  };
  const bitti = async (x: FasonIsi): Promise<void> => { await denkMi(x.k); await denkMi(x.k, 0, x.k.ikinci); };

  for (const kanal of ['ret', 'terminal'] as const) describe(`sayım kanalı: ${kanal}`, () => {
    t.kanaliAyarla(kanal);
    for (const elle of ['0', '45', '10', '7', '0.5']) for (const eski of elle === '10' || elle === '45' ? [false, true] : [false]) test(
      `K1, K2, A1: elle ${elle} kg, ${eski ? 'düzeltmeden önceki' : 'yeni'} gidiş; dokuz parça gider, dokuz döner, artık kalmaz`, async () => {
        const x = await kurVeVer(elle);
        await say(x.k.id, 9, 0, 10); await say(x.k.id, 9, 0, 20);
        const eksik = await (eski ? eskiGidis : gidis)(x, 9);
        if (!eski) assert.deepEqual([eksik, await firmada(x), await elleKalan(x)], [0, [[10, 45]], 0]);
        await donusYazildi(x, 9);
        assert.deepEqual([await firmada(x), await tamamla(x)], [[], 200]);
        await istasyonaAl(x);
        await say(x.k.id, 9);
        await bitti(x);
      });

    for (const elle of ['10', '45']) for (const [ad, rota, sayilan] of [['hiç sayılmadan', ROTA, []], ['OP 10 sayılınca', ROTA, [10]], ['iki dal sayılınca', DAL_B_ONCE, [5, 10]]] as const) test(
      `bölünmüş iş, elle ${elle} kg; ${ad} dağıtılır, iki parti de tam döner`, async () => {
        const x = await kurVeVer(elle, [...rota]);
        for (const op of sayilan) await say(x.k.id, 9, 0, op);
        const partiler = (await dagit(x.k.id, [5, 4])).map((id, i) => ({ id, adet: [5, 4][i]! }));
        for (const p of partiler) {
          for (const { op } of rota) if (op !== 15 && op !== 30 && !(sayilan as readonly number[]).includes(op)) await say(p.id, p.adet, 0, op);
          const y = { ...x, isEmriId: await adimi(p.id, 15) };
          assert.equal(await gidis(y, p.adet), 0);
          await donusYazildi(y, p.adet);
          assert.deepEqual([await firmada(y), await tamamla(y)], [[], 200]);
        }
        await istasyonaAl(x);
        for (const p of partiler) await say(p.id, p.adet, 0, 30);
        await bitti(x);
      });
  });
});
