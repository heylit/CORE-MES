import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { IsMalzemeleriCevabi } from '#paylasilan/sozlesme/stok.ts';
import { artanOrtami } from './artan-ortak.test.ts';
import { emirIptalYansit } from './servis.ts';
import { statuTasi } from './servis/uretim.ts';

// 4985: parçası eksik işin terminali, bitmiş işten artanı söyler ve Planlama'dan onay ister.
describe('stok: artan parça için onay isteği (gerçek PostgreSQL)', () => {
  const { yer, almadanSay, artanli, durumYaz, freze, geriAl, isAc, istek, kisiler, o, olur, statu, tx, ver } = artanOrtami('artanistegi');

  const bul = (c: IsMalzemeleriCevabi, e: number) => c.isler.find((x) => x.uretimEmriId === e && x.opNo === 20)?.malzemeler.find((m) => m.tasinan);
  const satir = async (e: number) => bul(await olur(istek<IsMalzemeleriCevabi>('operator', 'GET', `/stok/teslim-kutusu/is-malzemeleri?istasyonId=${String(freze().id)}`)), e);
  const iste = (e: number) => istek<IsMalzemeleriCevabi & { mesaj?: string }>('operator', 'POST', '/stok/artan-parcalar/onay-iste', { istasyonId: freze().id, uretimEmriId: e, opNo: 20, malzemeId: yer.hm });
  // [kişi başına satır, açık görev]
  const gorevler = async (emirNo: string): Promise<[number, number][]> =>
    (await o().vt.sorgu<{ n: number; acik: number }>(
      `SELECT count(*)::int AS n, count(*) FILTER (WHERE yapildi IS NULL)::int AS acik FROM bildirim_kaydi WHERE tur = 'stok.artan-onayi-istendi' AND baslik LIKE $1 || ':%' GROUP BY kisi_id`, [emirNo])).map((x) => [x.n, x.acik]);
  const acikIstek = async (e: number): Promise<number> => (await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_artan_istegi WHERE uretim_emri_id = $1 AND kapandi IS NULL', [e]))!.n;
  const nosu = async (e: number): Promise<string> => (await o().vt.tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [e]))!.no;
  const vazgecir = async (...emirler: number[]): Promise<void> => {
    const kisiId = (await o().vt.tek<{ id: number }>('SELECT min(id) AS id FROM kisi'))!.id;
    for (const e of emirler) {
      await durumYaz(e, 'iptal');
      await o().vt.tx((db) => emirIptalYansit(db, { uretimEmriId: e, kisiId }));
    }
  };

  // İlk test olmalı: stokta başka artan yokken ölçülür.
  test('K38: son artan başka işe verilince bekleyen işin isteği ve görevi kapanır, terminal satırı kalkar', async () => {
    const { a, b, ist, l1, l2 } = await artanli({ nerede: 'freze' });
    const c = await isAc(3, ist, l2, []);
    await olur(iste(b.id));
    assert.equal(await acikIstek(b.id), 1);
    await olur(ver(a.id, c.id, 3, { konum: freze().konum, parti: l1 }));
    assert.deepEqual([(await satir(b.id))?.artan, await acikIstek(b.id)], [undefined, 0]);
    const g = await gorevler(await nosu(b.id));
    assert.ok(g.length > 0 && g.every(([n, acik]) => n === 1 && acik === 0), JSON.stringify(g));
    await vazgecir(b.id);
    await durumYaz(c.id, 'bitti');
    await tx((db) => statuTasi(db, kisiler.get('yonetici')!, { malzemeId: yer.hm, partiId: l1, kaynakKonumId: freze().konum, hedefKonumId: freze().konum, kaynakStatuId: statu.get(10)!, hedefStatuId: statu.get(30)!, miktar: 3000n, aciklama: 'ORN temizlik' }));
  });
  test('K20: parçası eksik işin satırı artanı söyler; iki kez bildirmek tek görev açar, parça verilince kalkar', async () => {
    const { a, b, l1 } = await artanli({ nerede: 'freze' });
    const once = (await satir(b.id))!;
    assert.deepEqual([Number(once.istasyonda), once.artan], [0, { miktar: '3', statuId: statu.get(10), bildirildi: null }]);
    const c = await olur(iste(b.id));
    assert.notEqual(bul(c, b.id)!.artan!.bildirildi, null);
    await Promise.all([olur(iste(b.id)), olur(iste(b.id))]);
    const g = await gorevler(await nosu(b.id));
    assert.ok(g.length > 0);
    assert.ok(g.every(([n, acik]) => n === 1 && acik === 1), JSON.stringify(g));
    assert.equal(await acikIstek(b.id), 1);
    const { devirId } = await olur(ver(a.id, b.id, 3, { konum: freze().konum, parti: l1 }));
    assert.deepEqual([(await satir(b.id))!.artan, await acikIstek(b.id)], [undefined, 0]);
    assert.ok((await gorevler(await nosu(b.id))).every(([, acik]) => acik === 0));
    await olur(geriAl(devirId!));
    assert.equal((await satir(b.id))!.artan!.bildirildi, null, 'onay geri alınınca yeniden istenebilir');
    await vazgecir(b.id);
  });
  test('K20, K38: parça başka işe verilince ya da iş kapanınca istek ve görev kapanır', async () => {
    const x = await artanli({ nerede: 'freze' });
    const y = await artanli({ nerede: 'freze' });
    await olur(iste(x.b.id));
    await olur(iste(y.b.id));
    await olur(ver(x.a.id, y.b.id, 3, { konum: freze().konum, parti: x.l1 }));
    assert.deepEqual([await acikIstek(x.b.id), await acikIstek(y.b.id)], [1, 0], 'öteki işin artanı sürüyor');
    const { b: z } = await artanli({ nerede: 'freze' });
    await olur(ver(y.a.id, z.id, 3, { konum: freze().konum, parti: y.l1 }));
    assert.equal(await acikIstek(x.b.id), 1);
    await vazgecir(x.b.id);
    assert.equal(await acikIstek(x.b.id), 0);
    assert.ok((await gorevler(await nosu(x.b.id))).every(([, acik]) => acik === 0));
    await vazgecir(y.b.id, z.id);
  });
  test('K1, K20: bütün adedini artanı almadan sayıp eksiye düşen iş de onay ister; onay eksiyi kapatınca satır susar', async () => {
    const { a, b, l1 } = await artanli({ nerede: 'freze' });
    await almadanSay(b, 3);
    assert.equal((await satir(b.id))!.artan!.miktar, '3');
    await olur(iste(b.id));
    await olur(ver(a.id, b.id, 3, { konum: freze().konum, parti: l1 }));
    assert.deepEqual([(await satir(b.id))?.artan, await acikIstek(b.id)], [undefined, 0]);
  });
  test('K20: artan kalmamış, ya da parçası tamam işin isteği yazılmaz', async () => {
    const { a, b, l1 } = await artanli({ nerede: 'freze' });
    await olur(ver(a.id, b.id, 3, { konum: freze().konum, parti: l1 }));
    const r = await iste(b.id);
    assert.equal(r.durum, 409, JSON.stringify(r.govde));
    assert.match(r.govde.mesaj ?? '', /listeyi yenileyin/u);
    assert.equal(await acikIstek(b.id), 0);
    await almadanSay(b, 3);
  });
});
