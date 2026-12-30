import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { kolKarariOrtami } from './gecen-karar-kol-ortak.test.ts';

// 5386: hammaddesi tanımsız işte ara adımın parçası stokta görünmez; kolun bekleyenini ve reddedilmişini son adımın ürününde yalnız sayım hesabı bilir.
// Adetler [serbest, bekleyen, kırmızı].
describe('5386 hammaddesi tanımsız işte kolun kararı (gerçek PostgreSQL)', () => {
  const { denge, girisleri, istek, katil, katildigi, katilmis, kolu, o, olur, op10Bitmis, urunu, yurut } = kolKarariOrtami('stok_gecen_kol_izlenmeyen');

  test("K6, K6b: işin kendi bekleyeni ve reddi yokken kolun 3'ü ürüne bekler girer; onay serbest, ret kırmızı yapar", async () => {
    for (const [karar, sonuc] of [['onay', [20, 0, 0]], ['ret', [17, 0, 3]]] as const) {
      const { e, kol: k } = await katilmis({ girdisiz: true }), kim = { e, k };
      await yurut(kim, 'e30+20');
      assert.deepEqual(await urunu(e), [17, 3, 0]);
      await yurut(kim, `k20${karar}`);
      assert.deepEqual(await urunu(e), sonuc, karar);
      await denge();
    }
  });
  test("K7: kolun 3'ü katılmadan önce ya da katıldıktan sonra reddedildi: sonradan sayılan ürünün 3'ü kırmızı girer", async () => {
    for (const once of [true, false]) {
      const e = await op10Bitmis({ girdisiz: true }), k = await kolu(e, 8), kim = { e, k };
      await yurut(kim, `k20bas k20+5 k20?+3${once ? ' k20ret' : ''}`);
      await katil(k, 20);
      await yurut(kim, `${once ? '' : 'k20ret '}e20bas e20+12 e20bit e30bas e30+17`);
      // Önce sağlam sayılır: reddedilmiş parça duruyorken sağlam bekletilmez.
      assert.deepEqual(await urunu(e), [17, 0, 0], String(once));
      await yurut(kim, 'e30+3');
      assert.deepEqual(await urunu(e), [17, 0, 3], String(once));
      assert.deepEqual((await girisleri(e)).map(([q, m]) => [q, m]), [['serbest', 17], ['red', 3]]);
      await denge();
    }
  });
  test("K14: elle birleştirilen partide reddedilmiş 3 parça, işin sonradan saydığı ürünün 3'ünü kırmızı yapar", async () => {
    for (const ayriIlerler of [false, true]) {
      const e = await op10Bitmis({ girdisiz: true, adimlar: 4 }), k = await kolu(e, 8, 40), kim = { e, k };
      const surumu = async (id: number): Promise<number> => (await o().vt.tek<{ s: number }>('SELECT surum AS s FROM uretim_emri WHERE id = $1', [id]))!.s;
      if (ayriIlerler) await olur(istek('yonetici', 'POST', `/adimli-emirler/${String(k.id)}/birlesme-plani`, { birlesmeOpNo: null, surum: await surumu(k.id) }));
      await yurut(kim, 'k20bas k20+5 k20?+3 k20ret k20bit e20bas e20+12 e20bit');
      await olur(istek('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/birlestir`, { kaynakEmirId: k.id, surum: await surumu(e.id), kaynakSurum: await surumu(k.id) }));
      assert.equal(await katildigi(k), e.id);
      await yurut(kim, 'e30bas e30+20 e30bit e40bas e40+20');
      assert.deepEqual(await urunu(e), [17, 0, 3]);
      await denge();
    }
  });
});
