import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { bolumunTesti } from './bolum-ortak.test.ts';
import type { DalAdimi } from './elle-payi-ortak.test.ts';
import { hurdaAzaltmaOrtami } from './hurda-sonra-azaltma-ortak.test.ts';

// Elle malzemeli işte aynı sayıya hangi sırayla varıldığı stoğu değiştirmez. Parça başına 5 kg, iş 3 parça, stok 25 kg. Her sıra, aynı kurulumlu ikinci
// bir işin düz sayımıyla karşılaştırılır. Sayımlar "A+1 A+1h B-1" gibi yazılır: parti, adet, h hurda; her partinin ilk sağlamını başlatma sayar.
const dalli: DalAdimi[] = [{ op: 10, dal: 'A', oncul: [], ham: '5' }, { op: 30, dal: 'B', oncul: [], ikinci: '2' }, { op: 50, oncul: [10, 30] }];
const duz: DalAdimi[] = [{ op: 10, ham: '5', oncul: [] }, { op: 20, oncul: [10] }, { op: 30, oncul: [20], ikinci: '2' }];
type Is = readonly [rota: 'düz' | 'dallı', op: number, elle: string, partiler: readonly number[]];
type Sira = readonly [ne: string, sira: string, dogrusu: string, yalnizTerminal?: true];
const TEK: readonly Sira[] = [
  ['hurdadan sonra sağlam azalır', 'A+2 A+1h A-1', 'A+1 A+1h'],
  ['hepsi geri alınıp yeniden sayılır', 'A+2 A-3 A+3', 'A+2'],
  ['fazla sağlam yazılıp hurda geri alınır', 'A+1 A+1h A+1 A-1h', 'A+2', true],
];
const PARTILI: readonly Sira[] = [
  ['hurda yazılıp her şey geri alınır, yeniden sayılır', 'A+1h A-1 A-1h A+1', ''],
  ['üç partinin düzeltmesi iç içedir', 'C-1 A+1h B+1 A-1 B-1 C+1', 'A-1 A+1h', true],
];
const ISLER: readonly (readonly [Is, readonly Sira[]])[] = [
  [['düz', 20, '5', [3]], TEK], [['düz', 30, '3', [3]], TEK], [['dallı', 50, '5', [3]], TEK],
  [['düz', 30, '3', [2, 1]], PARTILI.slice(0, 1)], [['düz', 20, '5', [1, 1, 1]], PARTILI], [['düz', 30, '5', [1, 1, 1]], PARTILI], [['dallı', 50, '3', [1, 1, 1]], PARTILI],
];
const BOLUMLER: readonly (readonly [ad: string, isler: typeof ISLER])[] = [
  ['düz, bölünmemiş', ISLER.filter(([[rota, , , p]]) => rota === 'düz' && p.length === 1)],
  ['düz, partili, OP 20', ISLER.filter(([[rota, op, , p]]) => rota === 'düz' && op === 20 && p.length > 1)],
  ['düz, partili, OP 30', ISLER.filter(([[rota, op, , p]]) => rota === 'düz' && op === 30 && p.length > 1)],
  ['dallı, bölünmemiş', ISLER.filter(([[rota, , , p]]) => rota === 'dallı' && p.length === 1)],
  ['dallı, partili', ISLER.filter(([[rota, , , p]]) => rota === 'dallı' && p.length > 1)],
];
for (const kanal of ['terminal', 'ret'] as const) for (const [no, [ad, isler]] of BOLUMLER.entries()) for (const bolum of [0, 1]) describe(`elle malzemeli işte sayım sırası, ${ad}, ${kanal} kanalı (gerçek PostgreSQL), ${bolum + 1}. bölüm`, { timeout: 180_000 }, () => {
  const test = bolumunTesti(bolum, 2);
  const { kanalSec, kur, dagit, verildi, uyarilar, sayimYaz, basla, say, hal } = hurdaAzaltmaOrtami(`stok_fazla_sayim_sirasi_${kanal}_${String(no)}_${bolum}`);
  const ac = async ([rota, op, elle, partiler]: Is) => {
    kanalSec(kanal);
    const adimlar = rota === 'düz' ? duz : dalli;
    const k = await kur({ adimlar, adet: 3, stok: '25' });
    await verildi(k, elle);
    const isler = partiler.length === 1 ? [k.id] : await dagit(k.id, [...partiler]);
    for (const a of adimlar) if (a.op < op) for (const [i, id] of isler.entries()) await say(id, partiler[i]!, 0, a.op);
    for (const id of isler) await basla(id, op);
    const yaz = async (sira: string): Promise<string[]> => {
      for (const x of sira.split(' ').filter((y) => y !== '')) {
        const [, parti, adet, hurda] = /^([ABC])([+-]\d)(h?)$/u.exec(x)!;
        uyarilar.splice(0);
        await sayimYaz(isler['ABC'.indexOf(parti!)]!, Number(adet), hurda === 'h' ? 'hurda' : 'saglam');
      }
      return hal(k);
    };
    return { yaz };
  };
  for (const [is, siralar] of isler) for (const [ne, sira, dogrusu, yalnizTerminal] of siralar) {
    if (yalnizTerminal === true && kanal === 'ret') continue;
    test(`${is[0]} OP ${String(is[1])}, ${is[2]} kg elle, ${is[3].join(' + ')} parça: ${ne}`, async () => {
      const dogru = await (await ac(is)).yaz(dogrusu);
      const { yaz } = await ac(is);
      assert.deepEqual([await yaz(sira), uyarilar.splice(0)], [dogru, []]);
    });
  }
  if (ad !== 'düz, partili, OP 20') return;
  // Partinin tek parçası hurda olmuştur; bir sağlam daha yazmak baştan yazılan fazla sağlam gibi karşılanır.
  test('hurdası yazılıp sağlamı geri alınan partiye bir sağlam daha: elle girişte durur, terminalde eksiyle yazılır', async () => {
    const { yaz } = await ac(['düz', 20, '5', [1, 1, 1]]);
    await yaz('A+1h A-1');
    if (kanal === 'ret') await assert.rejects(yaz('A+1'), /5 eksik/u);
    else { await yaz('A+1'); assert.match(uyarilar.splice(0).join(' '), /5 eksik/u); }
  });
});
