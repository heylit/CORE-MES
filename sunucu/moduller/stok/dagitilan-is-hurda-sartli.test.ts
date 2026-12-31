// 5731: partisinin payını aşan hurda ham maddeden düşer; işin bütün partileri bitince ham madde yerine döner, hurda kardeşte kalan parçadan düşer.
// Kalan parça şartlı kabul edilmişse de. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { kilitlenmedeYinele } from '#cekirdek/kilitlenme.ts';
import { emirBitir, operatorTerminaliyle } from '../uretim-emirleri/disari.ts';
import { dagitilanIsOrtami } from './dagitilan-is-ortak.test.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';

const BOS = [0, 0, 0, 0];
describe('5731 dağıtılmış işte payı aşan hurda ve şartlı parça (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const t = dagitilanIsOrtami('dagitilan_hurda_sartli'), akis = { lotlu: true as const };
  const { araCevir, ayrilanlar, bitirBekleyerek, defter, halde, kabulluKur, kur, say, urunToplami, yurut } = t;
  const bitir = async (l: readonly Emir[], ...opler: number[]): Promise<void> => { for (const x of l) for (const op of opler.length === 0 ? [20, 30] : opler) await bitirBekleyerek(x, op); };
  // [ürün, OP 10, ham madde serbesti, OP 10'da ayrılan].
  const durum = async (l: readonly Emir[]): Promise<unknown[]> => [await urunToplami(l), await halde(10), (await halde(null))[0], (await ayrilanlar(l)).reduce((x, y) => x + y, 0)];
  // İkinci parti OP 20'yi sayıp h hurda yazar, sonra ilk parti sayar.
  const sayimlar = async (p: readonly Emir[], a: number, b: number, h = 2): Promise<void> => {
    await say(p[1]!, 20, b);
    if (h > 0) await yurut(p[1]!, `20h${String(h)}`);
    await say(p[0]!, 20, a);
    for (const [x, n] of [[p[1]!, b], [p[0]!, a]] as const) await say(x, 30, n);
  };
  test('K1, K4: partiler bitince hurda şartlı parçadan düşer, ham madde döner', async () => {
    for (const [a, b, arada, urun] of [[10, 23, 3, [26, 7, 0, 0]], [8, 25, 3, [24, 9, 0, 0]], [7, 26, 3, [24, 9, 0, 0]]] as const) {
      const { e, p } = await kabulluKur([10, 16], { ...akis, sartli: 9 }), l = [e, ...p];
      await sayimlar(p, a, b);
      assert.equal((await halde(null))[0], arada, 'partiler bitene kadar hurda ham maddededir');
      await bitir([p[0]!]);
      assert.equal((await halde(null))[0], arada, 'süren parti varken takas yapılmaz');
      await bitir([p[1]!]);
      assert.deepEqual(await durum(l), [urun, BOS, 5, 0], `${String(a)} ve ${String(b)}`);
      await defter();
    }
  });
  test('K2: akış kapalıyken, onayda ve rette sonuç değişmez', async () => {
    await t.ayarla('stok.uretim-lotu-akisi', null);
    const { p } = await kabulluKur([10, 16], { sartli: 9 });
    await sayimlar(p, 10, 23);
    await bitir(p);
    assert.deepEqual([await halde(10), (await halde(null))[0]], [BOS, 5]);
    for (const [karar, a, b, urun, op10] of [['10onay', 10, 23, [33, 0, 0, 0], BOS], ['10ret', 10, 14, [24, 0, 0, 0], [0, 0, 9, 0]]] as const) {
      const { e, p: q } = await kur([10, 16], akis);
      await yurut(e, karar);
      await sayimlar(q, a, b);
      await bitir(q);
      assert.deepEqual(await durum([e, ...q]), [urun, op10, 5, 0], karar);
    }
  });
  test('K3: önce serbest, sonra şartlı düşer', async () => {
    const { e, p } = await kabulluKur([10, 16], { ...akis, sartli: 9 });
    await sayimlar(p, 9, 23);
    assert.deepEqual(await halde(10), [1, 0, 0, 2]);
    await bitir(p);
    assert.deepEqual(await durum([e, ...p]), [[25, 7, 0, 0], [0, 0, 0, 1], 5, 0]);
  });
  test('K5: yeniden açılan partide duran şartlı sayılır, ham madde yeniden çekilmez; ikinci bitişte takas yinelenmez', async () => {
    const { e, p } = await kabulluKur([10, 16], { ...akis, sartli: 9 }), l = [e, ...p], geriAc = async (): Promise<void> => {
      for (const op of [30, 20]) await t.olur(t.istek('yonetici', 'POST', `/adimli-emirler/${String(p[0]!.id)}/is-emirleri/${String(await t.isEmriNo(p[0]!.id, op))}/bitisi-geri-al`, { neden: 'ORN neden' }));
    };
    await sayimlar(p, 8, 23);
    await bitir(p);
    const biten = [[24, 7, 0, 0], [0, 0, 0, 2], 5, 0];
    assert.deepEqual(await durum(l), biten);
    await geriAc();
    assert.deepEqual((await durum(l)).slice(0, 3), biten.slice(0, 3));
    await bitir([p[0]!]);
    assert.deepEqual(await durum(l), biten);
    await geriAc();
    for (const op of [20, 30]) await say(p[0]!, op, 2);
    await bitir([p[0]!]);
    assert.deepEqual(await durum(l), [[24, 9, 0, 0], BOS, 5, 0]);
    await defter();
  });
  test('K6: yola çıkan ya da arada sayılmış yerdeki şartlı alınmaz', async () => {
    const sartlisi = async (): Promise<number> => (await t.o().vt.tek<{ partiId: number }>("SELECT parti_id::int AS \"partiId\" FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id = $2 AND kalite_durumu = 'sartli' AND miktar > 0", [t.yer.hm, t.statu.get(10)]))!.partiId;
    for (const [durumu, son] of [['yolda', [3, 2]], ['taşınmış', [5, 0]], ['taşındığı yer sayılmış', [3, 2]]] as const) {
      const { e, p } = await kabulluKur([10, 16], { ...akis, sartli: 9 });
      await sayimlar(p, 10, 23);
      const g = await t.gonder({ ...e, id: p[1]!.id }, 2, { partiId: await sartlisi(), kaliteDurumu: 'sartli', kaynak: { istasyonId: t.yer.freze.id }, hedef: { istasyonId: t.yer.kalite.id } });
      if (durumu !== 'yolda') await t.alindi(g, 2);
      if (durumu === 'taşındığı yer sayılmış') await t.o().sahip.sorgu('UPDATE stok_konum SET son_sayim = now() WHERE id = $1', [t.yer.kalite.konum]);
      await bitir(p);
      const kalan = (await t.o().vt.tek<{ m: number }>("SELECT COALESCE(sum(miktar), 0)::float AS m FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id = $2 AND kalite_durumu = 'sartli'", [t.yer.hm, t.statu.get(10)]))!.m;
      assert.deepEqual([(await halde(null))[0], kalan], son, durumu);
    }
  });
  test('K7: şartlı hurdadan azsa kalan kadar düşer', async () => {
    const { e, p } = await kabulluKur([10, 16], { ...akis, sartli: 9 });
    await sayimlar(p, 10, 24);
    await bitir(p);
    assert.deepEqual(await durum([e, ...p]), [[26, 8, 0, 0], BOS, 4, 0]);
  });
  test('K8: takastan sonra azaltılan hurda düştüğü hâle döner', async () => {
    for (const sartli of [9, 0]) {
      const { e, p } = await kabulluKur([10, 16], { ...akis, sartli, serbest: 9 - sartli });
      await sayimlar(p, 10, 23);
      await bitir(p);
      const { id } = (await t.o().vt.tek<{ id: number }>("SELECT max(id)::int AS id FROM uretim_sayimi WHERE emir_id = $1 AND tur::text = 'hurda'", [p[1]!.id]))!;
      await t.olur(t.istek('yonetici', 'POST', `/adimli-emirler/${String(p[1]!.id)}/elle-duzeltme`, { sayimId: id, adet: 1, hurdaNedeniId: null, neden: 'ORN düzeltme' }));
      assert.deepEqual(await durum([e, ...p]), sartli === 9 ? [[26, 7, 0, 0], [0, 0, 0, 1], 5, 1] : [[33, 0, 0, 0], [1, 0, 0, 0], 5, 1]);
    }
  });
  test('K10: hurda iki partide de var, bitiş sırası sonucu değiştirmez', async () => {
    for (const ters of [false, true]) {
      const { e, p } = await kabulluKur([10, 16], { ...akis, sartli: 9 });
      for (const [i, n] of [[1, 23], [0, 10]] as const) { await say(p[i]!, 20, n); await yurut(p[i]!, '20h1'); }
      for (const [i, n] of [[1, 23], [0, 10]] as const) await say(p[i]!, 30, n);
      await bitir(ters ? [...p].reverse() : p);
      assert.deepEqual(await durum([e, ...p]), [[26, 7, 0, 0], BOS, 5, 0]);
    }
  });
  test('K11: hurda şartlı kabulden önce yazılmış', async () => {
    for (const olaylar of [['ret', 'hurda'], ['hurda', 'ret']]) {
      const { e, p } = await kur([10, 16], akis);
      await say(p[1]!, 20, 16);
      for (const o of olaylar) await (o === 'ret' ? yurut(e, '10ret') : yurut(p[1]!, '20h2'));
      await araCevir(e, 10, 'sartli', 9, 'red');
      for (const [i, op, n] of [[1, 20, 7], [0, 20, 10], [1, 30, 23], [0, 30, 10]] as const) await say(p[i]!, op, n);
      await bitir(p);
      assert.deepEqual(await durum([e, ...p]), [[26, 7, 0, 0], BOS, 5, 0], olaylar.join());
    }
  });
  test('K12: hurdadan çok kalan şartlı yerinde ve şartlı durur', async () => {
    const { e, p } = await kabulluKur([10, 16], { ...akis, sartli: 9 });
    await sayimlar(p, 10, 22);
    assert.equal((await halde(null))[0], 3);
    await bitir(p);
    assert.deepEqual(await durum([e, ...p]), [[26, 6, 0, 0], [0, 0, 0, 1], 5, 0]);
  });
  test('K13: kırmızı parçaya ve başka işin şartlısına dokunulmaz', async () => {
    const { e, p } = await kabulluKur([10, 16], { ...akis, sartli: 9 });
    await say(p[1]!, 20, 22);
    await yurut(p[1]!, '20h1');
    assert.equal(await araCevir(e, 10, 'red', 1), 1);
    for (const [i, op, n] of [[0, 20, 9], [1, 30, 22], [0, 30, 9]] as const) await say(p[i]!, op, n);
    assert.deepEqual([await halde(10), (await halde(null))[0]], [[0, 0, 1, 3], 4]);
    await bitir(p);
    assert.deepEqual([await halde(10), (await halde(null))[0]], [[0, 0, 1, 2], 5]);
    const { p: q } = await kabulluKur([10, 16], { ...akis, sartli: 9 }), baska = await t.ac({ ...akis, baslat: 10, ortak: q[0]! });
    await yurut(baska, '10+20');
    assert.equal(await araCevir(baska, 10, 'sartli', 5), 5);
    await sayimlar(q, 10, 24, 1);
    assert.deepEqual([await halde(10), (await halde(null))[0]], [[15, 0, 0, 6], 24]);
    await bitir(q);
    assert.deepEqual([await halde(10), (await halde(null))[0]], [[15, 0, 0, 5], 25], 'işin 1 şartlısı düşer, öteki işin 5 şartlısı durur');
  });
  test('bilinen sınır 5737: payından fazla sayan partinin hurdası sayılmış sağlamdan düşer, karar türünden bağımsız', async () => {
    for (const karar of ['sartli', 'serbest'] as const) {
      const { e, p } = await kabulluKur([10, 16], { ...akis, sartli: karar === 'sartli' ? 9 : 0, serbest: karar === 'serbest' ? 9 : 0 });
      await say(p[1]!, 20, 17); await say(p[0]!, 20, 8); await yurut(p[1]!, '20h1'); await say(p[0]!, 20, 5); await yurut(p[0]!, '20h2'); await say(p[1]!, 20, 1); await yurut(p[1]!, '20h1');
      for (const [i, n] of [[1, 18], [0, 13]] as const) await say(p[i]!, 30, n);
      await bitir(p);
      const [iyi, sartli, kalan] = karar === 'sartli' ? [25, 5, [0, 0, 0, 1]] : [30, 0, [1, 0, 0, 0]];
      assert.deepEqual([...await durum([e, ...p]), await halde(20)], [[iyi, sartli, 0, 1], kalan, 5, 0, [-1, 0, 0, 0]]);
    }
  });
  test('iki parti aynı anda biter', async () => {
    const { e, p } = await kabulluKur([10, 16], { ...akis, sartli: 9 });
    await sayimlar(p, 10, 23);
    await bitir(p, 20);
    const kisi = await t.kisi('operator');
    await Promise.all(p.map(async (x) => { const isEmri = await t.isEmriNo(x.id, 30); return kilitlenmedeYinele(t.o().vt, (db) => operatorTerminaliyle(db, () => emirBitir(db, kisi, x.id, undefined, undefined, isEmri))); }));
    assert.deepEqual(await durum([e, ...p]), [[26, 7, 0, 0], BOS, 5, 0]);
  });
});
