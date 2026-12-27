import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import type { Dizi } from './elle-payi-ortak.test.ts';
import { hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';

// 5247 T6: yapılan iş geri alınınca her parça, alındığı işe ve yere döner (K10, K22, K23); kalanı yeniden yazılan yarım geri alma da öyle.
const ROTALAR = {
  düz: [{ op: 10, ham: '5' }, { op: 20 }, { op: 30 }],
  öncüllü: [{ op: 10, oncul: [], ham: '5' }, { op: 20, oncul: [10] }, { op: 30, oncul: [20] }],
};
describe('5247 parçanın sahibi: geri alma (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const t = hataliElleOrtami('stok_pay_geri');
  // Terminalde eksik sayımı durdurmaz, eksiye yazılır.
  before(() => t.kanalSec('terminal'));
  // İşin payları: hangi adımdan çıkmış parça, kaç kg.
  const paylar = async (k: Dizi, ad: Record<number, string>): Promise<string[]> => (await t.o().sahip.sorgu<{ e: number; op: string; m: number }>(
    `SELECT p.uretim_emri_id AS e, split_part(s.kaynak_adim, '-o', 2) AS op, sum(p.miktar)::float8 AS m FROM stok_pay p JOIN recete_rota_statu s ON s.id = p.statu_id WHERE p.malzeme_id = $1 GROUP BY 1, 2 ORDER BY 1, 2`, [k.ham]))
    .map((x) => `${ad[x.e] ?? String(x.e)} OP${x.op} ${String(x.m)}`);
  const acik = async (k: Dizi): Promise<void> => assert.equal((await t.o().sahip.sorgu('SELECT 1 FROM stok_pay_acilis WHERE malzeme_id = $1 AND kapanis IS NULL', [k.ham])).length, 1, 'kayıt açık');

  for (const [rota, adimlar] of Object.entries(ROTALAR)) {
    const kollu = async () => {
      const k = await t.kur({ adimlar, adet: 9, stok: '60' });
      await t.say(k.id, 9);
      const kol = await t.kolAyir(k.id, 2, 4);
      const bak = () => paylar(k, { [k.id]: 'üst', [kol]: 'kol' });
      return { k, kol, bak };
    };
    test(`K10, ${rota}: üstün fazla sayımı geri alınınca kolun parçası kolda kalır, kol sayınca kendininkini kullanır`, async () => {
      const { k, kol, bak } = await kollu();
      assert.deepEqual(await bak(), ['üst OP10 25', 'kol OP10 20']);
      await t.basla(k.id);
      await t.sayimYaz(k.id, 4);
      for (const [adet, beklenen] of [[1, ['üst OP10 -5', 'üst OP20 30']], [1, ['üst OP10 -10', 'üst OP20 35']], [-1, ['üst OP10 -5', 'üst OP20 30']], [-1, ['üst OP20 25']]] as const) {
        await t.sayimYaz(k.id, adet);
        assert.deepEqual(await bak(), [...beklenen, 'kol OP10 20']);
      }
      await t.sayimYaz(k.id, -4);
      assert.deepEqual(await bak(), ['üst OP10 20', 'üst OP20 5', 'kol OP10 20']);
      await t.say(kol, 4);
      assert.deepEqual((await bak())[0], 'üst OP10 20');
      await acik(k);
      assert.equal(t.uyarilar.splice(0).length, 2);
    });
    test(`K22, ${rota}: üç parçalık fazla yarım yarım geri alınır, arada bir daha sayılır`, async () => {
      const { k, bak } = await kollu();
      await t.basla(k.id);
      await t.sayimYaz(k.id, 4);
      for (const [adet, beklenen] of [[3, ['üst OP10 -15', 'üst OP20 40']], [-1, ['üst OP10 -10', 'üst OP20 35']], [-2, ['üst OP20 25']], [1, ['üst OP10 -5', 'üst OP20 30']], [-1, ['üst OP20 25']]] as const) {
        await t.sayimYaz(k.id, adet);
        assert.deepEqual(await bak(), [...beklenen, 'kol OP10 20']);
      }
      await acik(k);
      assert.equal(t.uyarilar.splice(0).length, 2);
    });
  }
});
