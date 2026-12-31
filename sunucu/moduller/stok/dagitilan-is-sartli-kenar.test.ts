// 5729'un kenar durumları, üretim lotu akışı açıkken: şartlı parça öteki partinin lotunda durur. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { kilitlenmedeYinele } from '#cekirdek/kilitlenme.ts';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { emirSayim, operatorTerminaliyle } from '../uretim-emirleri/disari.ts';
import { dagitilanIsOrtami } from './dagitilan-is-ortak.test.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';
import { bakiyeDegistir, hareket } from './servis/ortak.ts';
import { hareketYaz } from './sorgular.ts';

const BOS = [0, 0, 0, 0];
describe('5729 şartlı kabul, kenar durumlar (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const t = dagitilanIsOrtami('dagitilan_sartli_kenar'), akis = { lotlu: true as const };
  const { araCevir, bol, dagit, defter, halde, kabulluKur, sayilan, say, urunToplami, yurut } = t;
  test('K6: üç parti, biri yeniden dağıtılmış', async () => {
    const { p } = await kabulluKur([8, 8, 10], { ...akis, sartli: 9 }), q = await dagit(p[2]!, [4, 6]), l = [p[0]!, p[1]!, ...q];
    for (const op of [20, 30]) for (const [i, n] of [[3, 15], [0, 8], [1, 8], [2, 4]] as const) await say(l[i]!, op, n);
    assert.deepEqual([await urunToplami(l), await halde(10), await halde(20)], [[26, 9, 0, 0], BOS, BOS]);
  });
  test('K8: iki partinin sayımı aynı anda', async () => {
    const { p } = await kabulluKur([10, 16], { ...akis, sartli: 9 });
    for (const x of p) await say(x, 20, 1);
    const sayimi = async (x: Emir, adet: number): Promise<unknown> => {
      const operator = await t.kisi('operator'), isEmriId = await t.isEmriNo(x.id, 20);
      return kilitlenmedeYinele(t.o().vt, (db) => operatorTerminaliyle(db, () => emirSayim(db, operator, x.id, sayimGovdesi.parse({ tur: 'saglam', adet }), { ilkParca: 'gerekmez', isEmriId })));
    };
    await Promise.all([sayimi(p[0]!, 9), sayimi(p[1]!, 24)]);
    for (const [i, n] of [[0, 10], [1, 25]] as const) await say(p[i]!, 30, n);
    assert.deepEqual([await urunToplami(p), await halde(10), await halde(20)], [[26, 9, 0, 0], BOS, BOS]);
    await defter();
  });
  test('K11: eldekinden çok sayılırsa yalnız fazlası eksiye düşer', async () => {
    const { p } = await kabulluKur([10, 16], { ...akis, sartli: 9 });
    await say(p[0]!, 20, 10);
    await say(p[1]!, 20, 28);
    assert.deepEqual(await halde(10), [-3, 0, 0, 0]);
  });
  test('K13: şart OP 20 ile OP 30 arasında da kaybolmaz', async () => {
    const { p } = await kabulluKur([12, 14], { ...akis, sartli: 8 });
    await say(p[0]!, 20, 21);
    await say(p[1]!, 20, 14);
    await say(p[1]!, 30, 14);
    await say(p[0]!, 30, 21);
    assert.deepEqual([await urunToplami(p), await halde(10), await halde(20)], [[26, 8, 0, 1], BOS, BOS]);
    const { p: q } = await kabulluKur([10, 16], { ...akis, sartli: 9 });
    await say(q[0]!, 20, 10);
    await say(q[1]!, 20, 25);
    await say(q[0]!, 30, 19);
    await say(q[1]!, 30, 16);
    assert.deepEqual([await urunToplami(q), await halde(20)], [[26, 9, 0, 0], BOS]);
  });
  test('K14: şartlı kabul partiler saymaya başladıktan sonra gelir', async () => {
    const { e, p } = await t.kur([10, 16], akis);
    await say(p[1]!, 20, 20);
    await yurut(e, '10ret');
    assert.equal(await araCevir(e, 10, 'sartli', 9, 'red'), 5, 'öteki 4 kırmızı OP 20 hâlindedir');
    await say(p[1]!, 20, 5);
    await say(p[0]!, 20, 10);
    for (const [i, n] of [[1, 25], [0, 10]] as const) await say(p[i]!, 30, n);
    assert.deepEqual([await urunToplami(p), await halde(10), await halde(20)], [[26, 5, 0, 4], BOS, BOS]);
  });
  test('K16: partinin payını aşan hurda kardeşin şartlısını serbest bırakmaz', async () => {
    const { p } = await kabulluKur([10, 16], { ...akis, sartli: 9 });
    await say(p[1]!, 20, 20);
    await yurut(p[1]!, '20h5');
    await say(p[0]!, 20, 10);
    assert.deepEqual((await halde(20)).slice(0, 3), [26, 0, 0], 'serbest yalnız sağlam kadardır');
    await assert.rejects(t.ayir(p[1]!.id, 1), /henüz sayılmamış adedi aşamaz/);
  });
  test('K17: parça başına kesirli ve 1’den büyük miktar', async () => {
    for (const birim of ['0.2', '0.3333', '1.1333']) {
      const { e, p } = await t.kur([10, 16], { birim, ...akis });
      await yurut(e, '10ret');
      await araCevir(e, 10, 'sartli', 40, 'red');
      for (const op of [20, 30]) for (const [i, n] of [[0, 10], [1, 25]] as const) await say(p[i]!, op, n);
      assert.deepEqual([await urunToplami(p), await halde(10), await halde(20)], [[26, 9, 0, 0], BOS, BOS], birim);
      await defter();
    }
  });
  test('K18: bölünen kol da ana işte duran şartlıyı şartıyla alır', async () => {
    for (const kat of [30, null] as const) {
      const e = await sayilan('10+26 10?9', akis), kol = await bol(e, 12, kat);
      await yurut(e, '10ret');
      assert.equal(await araCevir(e, 10, 'sartli', 9, 'red'), 9);
      await say(kol, 20, 21);
      await say(e, 20, 14);
      assert.deepEqual([await halde(10), await halde(20)], [BOS, [26, 0, 0, 9]], `katıldığı operasyon ${String(kat)}`);
    }
  });
  test('K9: karantinada ya da firmada duran şartlı parça alınmaz', async () => {
    const yerler = [["SELECT id::int FROM stok_konum WHERE tur = 'karantina' AND aktif LIMIT 1", []], ["SELECT id::int FROM stok_konum WHERE tur = 'fason' AND firma_id = $1", [await t.fasonFirma()]]] as const;
    for (const [sql, d] of yerler) {
      const { p } = await kabulluKur([10, 16], { ...akis, sartli: 9 }), { id } = (await t.o().sahip.tek<{ id: number }>(sql, [...d]))!, kisiId = (await t.kisi('yonetici')).id, statuId = t.statu.get(10)!;
      const { partiId, konumId } = (await t.o().vt.tek<{ partiId: number; konumId: number }>(
        `SELECT b.parti_id::int AS "partiId", b.konum_id::int AS "konumId" FROM stok_bakiye b JOIN stok_parti x ON x.id = b.parti_id
          WHERE x.uretim_emri_id = $1 AND b.malzeme_id = $2 AND b.kalite_durumu = 'sartli' AND b.miktar = 6`, [p[1]!.id, t.yer.hm]))!;
      await t.tx(async (db) => {
        const yer = { malzemeId: t.yer.hm, partiId, statuId, kaliteDurumu: 'sartli' as const };
        await hareketYaz(db, hareket({
          tur: 'transfer', malzemeId: yer.malzemeId, partiId, partiSecimi: 'kisi', miktar: '6', kisiId, uretimEmriId: p[1]!.id, aciklama: 'ORN', kaynakKonumId: konumId, hedefKonumId: id,
          kaynakStatuId: statuId, hedefStatuId: statuId, kaynakKaliteDurumu: 'sartli', hedefKaliteDurumu: 'sartli',
        }));
        await bakiyeDegistir(db, { ...yer, konumId, fark: -6000n });
        await bakiyeDegistir(db, { ...yer, konumId: id, fark: 6000n });
      });
      assert.match(await say(p[0]!, 20, 16), /eksiye düştü/);
      assert.equal((await t.o().sahip.tek<{ m: number }>('SELECT sum(miktar)::float AS m FROM stok_bakiye WHERE konum_id = $1 AND malzeme_id = $2', [id, t.yer.hm]))!.m, 6);
    }
  });
  test('K9: öteki partinin yola çıkmış şartlısı alınmaz', async () => {
    const { e, p } = await kabulluKur([10, 16], { ...akis, sartli: 9 }), { partiId } = (await t.o().vt.tek<{ partiId: number }>(
      "SELECT parti_id::int AS \"partiId\" FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id = $2 AND kalite_durumu = 'sartli' AND miktar = 6", [t.yer.hm, t.statu.get(10)]))!;
    await t.gonder({ ...e, id: p[1]!.id }, 6, { partiId, kaliteDurumu: 'sartli', kaynak: { istasyonId: t.yer.freze.id }, hedef: { istasyonId: t.yer.kalite.id } });
    assert.match(await say(p[0]!, 20, 16), /istasyonda 3 eksik; eksiye düştü/);
    assert.equal((await halde(10))[3], 6);
  });
  test('K12: başka işin şartlı parçasına dokunulmaz', async () => {
    const { p } = await kabulluKur([10, 16], { ...akis, sartli: 9 }), baska = await t.ac({ ...akis, baslat: 10, ortak: p[0]! });
    await yurut(baska, '10+20');
    assert.equal(await araCevir(baska, 10, 'sartli', 5), 5);
    for (const [i, n] of [[0, 10], [1, 28]] as const) await say(p[i]!, 20, n);
    const { m } = (await t.o().vt.tek<{ m: number }>(
      `SELECT sum(b.miktar)::float AS m FROM stok_bakiye b JOIN stok_parti x ON x.id = b.parti_id WHERE x.uretim_emri_id = $1 AND b.statu_id = $2 AND b.kalite_durumu = 'sartli'`, [baska.id, t.statu.get(10)]))!;
    assert.equal(m, 5);
  });
  test('partinin kendi parçası yoldaysa kardeşin şartlısı alınmaz, uyarı nedeni söyler', async () => {
    const { e, p } = await kabulluKur([10, 16], { ...akis, sartli: 9 }), { partiId } = (await t.o().vt.tek<{ partiId: number }>(
      "SELECT parti_id::int AS \"partiId\" FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id = $2 AND kalite_durumu = 'serbest' AND miktar = 10", [t.yer.hm, t.statu.get(10)]))!;
    await t.gonder({ ...e, id: p[0]!.id }, 10, { partiId, kaynak: { istasyonId: t.yer.freze.id }, hedef: { istasyonId: t.yer.kalite.id } });
    assert.match(await say(p[0]!, 20, 10), /istasyonda 7 eksik; eksiye düştü/);
    assert.deepEqual((await halde(10))[3], 6, 'kendi payındaki 3 şartlı sayılır, kardeşin 6 şartlısı durur');
    assert.match(await say(p[1]!, 20, 25), /istasyonda 3 eksik; eksiye düştü/);
    const { p: q } = await kabulluKur([10, 16], { ...akis, sartli: 9 });
    await say(q[0]!, 20, 10);
    assert.match(await say(q[1]!, 20, 27), /istasyonda 5 eksik; 3 işin öteki partisindeki şartlı kabul edilmiş parçadan alındı; 2 eksiye düştü, stok düzeltecek\./);
  });
});
