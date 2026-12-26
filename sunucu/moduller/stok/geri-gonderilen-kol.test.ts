// 5220: üst işin depodaki parçası, kolun hâline göre geri gönderilir.
import assert from 'node:assert/strict';
import { beforeEach, describe, test } from 'node:test';
import type { Emir } from './karar-eksisi-ortak.test.ts';
import { geriGonderimOrtami } from './geri-gonderilen-ortak.test.ts';

describe('stok: depodan geri gönderilen parça ve kolun hâlleri (gerçek PostgreSQL)', { timeout: 180_000 }, () => {
  const { yer, alindi, ayrilan, basla, bitir, depodaki, depoya, emirAc, fasonFirma, geri, gonder, hazirla, kismiFason, kolAyir, kur, op10, satirlar, say } = geriGonderimOrtami('stok_geri_gonderilen_kol');
  beforeEach(hazirla);
  const freze = (): Promise<number[]> => satirlar(yer.freze.konum);
  // Freze'de 5 sayılmış, 1'i depoya yolda, 4'ü kola ayrılmak üzere.
  const yolda = async () => {
    const e = await emirAc(10);
    await op10(e, 10);
    await alindi(await gonder(e, 10), 10);
    await basla(e.id);
    await say(e.id, 5);
    return { e, t: await depoya(e, 1) };
  };
  const gider = async (e: Emir, miktar: number, hedef = yer.freze): Promise<void> => {
    const c = await geri(e, miktar, e.id, hedef);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    await alindi(c.govde.teslim!, miktar);
  };
  const kolSayar = async (kol: number, adet: number): Promise<void> => { await basla(kol); await say(kol, adet); };

  for (const kilo of [1.666, 1.667]) test(`parça başına 1,6666 kg, depodaki parça ${String(kilo)} kg`, async () => {
    const { e, kol } = await kur(1, 1, { birim: '1.6666', gidenKilo: kilo });
    await gider(e, kilo);
    assert.deepEqual([await freze(), await depodaki()], [[6.667], []]);
    await kolSayar(kol, 4);
    assert.deepEqual([await freze(), await depodaki()], [[], []]);
  });
  test('eksinin olmadığı istasyona giden parça da eksiyi kapatır', async () => {
    const { e, kol } = await kur(1, 1);
    await gider(e, 1, yer.kalite);
    assert.deepEqual([await freze(), await satirlar(yer.kalite.konum)], [[4], []]);
    await kolSayar(kol, 4);
    assert.deepEqual(await freze(), []);
  });
  test('gönderimden sonra önce kol sayar', async () => {
    const { e, kol } = await kur(1, 1);
    const c = await geri(e, 1);
    await kolSayar(kol, 4);
    assert.deepEqual([await freze(), await depodaki()], [[-1], [1]]);
    await alindi(c.govde.teslim!, 1);
    assert.deepEqual([await freze(), await depodaki()], [[], []]);
  });
  test('kolun parçası fasondayken üst iş yalnız kendi parçasını alır', async () => {
    const { e, t } = await yolda();
    const kol = await kismiFason(e.id, 4, await fasonFirma());
    await alindi(t, 1);
    assert.equal((await geri(e, 2)).durum, 400);
    await gider(e, 1);
    await say(e.id, 1);
    assert.deepEqual([await freze(), await depodaki(), await ayrilan(kol)], [[], [], 4]);
  });
  test('kol bitip üst işe katılınca parça geri gelir', async () => {
    const { e, kol } = await kur(1, 0);
    await kolSayar(kol, 4);
    await bitir(kol);
    await gider(e, 1);
    await say(e.id, 1);
    assert.deepEqual([await freze(), await depodaki()], [[], []]);
  });
  test('iki kol varken üst iş kendi parçasını alır, kollar kendininkini sayar', async () => {
    const { e, t } = await yolda();
    const kollar = [await kolAyir(e.id, 2), await kolAyir(e.id, 2)];
    await alindi(t, 1);
    await kolSayar(kollar[0]!, 1);
    await gider(e, 1);
    await say(e.id, 1);
    await say(kollar[0]!, 1);
    await kolSayar(kollar[1]!, 2);
    assert.deepEqual([await freze(), await depodaki()], [[], []]);
  });
});
