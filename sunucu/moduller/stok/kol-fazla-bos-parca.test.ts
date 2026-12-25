import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { kolFazlaOrtami } from './kol-fazla-ortak.test.ts';
import { kaliteDegistir } from './servis/hareket.ts';

// 5092: fazla sayan, ailesindeki ötekilerin parçasını boş parçanın hakkıyla ya da üstün getirdiğinden almaz.
describe('stok: bölünen işte fazla sayan, boş parça ya da almadan sayım varken de ötekilerin parçasını almaz (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { alinan, alindi, almadanSay, ayir, ayrilaniKaldir, bakiye, basla, denetle, denge, gecti, getir, hepsiSay, karar, kisi, kur, say, statu, tx, yer, yolla } = kolFazlaOrtami('stokkolfazlabos');
  test('F2: stokta hiçbir işe ayrılmamış parça dururken fazla sayan kol kardeşinin ve üstünün parçasını almaz', async () => {
    for (const sira of [['kol', 'ust', 'kardes'], ['kol', 'kardes', 'ust'], ['kardes', 'ust', 'kol']] as const) {
      const { e } = await kur();
      await ayrilaniKaldir(e.c, '1');
      await hepsiSay(e, sira, { kol: 1 });
      assert.deepEqual([await alinan(e.ust), await alinan(e.kol), await alinan(e.kardes)], [[3, 0], [3, 1], [2, 0]], sira.join());
      await denge();
    }
  });
  // İstasyonda yetmeyen hurda eksiye yazılmaz (3340): kolun dördüncüsü düşmez, üst de kardeş de kendi parçasını bulur.
  test('F2: boş parça dururken kolun fazla hurdası kardeşinin ya da üstünün parçasından düşmez', async () => {
    const { e } = await kur();
    await ayrilaniKaldir(e.c, '1');
    await almadanSay(e.kol, 3);
    await say(e.kol.id, 1, 'hurda');
    await hepsiSay(e, ['kardes', 'ust'], {});
    assert.deepEqual([await alinan(e.kol), await alinan(e.kardes), await alinan(e.ust)], [[3, 0], [2, 0], [3, 0]]);
    await denge();
  });
  test('F3: üst parçasını getirmişken, kardeşinden önce fazla sayan kol üstün getirdiğini almaz', async () => {
    for (const getirilen of [1, 3]) {
      const { e, ist, l } = await kur();
      await getir(e.ust, getirilen, ist, l);
      await hepsiSay(e, ['kol', 'kardes', 'ust', 'c'], { kol: 1 });
      await denetle(e, { kol: 1 }, `getirilen ${String(getirilen)}`);
      await denge();
    }
  });
  test('F5: ailede kimseye ayrılmamış parça varken fazla sayan kol onu lotuyla alır', async () => {
    const { e } = await kur();
    await ayrilaniKaldir(e.ust, '1');
    await almadanSay(e.kol, 4);
    await almadanSay(e.kardes, 2);
    await almadanSay(e.c, 3);
    assert.deepEqual([await alinan(e.kol), await alinan(e.kardes), await alinan(e.c)], [[4, 0], [2, 0], [3, 0]]);
    await denge();
  });
  test('şartlı parça ve azaltılmış ayrılan birlikteyken payı kadar sayan kimse eksiye düşmez', async () => {
    const { e, ist, l } = await kur();
    const yonetici = await kisi('yonetici');
    await tx((db) => kaliteDegistir(db, yonetici.id, { malzemeId: yer.hm, konumId: ist.konum, partiId: l, statuId: statu.get(10)!, uretimEmriId: e.ust.id, kaynak: 'serbest', hedef: 'sartli', miktar: 2000n, aciklama: 'ORN' }));
    await ayrilaniKaldir(e.kol, '1');
    await hepsiSay(e, ['kol', 'kardes', 'ust', 'c'], {});
    await denetle(e, {}, 'şartlı');
    await denge();
  });
  test('F2: boş parça dururken kol fazla, kardeşi ve üstü payı kadar aynı anda sayar', async () => {
    const { e } = await kur();
    await ayrilaniKaldir(e.c, '1');
    for (const n of ['kol', 'kardes', 'ust'] as const) await basla(e[n].id);
    await Promise.all([say(e.kol.id, 4), say(e.kardes.id, 2), say(e.ust.id, 3)]);
    assert.deepEqual([await alinan(e.kol), await alinan(e.kardes), await alinan(e.ust)], [[3, 1], [2, 0], [3, 0]]);
    await denge();
  });
  test('F2: üstün bir parçası reddedilmişken boş parça durur; fazla sayan üst kollarının parçasını almaz', async () => {
    const { e, ist, l } = await kur();
    const yonetici = await kisi('yonetici');
    await tx((db) => kaliteDegistir(db, yonetici.id, { malzemeId: yer.hm, konumId: ist.konum, partiId: l, statuId: statu.get(10)!, uretimEmriId: e.ust.id, kaynak: 'serbest', hedef: 'red', miktar: 1000n, aciklama: 'ORN' }));
    await ayrilaniKaldir(e.c, '1');
    await hepsiSay(e, ['ust', 'kol', 'kardes'], { ust: 1 });
    assert.deepEqual([await alinan(e.ust), await alinan(e.kol), await alinan(e.kardes)], [[3, 1], [3, 0], [2, 0]]);
    await denge();
  });
  test('sayımı azaltıp yeniden artıran kol da kardeşi de kendi payını lotuyla alır', async () => {
    const { e } = await kur();
    await almadanSay(e.kol, 4);
    await almadanSay(e.kardes, 2);
    for (const [n, fark] of [['kardes', -1], ['kol', -2], ['kardes', 1], ['kol', 2]] as const) await say(e[n].id, fark);
    await hepsiSay(e, ['ust', 'c'], {});
    await denetle(e, { kol: 1 }, 'azaltıp artırmış');
    await denge();
  });
  test('payının son parçasını hatalı ayıran kolun hurdası, ötekiler saydıktan sonra karara bağlanınca eksi yazılmaz', async () => {
    const { e } = await kur();
    await basla(e.kol.id);
    await say(e.kol.id, 2);
    const h = await ayir(e.kol.id, 1);
    await hepsiSay(e, ['kardes', 'ust', 'c'], {});
    await karar(h, 'hurda');
    assert.deepEqual([await alinan(e.kol), await alinan(e.kardes), await alinan(e.ust), await alinan(e.c)], [[2, 0], [2, 0], [3, 0], [3, 0]]);
    assert.equal(await bakiye(yer.freze.konum, null), 0);
    await denge();
  });
  test('K5, K6, E6: payı kadar almadan sayan kolun eksisi üstün parçası gelince kapanır; kardeşinin fazlası kapanmaz', async () => {
    const { e, ist, l } = await kur({ girisli: true });
    await almadanSay(e.kol, 3);
    await almadanSay(e.kardes, 3);
    assert.deepEqual([await alinan(e.kol), await alinan(e.kardes)], [[0, 3], [0, 3]]);
    await alindi(await gecti(yolla(e.kol.id, 3, l, { istasyonId: ist.id })), 3);
    await alindi(await gecti(yolla(e.kardes.id, 2, l, { istasyonId: ist.id })), 2);
    await alindi(await gecti(yolla(e.ust.id, 3, l, { istasyonId: ist.id })), 3);
    await almadanSay(e.ust, 3);
    assert.deepEqual([await alinan(e.kol), await alinan(e.kardes), await alinan(e.ust)], [[3, 0], [2, 1], [3, 0]]);
    await denge();
  });
});
