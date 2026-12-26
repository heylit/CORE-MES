import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { kaliteDegistir } from './servis/hareket.ts';
import { emrinStatuPayi } from './servis/rezerv-emri.ts';
import { kolPayiOrtami } from './kol-payi-ortak.test.ts';

// 4980: kolun ve ana işin payı hangi lottan, hangi yerden düşer.
describe('stok: bölünen işin payı (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { yer, alindi, ayir, basla, bitir, denge, emirAc, gonder, istasyon, karar, kisiler, kolAyir, o, op10, reworkYap, say, statu, tx, lotAc, isAc,
    frezede, netler, paylar, girdi, durumYaz } = kolPayiOrtami('stokkolpayi');

  for (const bOnce of [false, true]) {
    test(`A1, E1, E2: ayrılan parça hurda olunca iki iş de yalnız kendi lotunu harcar (${bOnce ? 'öteki iş' : 'ana iş'} önce sayar)`, async () => {
      const { a, b, l1 } = await frezede();
      const k = await ayir(a.id, 1);
      await karar(k, 'hurda');
      const aile = [a.id, k.kol];
      assert.deepEqual(await netler([b.id]), [[l1, 1]]);
      assert.equal((await netler(aile)).reduce((t, [, m]) => t + m, 0), 3);
      const isler = [async () => { for (const n of [1, 1, 1]) { await say(a.id, n); assert.ok((await netler(aile)).every(([, m]) => m > 0)); assert.deepEqual((await netler([b.id])).map(([, m]) => m), bOnce ? [] : [1]); } },
        async () => { await say(b.id, 1); assert.deepEqual(await netler([b.id]), []); }];
      for (const f of bOnce ? isler.reverse() : isler) await f();
      assert.deepEqual([await netler(aile), await netler([b.id]), await girdi()], [[], [], [0, 0]]);
      await denge();
    });
  }
  test('A2: ayrılan parça rework sonrası sağlam sayılınca da kendi lotundan düşer', async () => {
    const { a, b } = await frezede();
    const k = await ayir(a.id, 1);
    await reworkYap(k, 1);
    await basla(k.kol);
    await say(k.kol, 1);
    await say(b.id, 1);
    await say(a.id, 3);
    assert.deepEqual([await netler([a.id, k.kol]), await netler([b.id]), await girdi()], [[], [], [0, 0]]);
    await denge();
  });
  test('A3: kolun kolunda hurda olan parça önce kolun, yetmezse ana işin payından düşer', async () => {
    const { a, b, l1 } = await frezede();
    const kol = await kolAyir(a.id, 2);
    await basla(kol);
    const k = await ayir(kol, 1);
    await karar(k, 'hurda');
    assert.deepEqual(await netler([b.id]), [[l1, 1]]);
    await say(kol, 1);
    await say(a.id, 2);
    await say(b.id, 1);
    assert.deepEqual([await netler([a.id, kol, k.kol]), await netler([b.id]), await girdi()], [[], [], [0, 0]]);
    await denge();
  });
  test('A3: sayacağı kalmayan kolun harcadığı da ana işin o lottaki payından düşer; lotta kalan onun değildir', async () => {
    const { a, b, l1, l2 } = await frezede();
    const kol = await kolAyir(a.id, 2);
    await basla(kol);
    await say(kol, 2);
    assert.deepEqual(await netler([a.id, kol]), [[l2, 2]]);
    assert.deepEqual([await paylar(l1), await paylar(l2)], [[[b.id, 1]], [[a.id, 2]]]);
    for (const id of [b.id, kol]) await durumYaz(id, 'bitti');
    assert.deepEqual([await paylar(l1), await paylar(l2)], [[[b.id, 1]], [[a.id, 2]]], 'biten kolun harcadığı düşer; biten işin artığı ana işin payı olmaz');
  });
  test('A6, E3: ana iş saymadan önce paylar satırların miktarına eşittir, her iş kendi lotunu görür', async () => {
    const { a, b, l1, l2 } = await frezede();
    const k = await ayir(a.id, 1);
    await karar(k, 'hurda');
    const [p1, p2] = [await paylar(l1), await paylar(l2)];
    assert.deepEqual([...p1, ...p2].filter(([e]) => e === null), []);
    assert.deepEqual(p1.filter(([e]) => e === b.id), [[b.id, 1]]);
    assert.equal([...p1, ...p2].reduce((t, [e, m]) => (e === a.id ? t + m : t), 0), 3);
    assert.deepEqual([...p1, ...p2].filter(([e]) => e !== a.id && e !== b.id), []);
    assert.equal((await emrinStatuPayi(o().vt, yer.hm, statu.get(10)!, a.id)).pay, 3000n);
  });
  test('A7: şartlı kabul edilmiş parçadan ayrılanın hurdası başka emrin payını belirsizleştirmez', async () => {
    const ist = await istasyon('talasli');
    const l = await lotAc(ist.konum, 5);
    const [a, b] = [await isAc(3, ist, l), await isAc(2, ist, l)];
    await say(a.id, 3);
    await say(b.id, 2);
    for (const e of [a, b]) await bitir(e.id);
    for (const [e, m] of [[a, 3], [b, 2]] as const) {
      await tx((db) => kaliteDegistir(db, kisiler.get('yonetici')!, { malzemeId: yer.hm, konumId: ist.konum, partiId: l, statuId: statu.get(10)!, kaynak: 'serbest', hedef: 'sartli', miktar: BigInt(m * 1000), uretimEmriId: e.id, aciklama: 'ORN' }));
      await alindi(await gonder(e, m, { kaliteDurumu: 'sartli' }), m);
      await basla(e.id);
    }
    const k = await ayir(a.id, 1);
    await karar(k, 'hurda');
    assert.deepEqual(await paylar(l, yer.freze.konum, 'sartli'), [[a.id, 2], [b.id, 2]]);
    await say(a.id, 2);
    assert.deepEqual(await paylar(l, yer.freze.konum, 'sartli'), [[b.id, 2]]);
    await denge();
  });

  test('A7: şartlı parçada açık kolun saydığı, öteki işin değil ana işin payından düşer', async () => {
    const ist = await istasyon('talasli');
    const l = await lotAc(ist.konum, 5);
    const [a, b] = [await isAc(3, ist, l), await isAc(2, ist, l)];
    await say(a.id, 3);
    await say(b.id, 2);
    for (const e of [a, b]) await bitir(e.id);
    for (const [e, m] of [[a, 3], [b, 2]] as const) {
      await tx((db) => kaliteDegistir(db, kisiler.get('yonetici')!, { malzemeId: yer.hm, konumId: ist.konum, partiId: l, statuId: statu.get(10)!, kaynak: 'serbest', hedef: 'sartli', miktar: BigInt(m * 1000), uretimEmriId: e.id, aciklama: 'ORN' }));
      await alindi(await gonder(e, m, { kaliteDurumu: 'sartli' }), m);
      await basla(e.id);
    }
    const kol = await kolAyir(a.id, 2);
    await basla(kol);
    await say(kol, 1);
    assert.deepEqual(await paylar(l, yer.freze.konum, 'sartli'), [[a.id, 2], [b.id, 2]]);
    assert.deepEqual([(await emrinStatuPayi(o().vt, yer.hm, statu.get(10)!, b.id)).pay, (await emrinStatuPayi(o().vt, yer.hm, statu.get(10)!, a.id)).pay], [2000n, 2000n]);
    await say(kol, 1);
    await say(a.id, 1);
    assert.deepEqual(await paylar(l, yer.freze.konum, 'sartli'), [[b.id, 2]]);
    await denge();
  });

  // 4 parçanın 2'si kolda; kol almamış. Ana iş kendi 2'sini frezeye alır.
  for (const [ad, once, sonra] of [['tek lot', 4, 0], ['eski lot frezede', 2, 2], ['yeni lot frezede', 2, 2]] as const) {
    test(`B1, B2, B4, B5: ana iş teslim aldığı parçayı sayar, kolunki tornada kalır (${ad})`, async () => {
      const ist = await istasyon('talasli');
      const l1 = await lotAc(ist.konum, once);
      const l2 = sonra === 0 ? l1 : await lotAc(ist.konum, sonra);
      const e = await isAc(4, ist, l1);
      for (const n of sonra === 0 ? [4] : [once, sonra]) await say(e.id, n);
      await bitir(e.id);
      const kol = await kolAyir(e.id, 2);
      const [benim, kolun] = ad === 'yeni lot frezede' ? [l2, l1] : [l1, l2];
      await alindi(await gonder(e, 2, { partiId: benim }), 2);
      assert.deepEqual([await paylar(benim), await paylar(kolun, ist.konum)], [[[e.id, 2]], [[kol, 2]]]);
      await basla(e.id);
      for (const kalan of [1, 0]) { await say(e.id, 1); assert.deepEqual(await girdi(), [kalan, 0]); }
      assert.deepEqual(await paylar(kolun, ist.konum), [[kol, 2]]);
      await alindi(await gonder({ ...e, id: kol }, 2, { partiId: kolun }), 2);
      await basla(kol);
      await say(kol, 2);
      assert.deepEqual([await girdi(), await netler([e.id, kol]), await netler([e.id, kol], ist.konum)], [[0, 0], [], []]);
      await denge();
    });
  }
  test('B3, E12: kol önce alır; iki koldan yalnız almamış olanın parçası geride görünür', async () => {
    const e = await emirAc(5);
    await op10(e, 5);
    const [a, b] = [await kolAyir(e.id, 1), await kolAyir(e.id, 2)];
    await alindi(await gonder({ ...e, id: a }, 1), 1);
    await alindi(await gonder(e, 2), 2);
    assert.deepEqual([await paylar(e.parti), await paylar(e.parti, e.ist.konum)], [[[e.id, 2], [a, 1]], [[b, 2], [null, 0]].filter(([, m]) => Number(m) > 0)]);
    await basla(e.id);
    await say(e.id, 2);
    assert.deepEqual([await girdi(), await paylar(e.parti)], [[1, 0], [[a, 1]]]);
    await denge();
  });
  test('B6: depo üzerinden gelen parça da teslim alınmıştır', async () => {
    const e = await emirAc(4);
    await op10(e, 4);
    await kolAyir(e.id, 2);
    await alindi(await gonder(e, 2, { hedef: { istasyonId: yer.depo.id } }), 2);
    await alindi(await gonder(e, 2, { kaynak: { istasyonId: yer.depo.id } }), 2);
    await basla(e.id);
    await say(e.id, 2);
    assert.deepEqual(await girdi(), [0, 0]);
    await denge();
  });
  test('karar 2: frezede hatalı ayrılan parça frezededir; ana iş önce kalan 3 parçasını, sonra tornadakileri sayar', async () => {
    const e = await emirAc(8);
    await op10(e, 8);
    await alindi(await gonder(e, 4), 4);
    await basla(e.id);
    const k = await ayir(e.id, 1);
    assert.deepEqual([await paylar(e.parti), await paylar(e.parti, e.ist.konum)], [[[e.id, 3], [k.kol, 1]], [[e.id, 4]]]);
    await say(e.id, 3);
    assert.deepEqual([await girdi(), await paylar(e.parti)], [[1, 0], [[k.kol, 1]]]);
    await alindi(await gonder(e, 4), 4);
    await say(e.id, 4);
    assert.deepEqual(await paylar(e.parti), [[k.kol, 1]]);
    await karar(k, 'hurda');
    assert.deepEqual(await girdi(), [0, 0]);
    await denge();
  });
  test('E7, E8: kolun yola çıkardığı parça yalnız kolun payından düşer; ana iş kapansa da kolun parçası kolundur', async () => {
    const ist = await istasyon('talasli');
    const l = await lotAc(ist.konum, 7);
    const [a, b] = [await isAc(4, ist, l), await isAc(3, ist, l)];
    await say(a.id, 4);
    await say(b.id, 3);
    for (const e of [a, b]) await bitir(e.id);
    const kol = await kolAyir(a.id, 2);
    const t = await gonder({ ...a, id: kol }, 1);
    assert.deepEqual(await paylar(l, ist.konum), [[a.id, 2], [b.id, 3], [kol, 1]]);
    await alindi(t, 1);
    assert.deepEqual([await paylar(l, ist.konum), await paylar(l)], [[[a.id, 2], [b.id, 3], [kol, 1]], [[kol, 1]]]);
    await durumYaz(a.id, 'iptal');
    assert.deepEqual((await paylar(l, ist.konum)).filter(([e]) => e !== null), [[b.id, 3], [kol, 1]]);
    await denge();
  });
  test('E11: tornaya geri taşınan parça teslim alınmıştır; kolun almadığı, üretilip hiç taşınmamış olandan sayılır', async () => {
    const e = await emirAc(4);
    await op10(e, 4);
    const kol = await kolAyir(e.id, 1);
    await alindi(await gonder(e, 3), 3);
    await alindi(await gonder(e, 1, { kaynak: { istasyonId: yer.freze.id }, hedef: { istasyonId: e.ist.id } }), 1);
    assert.deepEqual([await paylar(e.parti), await paylar(e.parti, e.ist.konum)], [[[e.id, 2]], [[e.id, 1], [kol, 1]]]);
    await denge();
  });
});
