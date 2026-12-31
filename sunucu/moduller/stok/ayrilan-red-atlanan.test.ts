// 5736: önceki operasyonu sayılmadan ayrılıp reddedilen parça, o operasyon sayılınca kırmızıya alınır. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { atlananOrtami } from './ayrilan-red-atlanan-ortak.test.ts';

const BOS = [0, 0, 0, 0];
describe('5736 atlanan operasyondan sonra ayrılıp reddedilen parça (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const t = atlananOrtami('ayrilan_red_atlanan'), { atlananBasla: basla, araCevir, ayrili, eksiYok, halde, sira, urunToplami } = t;
  for (const lotlu of [false, true]) {
    const ad = lotlu ? 'akış açık' : 'akış kapalı';
    // Dizinin sonunda: OP 20 hâli, ürün; ayrılan ve eksi satır kalmaz.
    const bitti = async (olaylar: string, op20: readonly number[], urun: readonly number[], g: Parameters<typeof basla>[2] = {}): Promise<string[]> => {
      const { p } = await basla(lotlu, [], g), uyarilar = await sira(p, olaylar);
      assert.deepEqual([await halde(20), await urunToplami(p), await ayrili(p, 20)], [op20, urun, 0], olaylar);
      await eksiYok();
      return uyarilar;
    };
    test(`${ad}, K1, K4: ret, sonra OP 20 sayılır`, async () => {
      const { p } = await basla(lotlu);
      assert.match((await sira(p, 'a30A1 a1R a20+35')).join(), /1 adet kadarı .* bulunamadı/);
      assert.deepEqual([await halde(10), await halde(20)], [BOS, [34, 0, 1, 0]]);
      await t.adimaSay(p[0]!, 30, 34);
      assert.deepEqual([await halde(20), await urunToplami(p), await ayrili(p, 20)], [[0, 0, 1, 0], [34, 0, 0, 0], 0]);
      await bitti('a30A1 a30A2 a1R a2R a20+35 a30+32', [0, 0, 3, 0], [32, 0, 0, 0]);
    });
    test(`${ad}, K2: OP 20 parça parça sayılırken sağlam durmaz`, async () => {
      const { p } = await basla(lotlu);
      await sira(p, 'a30A2 a1R a20+5');
      assert.deepEqual(await halde(20), [5, 0, 0, 0]);
      for (const [op20, op30, kalan] of [[0, 5, 0], [10, 10, 0], [18, 17, 1]] as const) {
        if (op20 > 0) await t.adimaSay(p[0]!, 20, op20);
        assert.equal(await t.adimaSay(p[0]!, 30, op30), null);
        assert.deepEqual(await halde(20), [kalan, 0, 0, 0]);
      }
      await t.adimaSay(p[0]!, 20, 2);
      await t.adimaSay(p[0]!, 30, 1);
      assert.deepEqual([await halde(20), await urunToplami(p)], [[0, 0, 2, 0], [33, 0, 0, 0]]);
      await eksiYok();
    });
    test(`${ad}, K5: OP 20 kararını bekler, onaylanınca kırmızıya alınır`, async () => {
      await bitti('a30A1 a1R a20?35 a20onay a30+34', [0, 0, 1, 0], [34, 0, 0, 0]);
    });
    test(`${ad}, K6: ret OP 20'den sonra gelir`, async () => {
      for (const olaylar of ['a30A1 a20+35 a1R a30+34', 'a30A1 a20+35 a30+34 a1R']) assert.deepEqual((await bitti(olaylar, [0, 0, 1, 0], [34, 0, 0, 0])).join(''), '', olaylar);
    });
    test(`${ad}, K7, K8: OP 20 azaltılır ya da eksik sayılır`, async () => {
      const sonuclar: unknown[] = [];
      for (const olaylar of ['a30A2 a1R a20+35 a20-5', 'a20+35 a30A2 a1R a20-5']) { await sira((await basla(lotlu)).p, olaylar); sonuclar.push([await halde(10), await halde(20)]); }
      assert.deepEqual(sonuclar, [[[5, 0, 0, 0], [28, 0, 2, 0]], [[5, 0, 0, 0], [28, 0, 2, 0]]], 'olağan sıradakiyle aynı');
      const { p } = await basla(lotlu);
      await sira(p, 'a30A1 a1R a20+34 a30+34');
      assert.deepEqual([await halde(10), await halde(20)], [[1, 0, 0, 0], BOS]);
      await t.adimaSay(p[0]!, 20, 1);
      assert.deepEqual([await halde(10), await halde(20)], [BOS, [0, 0, 1, 0]]);
    });
    test(`${ad}, K13: OP 20'nin ilk parçası da reddedilmiş`, async () => {
      const sonuclar: unknown[] = [];
      for (const olaylar of ['a30A1 a1R a20?2 a20ret a20+33', 'a20?2 a20ret a20+33 a30A1 a1R']) {
        const { p } = await basla(lotlu);
        await sira(p, olaylar);
        assert.deepEqual(await halde(20), [32, 0, 3, 0], olaylar);
        await t.adimaSay(p[0]!, 30, 32);
        sonuclar.push([await halde(20), await urunToplami(p)]);
      }
      assert.deepEqual(sonuclar[0], sonuclar[1], 'olağan sıradakiyle aynı');
    });
    test(`${ad}, K15: kırmızıya alınan parça sonradan kabul edilir`, async () => {
      const { p } = await basla(lotlu);
      await sira(p, 'a30A1 a1R a20+30');
      await t.adimaSay(p[0]!, 20, 5);
      assert.equal(await araCevir(p[0]!, 20, 'serbest', 1, 'red'), 1);
      await t.adimaSay(p[0]!, 30, 10);
      assert.deepEqual(await halde(20), [25, 0, 0, 0], 'yeniden kırmızı olmaz');
    });
    test(`${ad}, K16: yanında kabul edilen ya da yeniden işlenen parça`, async () => {
      for (const olaylar of ['a30A1 a30A1 a1R a2K a20+35 a30+33', 'a30A1 a30A1 a1R a20+35 a2K a30+33']) {
        await sira((await basla(lotlu)).p, olaylar);
        assert.deepEqual([await halde(10), await halde(20)], [BOS, [0, 0, 1, 0]], olaylar);
        await t.defter();
      }
      for (const olaylar of ['a30A1 a30A1 a1R a2W a20+35 a30+33', 'a30A1 a30A1 a1R a20+35 a2W a30+33']) {
        const { p } = await basla(lotlu);
        await sira(p, olaylar);
        assert.deepEqual(await halde(20), [1, 0, 1, 0], 'yeniden işlenecek parça serbesttir');
      }
    });
    test(`${ad}, K9: kararını bekleyen parçanın yerine kırmızı yapılmaz`, async () => {
      const { p } = await basla(lotlu);
      await sira(p, 'a30A1 a30A2 a1R a20+35 a30+32');
      const [serbest, bekleyen, red] = await halde(20);
      assert.deepEqual([serbest! + bekleyen!, red], [2, 1]);
    });
    test(`${ad}: ret bir kez, sayım aştığı kadar yazılır`, async () => {
      const { p } = await basla(lotlu);
      await sira(p, 'a30A1 a30A1 a30A1 a1R a2R a3R a20+33');
      assert.deepEqual(await halde(20), [32, 0, 1, 0]);
      await sira(p, 'a20+1');
      assert.deepEqual(await halde(20), [32, 0, 2, 0], 'önceki kırmızı ikinci kez sayılmaz');
      await sira(p, 'a20+1');
      assert.deepEqual(await halde(20), [32, 0, 3, 0]);
    });
    test(`${ad}: hepsi ilk parça kararını bekliyorken onaylanır`, async () => {
      const { p } = await basla(lotlu);
      await sira(p, 'a30A1 a1R a20?35');
      assert.deepEqual(await halde(20), [0, 35, 0, 0]);
      await sira(p, 'a20onay');
      assert.deepEqual(await halde(20), [34, 0, 1, 0]);
    });
    test(`${ad}: kendi parçasından reddedilen, atlanan reddin yerine sayılmaz`, async () => {
      const { p } = await basla(lotlu);
      await sira(p, 'a20+1 a30A1 a1R a30A1 a2R a20+33');
      assert.deepEqual(await halde(20), [33, 0, 1, 0]);
      await sira(p, 'a20+1');
      assert.deepEqual(await halde(20), [33, 0, 2, 0]);
    });
    test(`${ad}, K17: OP 20'de ve OP 30'da hurda`, async () => {
      await bitti('a30A1 a1R a20+33 a20h2 a30+32', [0, 0, 1, 0], [32, 0, 0, 0]);
      await bitti('a30A1 a1R a20+35 a30+20 a30h1 a30+13', [0, 0, 1, 0], [33, 0, 0, 0]);
      await bitti('a30A1 a1R a20+30 a30+20 a30h1 a20+5 a30+13', [0, 0, 1, 0], [33, 0, 0, 0]);
    });
    test(`${ad}: şartlı kabul edilmiş parça da sayılır, serbest yetmezse kırmızıya alınır (Risk E1)`, async () => {
      const { p } = await basla(lotlu);
      assert.equal(await araCevir(p[0]!, 10, 'sartli', 9), 9);
      await sira(p, 'a30A2 a20+28 a20+7 a30+33 a1R');
      assert.deepEqual([await halde(20), (await urunToplami(p)).reduce((x, y) => x + y, 0)], [[0, 0, 2, 0], 33]);
      await eksiYok();
    });
  }
});
