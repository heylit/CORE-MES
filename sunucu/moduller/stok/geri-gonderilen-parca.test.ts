// 5220: işin depoya bıraktığı kendi parçası, işin istasyondaki eksisi kadar geri gönderilir; başka işin parçası verilmez.
import assert from 'node:assert/strict';
import { beforeEach, describe, test } from 'node:test';
import { geriGonderimOrtami } from './geri-gonderilen-ortak.test.ts';

describe('stok: depodan geri gönderilen iş parçası (gerçek PostgreSQL)', { timeout: 180_000 }, () => {
  const { yer, alindi, ayrilan, basla, depodaki, emirAc, depoya, geri, hazirla, istek, kur, liste, op10, satirlar, say } = geriGonderimOrtami('stok_geri_gonderilen');
  beforeEach(hazirla);
  test('parça geri gönderilir, alınınca eksi kapanır ve kol kendi parçasını sayar', async () => {
    const { e, kol } = await kur(1, 1);
    assert.deepEqual([await satirlar(yer.freze.konum), await depodaki()], [[-1, 4], [1]]);
    const c = await geri(e, 1);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    await alindi(c.govde.teslim!, 1);
    assert.deepEqual([await satirlar(yer.freze.konum), await depodaki(), await ayrilan(kol)], [[4], [], 4]);
    await basla(kol);
    await say(kol, 4);
    assert.deepEqual(await satirlar(yer.freze.konum), []);
  });
  test('yoldaki parça ikinci kez gönderilemez', async () => {
    const { e } = await kur(1, 1);
    assert.equal((await geri(e, 1)).durum, 200);
    assert.equal((await geri(e, 1)).durum, 400);
  });
  test('aynı parçayı aynı anda gönderen iki kişiden biri geçer', async () => {
    const { e } = await kur(1, 1);
    assert.deepEqual((await Promise.all([geri(e, 1), geri(e, 1)])).map((c) => c.durum).sort(), [200, 400]);
  });
  test('eksisi 1 olan iş depodaki iki parçasını da geri alır, kolun ayrılanı değişmez', async () => {
    const { e, kol } = await kur(2, 1);
    const c = await geri(e, 2);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    await alindi(c.govde.teslim!, 2);
    assert.deepEqual([await satirlar(yer.freze.konum), await depodaki(), await ayrilan(kol)], [[4], [], 3]);
  });
  test('eksisi olmayan iş depodaki kendi parçasını geri alır', async () => {
    const { e, kol } = await kur(1, 0);
    const c = await geri(e, 1);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    await alindi(c.govde.teslim!, 1);
    await basla(kol);
    await say(kol, 4);
    await say(e.id, 1);
    assert.deepEqual(await satirlar(yer.freze.konum), []);
  });
  test('kendi kalanı bitmiş iş, kola ayrılmış parçayı kendi adıyla gönderemez', async () => {
    const { e, kol } = await kur(1, 0);
    await say(e.id, 1);
    const c = await geri(e, 1);
    assert.equal(c.durum, 400);
    assert.deepEqual([await satirlar(yer.freze.konum), await depodaki(), await ayrilan(kol)], [[3], [1], 4]);
  });
  test('başka işin depoya bıraktığı parça, eksisi olan işin adıyla gönderilemez', async () => {
    const { e } = await kur(1, 1);
    const diger = await emirAc(3);
    await op10(diger, 3);
    await alindi(await depoya(diger, 3, diger.ist), 3);
    const c = await geri({ id: e.id, parti: diger.parti }, 1);
    assert.equal(c.durum, 400);
    assert.deepEqual(await depodaki(), [1, 3]);
  });
  test('gönderme listesi parçayı bırakan işte gösterir; gösterilen gider, fazlası gitmez', async () => {
    const { e } = await kur(1, 1);
    assert.deepEqual(await liste(), [[e.id, 1]]);
    assert.equal((await geri(e, 2)).durum, 400);
    assert.equal((await geri(e, 1)).durum, 200);
    assert.deepEqual((await liste()).filter(([, m]) => m > 0), []);
  });
  test('aynı satırda üst iş ve kol kendi bıraktığını gönderir', async () => {
    const { e, kol } = await kur(1, 0);
    await alindi(await depoya({ ...e, id: kol }, 2), 2);
    assert.deepEqual(await liste(), [[e.id, 1], [kol, 2]]);
    assert.equal((await geri(e, 3)).durum, 400);
    assert.equal((await geri(e, 2)).durum, 400);
    assert.deepEqual((await Promise.all([geri(e, 1), geri(e, 2, kol)])).map((c) => c.durum), [200, 200]);
    assert.equal((await geri(e, 1)).durum, 400);
  });
  test('üst iş ile kol aynı parçayı aynı anda isterse biri geçer', async () => {
    const { e, kol } = await kur(1, 0);
    assert.deepEqual((await Promise.all([geri(e, 1), geri(e, 1, kol)])).map((c) => c.durum).sort(), [200, 400]);
  });
  test('kalanı 1 olan iş iki parçasını parça parça da alamaz; geri alınan gönderim hakkını geri verir', async () => {
    const { e, kol } = await kur(2, 0);
    await say(e.id, 1);
    assert.equal((await geri(e, 2)).durum, 400);
    const c = await geri(e, 1);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.equal((await geri(e, 1)).durum, 400);
    const i = await istek<Record<string, unknown>>('yonetici', 'POST', `/stok/teslimler/${String(c.govde.teslim!.id)}/iptal-et`, { surum: c.govde.teslim!.surum });
    assert.equal(i.durum, 200, JSON.stringify(i.govde));
    const c2 = await geri(e, 1);
    assert.equal(c2.durum, 200, JSON.stringify(c2.govde));
    await alindi(c2.govde.teslim!, 1);
    await say(e.id, 1);
    assert.equal((await geri(e, 1)).durum, 400);
    assert.equal(await ayrilan(kol), 3);
  });
});
