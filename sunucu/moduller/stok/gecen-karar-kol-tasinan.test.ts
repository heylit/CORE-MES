import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { kolKarariOrtami } from './gecen-karar-kol-ortak.test.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';

// 5386: işi yazılmadan taşınmış bekleyeni, kararı verilen iş varılan yerde arar. Aynı lottan üretip kolunun parçasını kendi kullanmış başka işin orada
// kaybı yoktur: payı koluyla birlikte okunmazsa taşınan parça onun sanılır ve karar hiçbir şey bulamaz.
describe('5386 kollu işin yanında işi yazılmadan taşınmış bekleyen (gerçek PostgreSQL)', () => {
  const { alindi, adimiBitir, denge, emirAc, gecir, gonder, katil, kararVer, kolu, makineEkle, op10Bitmis, statu, yanYana, yer, yerdeki, yurut } = kolKarariOrtami('stok_gecen_kol_tasinan');
  // e'nin lotundan 6 parçayla OP 20'nin istasyonuna gelmiş ikinci iş.
  const ikinci = async (e: Emir): Promise<Emir> => {
    const x = await emirAc(6, { ist: { ...e.ist, makine: await makineEkle(e.ist.id) }, parti: e.parti });
    await yurut({ x }, 'x10bas x10+6');
    await adimiBitir(x, 10);
    await gecir(x, 6);
    return x;
  };
  // Kol 3 bekleyen sayıp işe katılır; iş kendi sağlam 3'ünü sayar, OP 30'da 6'sını da kullanır.
  const kolununkiniKullan = async (e: Emir): Promise<void> => {
    const k = await kolu(e, 3);
    await yanYana(k, 20);
    await yurut({ k }, 'k20?+3');
    await katil(k, 20);
    await yanYana(e, 20);
    await yurut({ e }, 'e20+3 e20bit');
    await yanYana(e, 30);
    await yurut({ e }, 'e30+6');
  };
  const isizTasi = async (e: Emir): Promise<void> => {
    assert.deepEqual(await yerdeki([yer.freze.konum], 20), [0, 3, 0]);
    await alindi(await gonder(e, 3, { statuId: statu.get(20)!, kaliteDurumu: 'karar_bekliyor', uretimEmriId: null, kaynak: { istasyonId: yer.freze.id }, hedef: { istasyonId: yer.depo.id } }), 3);
  };

  test("K22d: kolsuz işin kararı, yanında kolunun parçasını kullanmış iş varken taşınmış 3'ünü bulur", async () => {
    for (const ne of ['ret', 'onay'] as const) {
      const e = await op10Bitmis(), x = await ikinci(e);
      await kolununkiniKullan(e);
      await yanYana(x, 20);
      await yurut({ x }, 'x20?+3');
      await isizTasi(x);
      assert.equal(await kararVer(x, 20, ne), '');
      assert.deepEqual(await yerdeki([yer.depo.konum], 20), ne === 'ret' ? [0, 0, 3] : [3, 0, 0]);
      await denge();
    }
  });
  test("K22e: kollu işin kararı, yanındaki iş de kolunun parçasını kullanmışken taşınmış 3'ünü bulur", async () => {
    for (const ne of ['ret', 'onay'] as const) {
      const e = await op10Bitmis(), x = await ikinci(e), k = await kolu(e, 3);
      await kolununkiniKullan(x);
      await yanYana(k, 20);
      await yurut({ k }, 'k20?+3');
      await katil(k, 20);
      await isizTasi(e);
      assert.equal(await kararVer(k, 20, ne), '');
      assert.deepEqual(await yerdeki([yer.depo.konum], 20), ne === 'ret' ? [0, 0, 3] : [3, 0, 0]);
      await denge();
    }
  });
});
