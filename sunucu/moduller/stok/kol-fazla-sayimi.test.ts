import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Ad } from './kol-fazla-ortak.test.ts';
import { kolFazlaOrtami } from './kol-fazla-ortak.test.ts';
import { kaliteDegistir } from './servis/hareket.ts';
import { rezerveDegistir } from './servis/uretim.ts';

describe('stok: bölünen işte fazla sayımın eksisi yalnız sayanındır (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { alinan, alindi, almadanSay, bakiye, basla, bitir, denetle, denge, gecti, getir, girissiz, hepsiSay, isAc, istek, kisi, kolAyir, kur, olur, PAY, say, statu, tx, yer, yolla } = kolFazlaOrtami('stokkolfazla');
  test('K1, K2: kol bir fazla sayar; kardeşi, üstü ve öteki iş hangi sırayla sayarsa saysın kendi parçasını alır', async () => {
    for (const sira of [['kol', 'kardes', 'ust', 'c'], ['kol', 'c', 'ust', 'kardes'], ['ust', 'kol', 'kardes', 'c']] as const) {
      const { e } = await kur();
      await hepsiSay(e, sira, { kol: 1 });
      await denetle(e, { kol: 1 }, sira.join());
      await denge();
    }
  });
  test('K3, E2: üst fazla sayınca da, iki emir birden fazla sayınca da eksi yalnız onlarındır', async () => {
    for (const fazla of [{ ust: 1 }, { kol: 2, kardes: 1 }] as Partial<Record<Ad, number>>[]) {
      const { e } = await kur();
      await hepsiSay(e, ['ust', 'kol', 'kardes', 'c'], fazla);
      await denetle(e, fazla, JSON.stringify(fazla));
    }
  });
  test('K8: başka iş de eksideyken fazla sayan kol kardeşini kesmez', async () => {
    const { e } = await kur({ baskaEksi: true });
    await hepsiSay(e, ['kol', 'kardes', 'ust', 'c'], { kol: 1 });
    await denetle(e, { kol: 1 }, 'başka iş ekside');
  });
  test('K4: fazla sayan kol adımını bitirip eksisi üste geçse de üst kendi üçünü lotuyla sayar', async () => {
    const { e } = await kur();
    await almadanSay(e.kol, 4);
    await bitir(e.kol.id);
    await almadanSay(e.kardes, 2);
    await bitir(e.kardes.id);
    await almadanSay(e.ust, 3);
    const l = [await alinan(e.ust), await alinan(e.kol), await alinan(e.kardes)];
    assert.deepEqual(l, [[3, 0], [3, 1], [2, 0]]);
    await denge();
  });
  test('E3: fazlanın biri hurdaysa da eksi yalnız o koldadır', async () => {
    const { e } = await kur();
    await basla(e.kol.id);
    await say(e.kol.id, 1, 'hurda');
    await say(e.kol.id, 3);
    await hepsiSay(e, ['kardes', 'ust', 'c'], {});
    await denetle(e, { kol: 1 }, 'hurda');
  });
  test('E1: üstün teslim alınan parçası fazla sayan kolun eksisini kapatmaz', async () => {
    const { e, ist, l } = await kur();
    await almadanSay(e.kardes, 4);
    await alindi(await gecti(yolla(e.ust.id, 2, l, { istasyonId: ist.id })), 2);
    assert.deepEqual([await alinan(e.kardes), await bakiye(yer.freze.konum, l)], [[2, 2], 2]);
    await hepsiSay(e, ['kol', 'ust', 'c'], {});
    await denetle(e, { kardes: 2 }, 'üst getirmiş');
    await denge();
  });
  test('K9: fazla sayım düzeltilince yalnız kolun eksisi kapanır', async () => {
    const { e } = await kur();
    await hepsiSay(e, ['kol', 'kardes', 'ust', 'c'], { kol: 1 });
    await say(e.kol.id, -1);
    await denetle(e, {}, 'düzeltildi');
    assert.equal(await bakiye(yer.freze.konum, null), 0);
    await denge();
  });
  test('E7: kol fazla, kardeşi payı kadar aynı anda sayar', async () => {
    const { e } = await kur();
    for (const n of ['kol', 'kardes'] as const) await basla(e[n].id);
    await Promise.all([say(e.kol.id, 4), say(e.kardes.id, 2)]);
    await hepsiSay(e, ['ust', 'c'], {});
    await denetle(e, { kol: 1 }, 'aynı anda');
  });
  test('K7: kolun kolu fazla sayınca kolun, üstün ve kardeşin parçası onlarındır', async () => {
    const { e } = await kur({ kolAdimi: true });
    const torun = await girissiz({ ...e.kol, id: await kolAyir(e.kol.id, 1) });
    await almadanSay(torun, 2);
    for (const [n, adet] of [['kol', 2], ['kardes', 2], ['ust', 3], ['c', 3]] as const) await almadanSay(e[n], adet);
    assert.deepEqual([await alinan(torun), await alinan(e.kol), await alinan(e.kardes), await alinan(e.ust), await alinan(e.c)], [[1, 1], [2, 0], [2, 0], [3, 0], [3, 0]]);
    await denge();
  });
  test('K10: fazla sayan kolun eksisi için kardeşinin parçası gönderilemez', async () => {
    const { e, ist, l } = await kur();
    await almadanSay(e.kol, 4);
    const r = await yolla(e.kol.id, 1, l, { istasyonId: ist.id });
    assert.equal(r.durum, 400, JSON.stringify(r.govde));
    await alindi(await gecti(yolla(e.kardes.id, 2, l, { istasyonId: ist.id })), 2);
    assert.deepEqual([await alinan(e.kol), await bakiye(yer.freze.konum, l)], [[3, 1], 2]);
    await hepsiSay(e, ['kardes', 'ust', 'c'], {});
    await denetle(e, { kol: 1 }, 'gönderilmiş');
  });
  test('E9: kardeşinin kaldırılan ayrılanı fazla sayan kola geçmez', async () => {
    const { e } = await kur();
    await almadanSay(e.kol, 4);
    const k = await istek('yonetici', 'POST', '/stok/rezerve-kaldir', { malzemeId: yer.hm, statuId: statu.get(10), uretimEmriId: e.kardes.id, miktar: '1', neden: 'Deneme' });
    assert.equal(k.durum, 200, JSON.stringify(k.govde));
    assert.deepEqual(await alinan(e.kol), [3, 1]);
    for (const n of ['ust', 'c'] as const) await almadanSay(e[n], 3);
    assert.deepEqual([await alinan(e.ust), await alinan(e.c), await alinan(e.kol)], [[3, 0], [3, 0], [3, 1]]);
    await denge();
  });
  test('fazla sayım yokken üstün getirdiği parça kollara ayrılmış sayılmaz', async () => {
    for (const dilimler of [[3], [1, 2]]) {
      const { e, ist, l } = await kur({ girisli: true });
      await basla(e.ust.id);
      for (const n of dilimler) { await getir(e.ust, n, ist, l); await say(e.ust.id, n); }
      for (const n of ['kol', 'kardes', 'c'] as const) { await getir(e[n], PAY[n], ist, l); await almadanSay(e[n], PAY[n]); }
      await denetle(e, {}, dilimler.join());
      await denge();
    }
  });
  test('üst saydıktan sonra bir parçası reddedilirse eksi bir parçayı geçmez', async () => {
    const { e, ist, l } = await kur({ girisli: true });
    await getir(e.ust, 3, ist, l);
    await almadanSay(e.ust, 3);
    const yonetici = await kisi('yonetici');
    await tx((db) => kaliteDegistir(db, yonetici.id, { malzemeId: yer.hm, konumId: ist.konum, partiId: l, statuId: statu.get(10)!, uretimEmriId: e.ust.id, kaynak: 'serbest', hedef: 'red', miktar: 1000n, aciklama: 'ORN' }));
    await almadanSay(e.kol, 3);
    await getir(e.kol, 2, ist, l);
    await getir(e.kardes, 2, ist, l);
    await almadanSay(e.kardes, 2);
    assert.deepEqual([await alinan(e.ust), await alinan(e.kol), await alinan(e.kardes)], [[3, 0], [2, 1], [2, 0]]);
    await denge();
  });
  test('kardeşe başka işten fazladan parça ayrılmışken kolun haklı eksisi kapanır', async () => {
    const { e, ist, l } = await kur({ girisli: true });
    await olur(istek('yonetici', 'POST', '/stok/rezerve-kaldir', { malzemeId: yer.hm, statuId: statu.get(10), uretimEmriId: e.c.id, miktar: '1', neden: 'Deneme' }));
    // Rezerve ucu deneme ürününün rotasını tanımaz; aynı yazım servisle yapılır. Uç gibi, yalnız ayrılmamış kadarı ayrılır.
    await tx((db) => rezerveDegistir(db, { malzemeId: yer.hm, statuId: statu.get(10)!, uretimEmriId: e.kardes.id, fark: 1000n }));
    await almadanSay(e.kol, 3);
    await getir(e.ust, 3, ist, l);
    await getir(e.kardes, 2, ist, l);
    await almadanSay(e.ust, 3);
    await almadanSay(e.kardes, 2);
    assert.deepEqual([await alinan(e.kol), await alinan(e.ust), await alinan(e.kardes)], [[3, 0], [3, 0], [2, 0]]);
    await denge();
  });
  test('boşta kalan parça iki bölünmüş işe birden sayılmaz; ikinci işin fazla sayan kolu kardeşini kesmez', async () => {
    const { e, ist, l } = await kur({ girisli: true });
    const b = await isAc(8, ist, l);
    const bKol = { ...b, id: await kolAyir(b.id, 3) };
    const bKardes = { ...b, id: await kolAyir(b.id, 2) };
    await olur(istek('yonetici', 'POST', '/stok/rezerve-kaldir', { malzemeId: yer.hm, statuId: statu.get(10), uretimEmriId: e.c.id, miktar: '1', neden: 'Deneme' }));
    await tx((db) => rezerveDegistir(db, { malzemeId: yer.hm, statuId: statu.get(10)!, uretimEmriId: e.kardes.id, fark: 1000n }));
    await almadanSay(e.kol, 4);
    await almadanSay(bKol, 4);
    for (const [x, n] of [[e.ust, 3], [e.kardes, 2], [b, 3], [bKardes, 2]] as const) { await getir(x, n, ist, l); await almadanSay(x, n); }
    assert.deepEqual([await alinan(e.ust), await alinan(e.kol), await alinan(e.kardes)], [[3, 0], [3, 1], [2, 0]]);
    assert.deepEqual([await alinan(b), await alinan(bKol), await alinan(bKardes)], [[3, 0], [3, 1], [2, 0]]);
    await denge();
  });
});
