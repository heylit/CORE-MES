import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { beforeEach, describe, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { emirDurumlari, emirSayim, operatorTerminaliyle } from '../uretim-emirleri/disari.ts';
import { kararEksisiOrtami, sahipsizBirak, type Emir, type Yer } from './karar-eksisi-ortak.test.ts';
import * as sorgular from './sorgular.ts';
import { kaliteDegistir } from './servis/hareket.ts';
import { kartPaylari } from './servis/kart-payi.ts';
import { firmadakiPay } from './servis/fason-payi.ts';
import { paylaraBol } from './servis/kol-emri.ts';
import { rafaYerlestir } from './servis/rafa.ts';
import { emrinStatuPayi, kaynakPaylari } from './servis/rezerv-emri.ts';

// 4980: bölünen işin payı. Rota: OP 10 (emrin istasyonu), OP 20 ve OP 30 freze. Kolun parçası bölündüğü emrin adıyla durur; aynı lotta başka emrin
// parçası da olabilir. Veriler uydurmadır (ORN-).
describe('stok: bölünen işin payı (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { yer, alindi, ayir, basla, bitir, denge, durum, ekle, emirAc, fasonFirma, gonder, istasyon, istek, karar, kisi, kisiler, kismiFason, kolAyir, makineEkle, o, olur, op10, reworkYap, say, statu, tx,
    yeniFreze } = kararEksisiOrtami('stokkolpayi');
  beforeEach(yeniFreze);

  const lotAc = async (konum: number, miktar: number): Promise<number> => {
    await olur(istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: yer.hm, miktar: String(miktar), konumId: konum }] }));
    return ekle('SELECT max(id)::int AS id FROM stok_parti WHERE malzeme_id = $1', [yer.hm]);
  };
  // Aynı istasyonda birden çok iş açık kalabilsin.
  const ayriMakine = async (id: number, ist: Yer): Promise<void> => {
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $2 WHERE uretim_emri_id = $1 AND op_no = 10', [id, await makineEkle(ist.id)]);
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $2 WHERE uretim_emri_id = $1 AND op_no IN (20, 30)', [id, await makineEkle(yer.freze.id)]);
  };
  const isAc = async (adet: number, ist: Yer, parti: number): Promise<Emir> => { const e = await emirAc(adet, { ist, parti }); await ayriMakine(e.id, ist); await basla(e.id); return e; };
  // İki lot: ilkinde A'nın 2, B'nin 1 parçası; ikincisinde A'nın 2 parçası. Hepsi frezede teslim alınmış, iki iş de OP 20'de açık.
  const ikiLot = async (bAdet = 1, ikinci = 2) => {
    const ist = await istasyon('talasli');
    const [l1, l2] = [await lotAc(ist.konum, 2 + bAdet), await lotAc(ist.konum, ikinci)];
    const [a, b] = [await isAc(2 + ikinci, ist, l1), await isAc(bAdet, ist, l1)];
    await say(a.id, 2);
    await say(b.id, bAdet);
    await say(a.id, ikinci);
    for (const e of [a, b]) await bitir(e.id);
    return { a, b, l1, l2, ist };
  };
  const frezede = async () => {
    const x = await ikiLot();
    await alindi(await gonder(x.a, 2, { partiId: x.l1 }), 2);
    await alindi(await gonder(x.b, 1, { partiId: x.l1 }), 1);
    await alindi(await gonder(x.a, 2, { partiId: x.l2 }), 2);
    for (const e of [x.a, x.b]) await basla(e.id);
    return x;
  };
  // Ailenin (iş ve kolları) frezedeki OP 10 neti, lot başına; sıfır olan gelmez.
  const netler = async (emirler: readonly number[], konum = yer.freze.konum): Promise<[number | null, number][]> =>
    (await o().vt.sorgu<{ p: number | null; m: string }>(
      `SELECT parti AS p, sum(m)::text AS m FROM (
         SELECT COALESCE(hedef_parti_id, parti_id) AS parti, miktar AS m FROM stok_hareketi WHERE uretim_emri_id = ANY($1::int[]) AND malzeme_id = $2 AND hedef_konum_id = $3 AND hedef_statu_id = $4
         UNION ALL SELECT parti_id, -miktar FROM stok_hareketi WHERE uretim_emri_id = ANY($1::int[]) AND malzeme_id = $2 AND kaynak_konum_id = $3 AND kaynak_statu_id = $4) x
        GROUP BY 1 HAVING sum(m) <> 0 ORDER BY 1`, [[...emirler], yer.hm, konum, statu.get(10)])).map((x) => [x.p, Number(x.m)]);
  // Satırın payları: [emir, miktar], emirsiz kalan null.
  const paylar = async (partiId: number, konumId = yer.freze.konum, kaliteDurumu: KaliteDurumu = 'serbest'): Promise<[number | null, number][]> => {
    const b = await o().vt.tek<{ m: string }>('SELECT miktar::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND parti_id = $3 AND statu_id = $4 AND kalite_durumu = $5', [yer.hm, konumId, partiId, statu.get(10), kaliteDurumu]);
    const y = await o().vt.tek<{ m: string }>("SELECT COALESCE(sum(miktar), 0)::text AS m FROM stok_teslim WHERE durum = 'yolda' AND malzeme_id = $1 AND kaynak_konum_id = $2 AND parti_id = $3 AND kalite_durumu = $4", [yer.hm, konumId, partiId, kaliteDurumu]);
    const k = { malzemeId: yer.hm, statuId: statu.get(10)!, konumId, partiId, kaliteDurumu, serbest: String(Number(b?.m ?? 0) - Number(y!.m)) };
    if (Number(k.serbest) <= 0) return [];
    return (await kaynakPaylari(o().vt, [k]))(k).filter((x) => x.miktar > 0n).map((x) => [x.uretimEmriId, Number(x.miktar) / 1000]);
  };
  const girdi = async (): Promise<number[]> => (await durum()).girdi;
  // Emrin sarfındaki ya da çevirmesindeki hareket sayısı, satır (lot) başına en çok bir.
  const sonHareketler = (once: number) => o().vt.sorgu<{ e: number; p: number | null; m: string }>(
    'SELECT uretim_emri_id AS e, parti_id AS p, miktar::text AS m FROM stok_hareketi WHERE id > $1 AND malzeme_id = $2 AND kaynak_statu_id = $3 ORDER BY id', [once, yer.hm, statu.get(10)]);
  const sonId = () => ekle('SELECT COALESCE(max(id), 0)::int AS id FROM stok_hareketi');
  const kartAc = (emir: number, partiId: number) => ekle(
    'INSERT INTO stok_refakat_partisi (uretim_emri_id, sira, malzeme_id, parti_id, acan_kisi_id) VALUES ($1, $2, $3, $4, $5) RETURNING id', [emir, 50 + partiId, yer.hm, partiId, kisiler.get('yonetici')]);
  // Kartı okutularak sayılan parçanın çıktığı lotlar: [lot, miktar].
  const kartla = async (emir: number, adet: number, refakatPartisiId: number): Promise<[number | null, number][]> => {
    const [op, once] = [await kisi('operator'), await sonId()];
    await tx((db) => operatorTerminaliyle(db, () => emirSayim(db, op, emir, sayimGovdesi.parse({ tur: 'saglam', adet, refakatPartisiId }), { ilkParca: 'gerekmez' })));
    return (await sonHareketler(once)).map((x) => [x.p, Number(x.m)]);
  };
  const durumYaz = (id: number, d: 'iptal' | 'bitti') => o().sahip.tx(async (db: Db) => {
    await db.sorgu('ALTER TABLE uretim_emri DISABLE TRIGGER USER');
    await db.sorgu("UPDATE uretim_emri SET durum = $2, bitis = CASE WHEN $2 = 'bitti' THEN now() END, saglam_adet = CASE WHEN $2 = 'bitti' THEN adet END, iptal = CASE WHEN $2 = 'iptal' THEN now() END WHERE id = $1", [id, d]);
    await db.sorgu('ALTER TABLE uretim_emri ENABLE TRIGGER USER');
  });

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

  // İş iptal olur, yerde kalan parçası hiçbir işin olmaz.
  const sahipsizIptal = async (id: number): Promise<void> => { await durumYaz(id, 'iptal'); await sahipsizBirak(o().vt, id, kisiler.get('yonetici')!); };
  // İlk lotta hiçbir işin olmayan 1 parça, ikinci lotta A'nın 2 parçası daha var.
  const artikli = async () => { const x = await frezede(); await sahipsizIptal(x.b.id); return x; };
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

  // Aynı anda koşan iki iş: "yeniden sayın" ya da kilit reddi kabuldür, tekrarında geçer.
  const birlikte = async (isler: readonly (() => Promise<unknown>)[]): Promise<void> => {
    const c = await Promise.allSettled(isler.map((f) => f()));
    for (const [i, x] of c.entries()) if (x.status === 'rejected') { assert.match(String(x.reason), /yeniden|meşgul/); await isler[i]!(); }
  };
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
  // Aynı pay her okumada: sepet ve gönderme sınırı, fason, kart, sayım indirme.
  test('Risk R7: kolun harcadığı parça gönderme sınırında, rafa kaldırmada ve kartta da ana işin payından düşmüştür', async () => {
    const ist = await istasyon('talasli');
    const l = await lotAc(ist.konum, 7);
    const [a, b] = [await isAc(4, ist, l), await isAc(3, ist, l)];
    await say(a.id, 4);
    await say(b.id, 3);
    for (const e of [a, b]) { await bitir(e.id); await alindi(await gonder(e, e === a ? 4 : 3, { partiId: l }), e === a ? 4 : 3); await basla(e.id); }
    const k = await ayir(a.id, 1);
    await karar(k, 'hurda');
    assert.deepEqual(await paylar(l), [[a.id, 3], [b.id, 3]]);
    const geri = (e: Emir, miktar: number) => istek('yonetici', 'POST', '/stok/teslimler/gonder', { malzemeId: yer.hm, partiId: l, statuId: statu.get(10), miktar: String(miktar), uretimEmriId: e.id,
      kaynak: { istasyonId: yer.freze.id }, hedef: { istasyonId: yer.depo.id }, kartOnayi: true, not: null, kaynakKimligi: randomUUID() });
    for (const e of [a, b]) assert.equal((await geri(e, 4)).durum, 400, 'payından çoğu gönderilmez');
    const netleri = await paylaraBol(o().vt, await sorgular.yerdekiEmirNetleri(o().vt, { malzemeId: yer.hm, konumId: yer.freze.konum, partiId: l, statuId: statu.get(10)!, kaliteDurumu: 'serbest' }));
    assert.deepEqual([...netleri], [[a.id, 3000n], [b.id, 3000n]]);
    for (const e of [a, b]) await olur(geri(e, 3));
    await denge();
  });
  test('Risk R7: kendi kartı olan açık kolun harcadığı parça ana işin kartında görünmez', async () => {
    const ist = await istasyon('talasli');
    const l = await lotAc(ist.konum, 7);
    const [a, b] = [await isAc(4, ist, l), await isAc(3, ist, l)];
    for (const [e, n] of [[a, 4], [b, 3]] as const) { await say(e.id, n); await bitir(e.id); await alindi(await gonder(e, n, { partiId: l }), n); await basla(e.id); }
    const kol = await kolAyir(a.id, 1);
    await kartAc(kol, l);
    await basla(kol);
    await say(kol, 1);
    const satir = { konumId: yer.freze.konum, konumTur: 'istasyon', statuId: statu.get(10)!, kaliteDurumu: 'serbest' as const };
    const payi = async (emir: number) => (await kartPaylari(o().vt, { id: 0, malzemeId: yer.hm, partiId: l, uretimEmriId: emir } as Parameters<typeof kartPaylari>[1]))(satir, 6000n)?.pay;
    assert.deepEqual([await payi(a.id), await payi(b.id)], [3000n, 3000n]);
  });
  test('Risk R7: firmadaki pay hesabında da kolun harcadığı ana işten düşer, öteki işin parçası ona sayılmaz', async () => {
    const { a, b, l1 } = await frezede();
    const k = await ayir(a.id, 1);
    await karar(k, 'hurda');
    const b1 = { malzemeId: yer.hm, konumId: yer.freze.konum, partiId: l1, statuId: statu.get(10)!, kaliteDurumu: null };
    assert.deepEqual([await firmadakiPay(o().vt, b1, 2000n, [a.id]), await firmadakiPay(o().vt, b1, 2000n, [b.id])], [1000n, 1000n]);
  });
  test('B2: ana işin yola çıkardığı lot kola ayrılmaz; kolunki geride duran lottur', async () => {
    const ist = await istasyon('talasli');
    const [l1, l2] = [await lotAc(ist.konum, 2), await lotAc(ist.konum, 2)];
    const e = await isAc(4, ist, l1);
    for (const n of [2, 2]) await say(e.id, n);
    await bitir(e.id);
    const kol = await kolAyir(e.id, 2);
    const t = await gonder(e, 2, { partiId: l2 });
    assert.deepEqual([await paylar(l1, ist.konum), await paylar(l2, ist.konum)], [[[kol, 2]], []]);
    await alindi(t, 2);
    assert.deepEqual([await paylar(l1, ist.konum), await paylar(l2)], [[[kol, 2]], [[e.id, 2]]]);
    await denge();
  });
  test('Risk R7: ana işin sayısı, kolun aynı istasyondan fasona götürdüğü parçanın altına indirilemez; öteki işin parçası sayılmaz', async () => {
    const { a, b, l1, l2, ist } = await ikiLot(5);
    await kismiFason(a.id, 2, await fasonFirma());
    assert.deepEqual([await paylar(l1, ist.konum), await paylar(l2, ist.konum)], [[[b.id, 5]], [[a.id, 2]]]);
    const sayimlar = await o().vt.sorgu<{ id: number }>("SELECT k.id FROM uretim_sayimi k JOIN uretim_emirleri_is_emri i ON i.id = k.is_emri_id WHERE i.uretim_emri_id = $1 AND i.op_no = 10 AND k.tur = 'saglam' ORDER BY k.id", [a.id]);
    const sifirla = (sayimId: number) => istek<{ mesaj?: string }>('yonetici', 'POST', `/adimli-emirler/${String(a.id)}/elle-duzeltme`, { sayimId, adet: 0, hurdaNedeniId: null, neden: 'ORN düzeltme' });
    await olur(sifirla(sayimlar[0]!.id));
    const ret = await sifirla(sayimlar[1]!.id);
    assert.deepEqual([ret.durum, /^OP 10: 2 adet bu istasyondan ayrıldı/u.test(ret.govde.mesaj ?? '')], [400, true], JSON.stringify(ret.govde));
    assert.deepEqual(await netler([b.id], ist.konum), [[l1, 5]]);
    await denge();
  });
  test('Risk R7: kolun depodan gönderdiği parça rafa kaldırmada öteki işin değil ana işin payından düşer', async () => {
    const { a, b, l1, ist } = await ikiLot(3);
    for (const [e, n] of [[a, 2], [b, 3]] as const) await alindi(await gonder(e, n, { partiId: l1, kaynak: { istasyonId: ist.id }, hedef: { istasyonId: yer.depo.id } }), n);
    const kol = await kolAyir(a.id, 1);
    await alindi(await gonder({ ...a, id: kol }, 1, { partiId: l1, kaynak: { istasyonId: yer.depo.id }, hedef: { istasyonId: yer.freze.id } }), 1);
    const raf = await ekle("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'ORN-RAF-KP', 'depo_zemini' FROM stok_depo WHERE kod = 'ANA' RETURNING id");
    const bakiyeId = await ekle('SELECT id FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND parti_id = $3 AND statu_id = $4', [yer.hm, yer.depo.konum, l1, statu.get(10)]);
    const once = await sonId();
    await tx((db) => rafaYerlestir(db, kisiler.get('yonetici')!, { bakiyeId, hedefKonumId: raf, miktar: '4' }));
    assert.deepEqual((await sonHareketler(once)).map((x) => [x.e, Number(x.m)]), [[a.id, 1], [b.id, 3]]);
    await denge();
  });
  test('Risk R1, R2: kolun açık eksisi varken ana işin payı ve eksisi değişmez; kolun parçası bir kez düşer', async () => {
    const e = await emirAc(8);
    await op10(e, 8);
    const kol = await kolAyir(e.id, 2);
    await alindi(await gonder(e, 4), 4);
    await basla(e.id);
    const k = await ayir(e.id, 1);
    await karar(k, 'hurda');
    await say(e.id, 3);
    // Kol almadan sayar: eksi kolundur, tornadaki 2 parça onundur.
    await basla(kol);
    await say(kol, 2);
    const okunan = async () => {
      const eksi = async (id: number) => (await emrinStatuPayi(o().vt, yer.hm, statu.get(10)!, id)).eksi;
      return [await paylar(e.parti), await paylar(e.parti, e.ist.konum), (await girdi())[1], await eksi(e.id), await eksi(kol)];
    };
    assert.deepEqual(await okunan(), [[], [[e.id, 2], [kol, 2]], -2, 0n, 2000n]);
    // Teslim alınca kolun eksisi kendi parçasından kapanır (4748); ana işinki durur.
    await alindi(await gonder(e, 2), 2);
    assert.deepEqual(await okunan(), [[[e.id, 2]], [], 0, 0n, 0n]);
    await say(e.id, 2);
    assert.deepEqual([await girdi(), await netler([e.id, kol, k.kol]), await netler([e.id, kol], e.ist.konum)], [[0, 0], [], []]);
    await denge();
  });
  test('kol önce kendi aldığı lotu, sonra ana işin aynı istasyondaki parçasını harcar', async () => {
    const { a, l1, l2 } = await ikiLot(1, 3);
    const kol = await kolAyir(a.id, 2);
    await alindi(await gonder(a, 2, { partiId: l1 }), 2);
    await alindi(await gonder({ ...a, id: kol }, 2, { partiId: l2 }), 2);
    await basla(kol);
    const once = await sonId();
    await say(kol, 1);
    await say(kol, 1);
    assert.deepEqual((await sonHareketler(once)).map((x) => [x.p, Number(x.m)]), [[l2, 1], [l2, 1]]);
    assert.deepEqual(await paylar(l1), [[a.id, 2]]);
    await denge();
  });
  test('kol ana işin aynı istasyondaki lotunun kartını okutursa o lot gider', async () => {
    const { a, l1, l2 } = await ikiLot(1, 3);
    const kol = await kolAyir(a.id, 2);
    await alindi(await gonder(a, 2, { partiId: l1 }), 2);
    await alindi(await gonder({ ...a, id: kol }, 1, { partiId: l2 }), 1);
    await basla(kol);
    assert.deepEqual([await kartla(kol, 1, await kartAc(kol, l1)), await paylar(l2)], [[[l1, 1]], [[kol, 1]]]);
    await denge();
  });
  test('Risk R5: kardeş koldan hatalı ayrılanın hurdası, ana işin değil ayrıldığı kolun payından düşer', async () => {
    const e = await emirAc(5);
    await op10(e, 5);
    const kol = await kolAyir(e.id, 3);
    await alindi(await gonder({ ...e, id: kol }, 3), 3);
    await alindi(await gonder(e, 2), 2);
    await basla(kol);
    const k = await ayir(kol, 1);
    assert.deepEqual(await paylar(e.parti), [[e.id, 2], [kol, 2], [k.kol, 1]], 'karar beklerken de ayrıldığı koldandır');
    await karar(k, 'hurda');
    assert.deepEqual(await paylar(e.parti), [[e.id, 2], [kol, 2]]);
    await denge();
  });
  test('Risk R5: koldan ayrılan hatalının payı kolun lotundadır, iptal işin eski lottaki artığında değil', async () => {
    const { a, b, l1, l2 } = await ikiLot(1, 3);
    const kol = await kolAyir(a.id, 3);
    await alindi(await gonder({ ...a, id: kol }, 3, { partiId: l2 }), 3);
    await alindi(await gonder(b, 1, { partiId: l1 }), 1);
    await durumYaz(b.id, 'iptal');
    await basla(kol);
    const k = await ayir(kol, 1);
    assert.deepEqual([await paylar(l1), await paylar(l2)], [[[b.id, 1]], [[kol, 2], [k.kol, 1]]]);
  });
  test('Risk R6: teslim alınıp geri alınan parça teslim alınmış sayılmaz; kolunki tornada üretilenden ayrılır', async () => {
    const e = await emirAc(4);
    await op10(e, 4);
    const kol = await kolAyir(e.id, 2);
    await alindi(await gonder(e, 2), 2);
    const hareketId = await ekle('SELECT max(id)::int AS id FROM stok_hareketi WHERE malzeme_id = $1 AND hedef_konum_id = $2', [yer.hm, yer.freze.konum]);
    assert.deepEqual([await paylar(e.parti), await paylar(e.parti, e.ist.konum)], [[[e.id, 2]], [[kol, 2]]]);
    await olur(istek('yonetici', 'POST', `/stok/hareketler/${String(hareketId)}/geri-al`, { aciklama: 'ORN deneme' }));
    assert.deepEqual([await paylar(e.parti), await paylar(e.parti, e.ist.konum)], [[], [[e.id, 2], [kol, 2]]]);
    await denge();
  });
  test('Risk R6: tornaya geri taşınması geri alınan parça tornada üretilmiş sayılır; kolunki oradan ayrılır', async () => {
    const e = await emirAc(5);
    await op10(e, 5);
    await alindi(await gonder(e, 2), 2);
    await alindi(await gonder(e, 1, { kaynak: { istasyonId: yer.freze.id }, hedef: { istasyonId: e.ist.id } }), 1);
    const hareketId = await ekle('SELECT max(id)::int AS id FROM stok_hareketi WHERE malzeme_id = $1 AND hedef_konum_id = $2', [yer.hm, e.ist.konum]);
    await olur(istek('yonetici', 'POST', `/stok/hareketler/${String(hareketId)}/geri-al`, { aciklama: 'ORN deneme' }));
    const kol = await kolAyir(e.id, 3);
    assert.deepEqual([await paylar(e.parti), await paylar(e.parti, e.ist.konum)], [[[e.id, 2]], [[kol, 3]]]);
    await denge();
  });
  test('ana iş eski lotu, almamış kol yeni lotu alır; kolun yola çıkardığı, çıktığı lottan düşer', async () => {
    const { a, b, l1, l2, ist } = await ikiLot();
    const kol = await kolAyir(a.id, 2);
    assert.deepEqual([await paylar(l1, ist.konum), await paylar(l2, ist.konum)], [[[a.id, 2], [b.id, 1]], [[kol, 2]]]);
    await gonder({ ...a, id: kol }, 1, { partiId: l1 });
    assert.deepEqual([await paylar(l1, ist.konum), await paylar(l2, ist.konum)], [[[a.id, 1], [b.id, 1]], [[a.id, 1], [kol, 1]]]);
  });
  test('Risk R8: ana iş ve kolu iki ayrı satırdan, öteki iş ana işin satırından aynı anda sayar; herkes kendi parçasını harcar', async () => {
    for (let tur = 0; tur < 3; tur += 1) {
      await yeniFreze();
      const { a, b, l1, l2 } = await ikiLot();
      const kol = await kolAyir(a.id, 2);
      await alindi(await gonder(a, 2, { partiId: l1 }), 2);
      await alindi(await gonder(b, 1, { partiId: l1 }), 1);
      await alindi(await gonder({ ...a, id: kol }, 2, { partiId: l2 }), 2);
      for (const id of [a.id, b.id, kol]) await basla(id);
      const once = await sonId();
      const isler = [() => say(a.id, 2), () => say(kol, 2), () => say(b.id, 1)];
      await birlikte([...isler.slice(tur), ...isler.slice(0, tur)]);
      assert.deepEqual((await sonHareketler(once)).map((x) => [x.e, x.p, Number(x.m)]).sort(([x], [y]) => Number(x) - Number(y)), [[a.id, l1, 2], [b.id, l1, 1], [kol, l2, 2]]);
      assert.deepEqual([await girdi(), await netler([a.id, kol]), await netler([b.id])], [[0, 0], [], []]);
      await denge();
    }
  });
  test('E20, G1: pay okumasının sorgu sayısı emir ve kol sayısıyla artmaz', async () => {
    const e = await emirAc(8);
    await op10(e, 8);
    const olc = async (): Promise<number> => {
      let s = 0;
      const sayan = new Proxy(o().vt as Db, { get: (h, ad, alici) => {
        const d = Reflect.get(h, ad, alici) as unknown;
        return typeof d !== 'function' ? d : (...x: unknown[]) => { if (ad === 'sorgu' || ad === 'tek') s += 1; return (d as (...y: unknown[]) => unknown).apply(h, x); };
      } });
      await emrinStatuPayi(sayan, yer.hm, statu.get(10)!, e.id);
      return s;
    };
    const kolsuz = await olc();
    await kolAyir(e.id, 1);
    const bir = await olc();
    for (let i = 0; i < 4; i += 1) await kolAyir(e.id, 1);
    assert.deepEqual([bir, await olc()], [kolsuz, kolsuz]);
  });
});
