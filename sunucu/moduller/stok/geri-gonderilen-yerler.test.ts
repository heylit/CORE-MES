// 5220: depodaki parçasını parça parça, istekle ve birden çok yerden geri alan iş.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { beforeEach, describe, test } from 'node:test';
import type { MalzemeIstegiCevabi, TeslimCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { Emir, Yer } from './karar-eksisi-ortak.test.ts';
import { geriGonderimOrtami } from './geri-gonderilen-ortak.test.ts';

describe('stok: işin birden çok yerdeki geri gönderilen parçası (gerçek PostgreSQL)', { timeout: 180_000 }, () => {
  const { yer, alindi, basla, bitir, depodaki, depoya, emirAc, geri, gonder, hazirla, istek, kolAyir, kur, liste, o, op10, satirlar, say, statu, zemindeki } = geriGonderimOrtami('stok_geri_yerler');
  beforeEach(hazirla);
  const freze = (): Promise<number[]> => satirlar(yer.freze.konum);
  const gider = async (e: Emir, miktar: number, emir = e.id, hedef: Yer = yer.freze): Promise<void> => {
    const c = await geri(e, miktar, emir, hedef);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    await alindi(c.govde.teslim!, miktar);
  };
  const gitmez = async (e: Emir, miktar: number): Promise<void> => { assert.equal((await geri(e, miktar)).durum, 400); };
  // 5 parçası sayılmış, kalan 5'i Freze'de duran iş.
  const frezede = async (): Promise<Emir> => {
    const e = await emirAc(10);
    await op10(e, 10);
    await alindi(await gonder(e, 10), 10);
    await basla(e.id);
    await say(e.id, 5);
    return e;
  };
  const istasyondan = (e: Emir, miktar: number, kaynak: Yer, hedef: Yer) => gonder(e, miktar, { kaynak: { istasyonId: kaynak.id }, hedef: { istasyonId: hedef.id } });

  test('iki parça iki seferde gelir, üçüncüsü gitmez', async () => {
    const { e, kol } = await kur(2, 0);
    await gider(e, 1);
    assert.deepEqual(await liste(), [[e.id, 1]]);
    await gider(e, 1);
    assert.deepEqual([await freze(), await depodaki()], [[5], []]);
    await basla(kol);
    await say(kol, 3);
    await say(e.id, 2);
    assert.deepEqual(await freze(), []);
  });
  test('ilki yoldayken ikinci parça da gider', async () => {
    const { e } = await kur(2, 0);
    const c = await geri(e, 1);
    await gider(e, 1);
    await gitmez(e, 1);
    await alindi(c.govde.teslim!, 1);
    assert.deepEqual([await freze(), await depodaki()], [[5], []]);
  });
  test('biri gelip sayıldıktan sonra kalan ikisi birden gelir', async () => {
    const { e } = await kur(3, 0);
    await gider(e, 1);
    await say(e.id, 1);
    await gider(e, 2);
    assert.deepEqual([await freze(), await depodaki()], [[4], []]);
  });
  test('parçasını ileri götüren iş, depoda kolunkini kendi adıyla alamaz', async () => {
    const { e, kol } = await kur(1, 0);
    await alindi(await depoya({ ...e, id: kol }, 2), 2);
    await gider(e, 1, e.id, yer.kalite);
    await gitmez(e, 1);
  });
  test('depoya kalanından çok parça bırakan iş, kendininkini ileri götürünce depodaki kolundur', async () => {
    const e = await frezede();
    const t = await depoya(e, 2);
    const kol = await kolAyir(e.id, 4);
    await alindi(t, 2);
    await gider(e, 1, e.id, yer.kalite);
    await gitmez(e, 1);
    await gider(e, 1, kol);
  });
  test('yoldaki kendi parçasının yerine kolunkini alamaz', async () => {
    const e = await frezede();
    await alindi(await istasyondan(e, 1, yer.freze, yer.kalite), 1);
    const t = await depoya(e, 1);
    const kol = await kolAyir(e.id, 3);
    await alindi(t, 1);
    await alindi(await depoya({ ...e, id: kol }, 1), 1);
    assert.equal((await geri(e, 1)).durum, 200);
    await gitmez(e, 1);
  });
  test('başka yerden yola çıkardığı parça kalanından düşer', async () => {
    const e = await frezede();
    await alindi(await istasyondan(e, 1, yer.freze, yer.kalite), 1);
    await istasyondan(e, 1, yer.kalite, yer.freze);
    const t = await depoya(e, 2);
    await kolAyir(e.id, 3);
    await alindi(t, 2);
    await gitmez(e, 2);
    assert.equal((await geri(e, 1)).durum, 200);
  });
  test('katılmış kolun depoya getirdiği parça üst işindir', async () => {
    const e = await frezede();
    const kol = await kolAyir(e.id, 2);
    const t = await depoya({ ...e, id: kol }, 1);
    await basla(kol);
    await say(kol, 2);
    await bitir(kol);
    await alindi(t, 1);
    await kolAyir(e.id, 2);
    await gider(e, 1);
    assert.deepEqual(await depodaki(), []);
  });
  test('başka işin sonraki hâldeki eksisi kalanı artırmaz', async () => {
    const d = await emirAc(3);
    await op10(d, 3);
    await alindi(await gonder(d, 3), 3);
    const adim = async (): Promise<void> => { await basla(d.id); await say(d.id, 3); await bitir(d.id); };
    await adim();
    await gonder(d, 1, { statuId: statu.get(20)!, kaynak: { istasyonId: yer.freze.id }, hedef: { istasyonId: yer.depo.id } });
    await adim();
    const eksi = await o().vt.sorgu("SELECT 1 FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id = $2 AND miktar < 0", [yer.hm, statu.get(20)]);
    assert.equal(eksi.length, 1, 'yolda parça sayıldı, sonraki hâlde eksi var');
    const { e } = await kur(2, 0);
    await say(e.id, 1);
    await gitmez(e, 2);
  });
  test('liste iki koldan alınan payı üst işin tek satırında toplar', async () => {
    const e = await frezede();
    const t = await depoya(e, 2);
    await kolAyir(e.id, 1);
    await kolAyir(e.id, 2);
    await alindi(t, 2);
    assert.deepEqual(await liste(), [[e.id, 2]]);
    await gider(e, 2);
  });
  test('liste üst işe bıraktığından fazlasını yazmaz', async () => {
    const e = await frezede();
    const t = await depoya(e, 2);
    await kolAyir(e.id, 1);
    const kol = await kolAyir(e.id, 3);
    await alindi(t, 2);
    assert.deepEqual(await liste(), [[e.id, 1], [kol, 1]]);
    await gitmez(e, 2);
    await gider(e, 1);
  });
  test('istekle verilen parça da üst işin kendi parçasıdır', async () => {
    const { e } = await kur(2, 0);
    await gider(e, 1);
    const i = await istek<MalzemeIstegiCevabi>('yonetici', 'POST', '/stok/malzeme-istekleri/ac', { malzemeId: yer.hm, miktar: '1', istasyonId: yer.freze.id, uretimEmriId: e.id, not: null, kaynakKimligi: randomUUID() });
    assert.equal(i.durum, 200, JSON.stringify(i.govde));
    const c = await istek<TeslimCevabi>('yonetici', 'POST', '/stok/teslimler/gonder', {
      malzemeId: yer.hm, miktar: '1', statuId: statu.get(10), partiId: e.parti, kaynak: { konumId: zemindeki() }, hedef: { istasyonId: yer.freze.id }, uretimEmriId: e.id, istekId: i.govde.istek.id, kartOnayi: true, not: null, kaynakKimligi: randomUUID() });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    await alindi(c.govde.teslim, 1);
    assert.deepEqual([await freze(), await depodaki()], [[5], []]);
  });
});
