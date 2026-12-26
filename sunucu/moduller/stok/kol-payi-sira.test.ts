import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { emirDurumlari } from '../uretim-emirleri/disari.ts';
import { type Emir } from './karar-eksisi-ortak.test.ts';
import { kaliteDegistir } from './servis/hareket.ts';
import { kolPayiOrtami } from './kol-payi-ortak.test.ts';

// 4980: kendi parçası önce, artık en son harcanır; aynı anda sayan işler birbirinin parçasını harcamaz.
describe('stok: bölünen işin payı, harcama sırası ve yarış (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { yer, alindi, ayir, basla, bitir, denge, ekle, emirAc, fasonFirma, gonder, istasyon, istek, karar, kisiler, kismiFason, kolAyir, o, olur,
    op10, say, statu, tx, lotAc, isAc, ikiLot, frezede, netler, paylar, girdi, sonHareketler, sonId, kartAc, kartla, sahipsizIptal, artikli, birlikte, yeniFreze } = kolPayiOrtami('stokkolpayisira');

  for (const tur of ['saglam', 'hurda'] as const) {
    test(`C1, C2, C5, E15: önce iki lottaki kendi parçası biter, artık en son; satır başına tek hareket (${tur})`, async () => {
      const { a, l1, l2 } = await artikli();
      const once = await sonId();
      await say(a.id, 4, tur);
      assert.deepEqual((await sonHareketler(once)).map((x) => [x.e, x.p, Number(x.m)]), [[a.id, l1, 2], [a.id, l2, 2]]);
      assert.deepEqual([await girdi(), await paylar(l1)], [[1, 0], [[null, 1]]]);
      await denge();
    });
  }
  test('C1: ilk lotun kartı okutulmuş olsa da artık, öteki lottaki kendi parçadan sonra gider; kart sırası paylar arasında geçerlidir', async () => {
    const { a, l1, l2 } = await artikli();
    const kartlar = new Map((await o().vt.sorgu<{ id: number; p: number }>('SELECT id, parti_id::int AS p FROM stok_refakat_partisi WHERE uretim_emri_id = $1', [a.id])).map((x) => [x.p, x.id]));
    for (const p of [l1, l2]) if (!kartlar.has(p)) kartlar.set(p, await kartAc(a.id, p));
    assert.deepEqual(await kartla(a.id, 1, kartlar.get(l2)!), [[l2, 1]]);
    assert.deepEqual(await kartla(a.id, 3, kartlar.get(l1)!), [[l1, 2], [l2, 1]]);
    assert.deepEqual([await girdi(), await paylar(l1)], [[1, 0], [[null, 1]]]);
    await denge();
  });
  test('C2: kendi parçası yetmeyince kalanı artıktan alır, aynı satır tek harekettir', async () => {
    const { a, b, l1, l2 } = await ikiLot();
    await alindi(await gonder(a, 1, { partiId: l1 }), 1);
    await alindi(await gonder(b, 1, { partiId: l1 }), 1);
    await alindi(await gonder(a, 2, { partiId: l2 }), 2);
    await sahipsizIptal(b.id);
    await basla(a.id);
    const once = await sonId();
    await say(a.id, 4);
    assert.deepEqual((await sonHareketler(once)).map((x) => [x.p, Number(x.m)]), [[l1, 2], [l2, 2]]);
    assert.deepEqual(await girdi(), [0, 0]);
    await denge();
  });
  test('C2: hurdada da aynı satırın kendi payı ve artığı tek harekettir', async () => {
    const { a, b, l1, l2 } = await ikiLot();
    await alindi(await gonder(a, 1, { partiId: l1 }), 1);
    await alindi(await gonder(b, 1, { partiId: l1 }), 1);
    await alindi(await gonder(a, 2, { partiId: l2 }), 2);
    await sahipsizIptal(b.id);
    await basla(a.id);
    const once = await sonId();
    await say(a.id, 4, 'hurda');
    assert.deepEqual((await sonHareketler(once)).map((x) => [x.p, Number(x.m)]), [[l1, 2], [l2, 2]]);
    await denge();
  });
  test('C1: kendi payı bitince önce okutulan lotun artığı gider, öteki lotunki kalır', async () => {
    const ist = await istasyon('talasli');
    const [l1, l2] = [await lotAc(ist.konum, 3), await lotAc(ist.konum, 3)];
    const [a, b, c] = [await isAc(4, ist, l1), await isAc(1, ist, l1), await isAc(1, ist, l2)];
    for (const [e, n] of [[a, 2], [b, 1], [a, 2], [c, 1]] as const) await say(e.id, n);
    for (const e of [a, b, c]) await bitir(e.id);
    for (const [e, partiId, n] of [[a, l1, 1], [b, l1, 1], [a, l2, 2], [c, l2, 1]] as const) await alindi(await gonder(e, n, { partiId }), n);
    for (const e of [b, c]) await sahipsizIptal(e.id);
    await basla(a.id);
    assert.deepEqual(new Map(await kartla(a.id, 4, await ekle('SELECT id FROM stok_refakat_partisi WHERE uretim_emri_id = $1 AND parti_id = $2', [a.id, l2]))), new Map([[l2, 3], [l1, 1]]));
    assert.deepEqual([await paylar(l1), await paylar(l2)], [[[null, 1]], []]);
    await denge();
  });
  test('C4: hammaddede de emrin iki lottaki payı, ilk lotun ortak kalanından önce harcanır', async () => {
    const ist = await istasyon('talasli');
    const [l1, l2] = [await lotAc(yer.depo.konum, 6), await lotAc(yer.depo.konum, 2)];
    const [a, b] = [await isAc(4, ist, l1), await isAc(1, ist, l1)];
    const ham = async (e: Emir, miktar: number, partiId: number, emirsiz = false) => alindi(await gonder(e, miktar, {
      partiId, statuId: null, kaynak: { istasyonId: yer.depo.id }, hedef: { istasyonId: ist.id }, ...(emirsiz ? { uretimEmriId: null } : {}) }), miktar);
    await ham(a, 2, l1);
    await ham(b, 1, l1);
    await ham(a, 3, l1, true);
    await ham(a, 2, l2);
    await say(a.id, 4);
    const kalan = await o().vt.sorgu<{ p: number; m: string }>('SELECT parti_id AS p, miktar::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id IS NULL AND miktar <> 0 ORDER BY 1', [yer.hm, ist.konum]);
    assert.deepEqual(kalan.map((x) => [x.p, Number(x.m)]), [[l1, 4]]);
    await denge();
  });
  test('C6: fasona da önce iki lottaki kendi parçası gider, artık en son', async () => {
    const { a, b, l1, l2, ist } = await ikiLot();
    await sahipsizIptal(b.id);
    const firma = await fasonFirma();
    await kismiFason(a.id, 3, firma);
    const l = await o().vt.sorgu<{ p: number; m: string }>("SELECT b.parti_id AS p, b.miktar::text AS m FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE b.malzeme_id = $1 AND k.firma_id IS NOT NULL AND b.miktar > 0 ORDER BY 1", [yer.hm]);
    assert.deepEqual(l.map((x) => [x.p, Number(x.m)]), [[l1, 2], [l2, 1]]);
    assert.deepEqual([await paylar(l1, ist.konum), await paylar(l2, ist.konum)], [[[null, 1]], [[a.id, 1]]]);
    await denge();
  });
  test('C6: şartlı kabul edilmiş parçada da fasona önce iki lottaki kendi parçası gider, artık en son', async () => {
    const { a, b, l1, l2, ist } = await ikiLot();
    for (const [e, partiId, m] of [[a, l1, 2], [b, l1, 1], [a, l2, 2]] as const) {
      await tx((db) => kaliteDegistir(db, kisiler.get('yonetici')!, { malzemeId: yer.hm, konumId: ist.konum, partiId, statuId: statu.get(10)!, kaynak: 'serbest', hedef: 'sartli', miktar: BigInt(m * 1000), uretimEmriId: e.id, aciklama: 'ORN' }));
    }
    await sahipsizIptal(b.id);
    assert.deepEqual([await paylar(l1, ist.konum, 'sartli'), await paylar(l2, ist.konum, 'sartli')], [[[a.id, 2], [null, 1]], [[a.id, 2]]]);
    await kismiFason(a.id, 3, await fasonFirma());
    const l = await o().vt.sorgu<{ p: number; m: string }>("SELECT b.parti_id AS p, b.miktar::text AS m FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE b.malzeme_id = $1 AND k.firma_id IS NOT NULL AND b.miktar > 0 ORDER BY 1", [yer.hm]);
    assert.deepEqual(l.map((x) => [x.p, Number(x.m)]), [[l1, 2], [l2, 1]]);
    await denge();
  });

  test('Z1: ana iş frezede sayarken kol tornadaki parçasını alır; ikisi de doğru lotta, eksi yok', async () => {
    for (let tur = 0; tur < 4; tur += 1) {
      await yeniFreze();
      const e = await emirAc(4);
      await op10(e, 4);
      const kol = await kolAyir(e.id, 2);
      await alindi(await gonder(e, 2), 2);
      const t = await gonder({ ...e, id: kol }, 2);
      await basla(e.id);
      const isler = [() => say(e.id, 2), () => olur(istek('alan', 'POST', `/stok/teslimler/${String(t.id)}/teslim-al`, { surum: t.surum, alinan: '2' }))];
      await birlikte(tur % 2 === 0 ? isler : isler.reverse());
      assert.deepEqual([await girdi(), await paylar(e.parti)], [[2, 0], [[kol, 2]]]);
      await denge();
    }
  });
  test('Z2, Z3, G2: ana iş, kolun hurdası ve öteki iş aynı satırdan aynı anda sayar; kimse ötekinin parçasını harcamaz', async () => {
    for (let tur = 0; tur < 3; tur += 1) {
      await yeniFreze();
      const { a, b } = await frezede();
      const k = await ayir(a.id, 1);
      const isler = [() => say(a.id, 3), () => karar(k, 'hurda'), () => say(b.id, 1)];
      await birlikte([...isler.slice(tur), ...isler.slice(0, tur)]);
      assert.deepEqual([await netler([a.id, k.kol]), await netler([b.id]), await girdi()], [[], [], [0, 0]]);
      await denge();
    }
  });
  test('Z3: kol katılırken ana iş sayar; pay iki kez düşmez', async () => {
    const e = await emirAc(4);
    await op10(e, 4);
    const kol = await kolAyir(e.id, 2);
    await alindi(await gonder({ ...e, id: kol }, 2), 2);
    await alindi(await gonder(e, 2), 2);
    for (const id of [e.id, kol]) await basla(id);
    await say(kol, 2);
    await birlikte([() => bitir(kol), () => say(e.id, 2)]);
    assert.deepEqual([await girdi(), (await emirDurumlari(o().vt, [e.id])).get(e.id)], [[0, 0], 'basladi']);
    await denge();
  });
});
