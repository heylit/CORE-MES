import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import { islemKilidiAl } from '#cekirdek/kilit.ts';
import { kilitteBekleyenler } from '../../test-ortak.ts';
import { kararEksisiOrtami, type Emir, type Teslim } from './karar-eksisi-ortak.test.ts';
import { bakiyeDegistir, hareket } from './servis/ortak.ts';
import { teslimAl } from './servis/uretim.ts';
import * as sorgular from './sorgular.ts';

// 4940: iki emrin lotsuz parçası aynı istasyonda, aynı satırda durur. A parçasını (OP 10) teslim almadan OP 20'de saymış, eksiye düşmüştür;
// C, hammaddesi gelmeden OP 10'da saydığı lotsuz parçasını aynı istasyona getirmiştir. Veriler uydurmadır (ORN-).
describe('stok: ortak lotsuz satırda iki emrin parçası (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { yer, alindi, ayir, basla, bitir, denge, emirAc, gonder, istasyon, istek, kisi, kisiler, kolAyir, makineEkle, o, olur, op10, op30, say, statu, surumu, tx, urunuGonder, yeniFreze } = kararEksisiOrtami('stokortaklotsuz');

  // Aynı istasyonda aynı anda birden çok iş açık kalabilsin.
  const ayriMakine = async (id: number): Promise<unknown> => o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $2 WHERE uretim_emri_id = $1 AND op_no IN (20, 30)', [id, await makineEkle(yer.freze.id)]);
  const lotsuzGetir = async (c: Emir, adet: number): Promise<void> => alindi(await gonder({ ...c, parti: 0 }, adet, { partiId: null }), adet);
  // A: `alinan`ı teslim alınmış, `adet` sayılmış. Dönen teslim yoldaki kalandır.
  const eksili = async (adet: number, alinan = 0): Promise<{ e: Emir; t: Teslim }> => {
    const e = await emirAc(adet);
    await op10(e, adet);
    if (alinan > 0) await alindi(await gonder(e, alinan), alinan);
    const t = await gonder(e, adet - alinan);
    await ayriMakine(e.id);
    await basla(e.id);
    await say(e.id, adet);
    return { e, t };
  };
  // C: hammaddesi yolda, parçası lotsuz. ham: hammaddesinin teslimi.
  const lotsuzParcali = async (adet: number): Promise<{ e: Emir; ham: Teslim }> => {
    const e = await emirAc(adet, { hamYeri: yer.depo });
    const ham = await gonder(e, adet, { statuId: null, kaynak: { istasyonId: yer.depo.id }, hedef: { istasyonId: e.ist.id } });
    await op10(e, adet);
    await lotsuzGetir(e, adet);
    await ayriMakine(e.id);
    return { e, ham };
  };
  const ortak = async (a: number, c: number) => { await yeniFreze(); return { a: await eksili(a), c: await lotsuzParcali(c) }; };
  // Emrin hareketlerinden net: frezedeki OP 10, bütün yerlerdeki OP 20, her biri [lotlu, lotsuz]; kendi istasyonundaki lotsuz hammadde.
  const net = async (e: Emir | number) => {
    const [id, ist] = typeof e === 'number' ? [e, 0] : [e.id, e.ist.konum];
    const l = await o().vt.sorgu<{ yer: string; l: boolean; m: string }>(
      `SELECT CASE WHEN statu = $3 AND konum = $4 THEN 'op10' WHEN statu = $5 THEN 'op20' WHEN statu IS NULL AND konum = $6 THEN 'ham' END AS yer, lotlu AS l, sum(m)::text AS m FROM (
         SELECT hedef_konum_id AS konum, hedef_statu_id AS statu, parti_id IS NOT NULL AS lotlu, miktar AS m FROM stok_hareketi WHERE uretim_emri_id = $1 AND malzeme_id = $2 AND hedef_konum_id IS NOT NULL
         UNION ALL SELECT kaynak_konum_id, kaynak_statu_id, parti_id IS NOT NULL, -miktar FROM stok_hareketi WHERE uretim_emri_id = $1 AND malzeme_id = $2 AND kaynak_konum_id IS NOT NULL) x
        GROUP BY 1, 2`, [id, yer.hm, statu.get(10), yer.freze.konum, statu.get(20), ist]);
    const al = (y: string) => [true, false].map((lotlu) => Number(l.find((x) => x.yer === y && x.l === lotlu)?.m ?? 0));
    return { op10: al('op10'), op20: al('op20'), ham: al('ham')[1]! };
  };
  // Lotsuz OP 10 satırı; satır yoksa null.
  const satir = async (): Promise<number | null> => {
    const b = await o().vt.tek<{ m: string }>("SELECT miktar::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id = $3 AND parti_id IS NULL AND kalite_durumu = 'serbest'", [yer.hm, yer.freze.konum, statu.get(10)]);
    return b === null ? null : Number(b.m);
  };
  // Emirsiz giriş (sayım fazlası) ya da çıkış: lotsuz OP 10 satırı değişir, emirlerin neti değişmez.
  const emirsiz = async (fark: number): Promise<void> => {
    const kisiId = kisiler.get('yonetici')!;
    const [konumId, statuId, miktar] = [yer.freze.konum, statu.get(10)!, String(Math.abs(fark))];
    await tx(async (db) => {
      await sorgular.hareketYaz(db, hareket(fark > 0
        ? { tur: 'sayim_fazla', malzemeId: yer.hm, miktar, kisiId, hedefKonumId: konumId, hedefStatuId: statuId }
        : { tur: 'sayim_eksik', malzemeId: yer.hm, miktar, kisiId, kaynakKonumId: konumId, kaynakStatuId: statuId }));
      await bakiyeDegistir(db, { malzemeId: yer.hm, konumId, partiId: null, statuId, fark: BigInt(fark) * 1000n });
    });
  };
  const durumYaz = (id: number, durum: string) => o().sahip.tx(async (db: Db) => {
    await db.sorgu('ALTER TABLE uretim_emri DISABLE TRIGGER USER');
    await db.sorgu(`UPDATE uretim_emri SET durum = $2, bitis = CASE WHEN $2 = 'bitti' THEN now() END, saglam_adet = CASE WHEN $2 = 'bitti' THEN adet END, iptal = CASE WHEN $2 = 'iptal' THEN now() END WHERE id = $1`, [id, durum]);
    await db.sorgu('ALTER TABLE uretim_emri ENABLE TRIGGER USER');
  });
  const ACIK = (n: number) => ({ op10: [0, -n], op20: [0, n], ham: 0 });
  const KAPALI = (n: number) => ({ op10: [0, 0], op20: [n, 0], ham: 0 });
  const YERINDE = (n: number) => ({ op10: [0, n], op20: [0, 0], ham: -n });
  const LOTLU = (n: number) => ({ op10: [n, 0], op20: [0, 0], ham: 0 });
  const hareketSayisi = async (): Promise<number> => Number((await o().vt.tek<{ n: string }>('SELECT count(*)::text AS n FROM stok_hareketi WHERE malzeme_id = $1', [yer.hm]))!.n);

  test('K5, K6, K7, K8: A nın lotu gelince A kapanır, C nin parçası yerinde kalır; C nin hammaddesi hangi sırayla gelirse gelsin kendi parçasını bulur', async () => {
    for (const [a, c] of [[2, 3], [2, 2], [3, 1]] as const) for (const once of ['a', 'c'] as const) {
      const x = await ortak(a, c);
      assert.deepEqual([await net(x.a.e), await net(x.c.e), await satir()], [ACIK(a), YERINDE(c), c === a ? null : c - a]);
      if (once === 'c') {
        await alindi(x.c.ham, c);
        assert.deepEqual([await net(x.a.e), await net(x.c.e)], [ACIK(a), LOTLU(c)]);
        await alindi(x.a.t, a);
      } else {
        await alindi(x.a.t, a);
        assert.deepEqual([await net(x.a.e), await net(x.c.e)], [KAPALI(a), YERINDE(c)]);
        await alindi(x.c.ham, c);
      }
      assert.deepEqual([await net(x.a.e), await net(x.c.e), await satir()], [KAPALI(a), LOTLU(c), null], `${String(a)} ${String(c)} ${once}`);
    }
  });
  test('H1: lot parça parça gelince eksi o kadar kapanır', async () => {
    await yeniFreze();
    const a = await emirAc(2);
    await op10(a, 2);
    const t = [await gonder(a, 1), await gonder(a, 1)];
    await basla(a.id);
    await say(a.id, 2);
    const c = await lotsuzParcali(3);
    await alindi(t[0]!, 1);
    assert.deepEqual([await net(a), await net(c.e)], [{ op10: [0, -1], op20: [1, 1], ham: 0 }, YERINDE(3)]);
    await alindi(t[1]!, 1);
    assert.deepEqual([await net(a), await net(c.e)], [KAPALI(2), YERINDE(3)]);
  });
  test('H5: parçası duran öteki emir iptal edilmişse de A nın eksisi görünür', async () => {
    const x = await ortak(2, 3);
    await durumYaz(x.c.e.id, 'iptal');
    await alindi(x.a.t, 2);
    assert.deepEqual([await net(x.a.e), await net(x.c.e)], [KAPALI(2), YERINDE(3)]);
  });
  test('K9: C nin parçası yoldayken A bütün eksisiyle kapanır; C nin teslimi alınabilir', async () => {
    const x = await ortak(2, 5);
    const yolda = await gonder({ ...x.c.e, ist: yer.freze }, 3, { partiId: null, hedef: { istasyonId: yer.depo.id } });
    await alindi(x.a.t, 2);
    assert.deepEqual([await net(x.a.e), await satir()], [KAPALI(2), 5]);
    await alindi(yolda, 3);
    assert.deepEqual([(await net(x.c.e)).op10, await satir()], [[0, 2], 2]);
  });
  test('K10: iki emir eksideyken her lot kendi emrini kapatır', async () => {
    const x = await ortak(2, 3);
    const b = await eksili(2);
    await alindi(b.t, 2);
    assert.deepEqual([await net(b.e), await net(x.a.e), await net(x.c.e)], [KAPALI(2), ACIK(2), YERINDE(3)]);
    await alindi(x.a.t, 2);
    assert.deepEqual([await net(x.a.e), await net(x.c.e), await satir()], [KAPALI(2), YERINDE(3), 3]);
  });
  test('K11, K20, K21, K22: sayım farkı eksiyi kapattığı kadar kapanmış sayılır; en çok ailenin kendi eksisi kapanır', async () => {
    for (const [c, fark, kapanan] of [[0, 2, 0], [3, 2, 0], [3, 1, 1], [3, -1, 2], [3, -4, 2]] as const) {
      await yeniFreze();
      const a = await eksili(2);
      const x = c === 0 ? null : await lotsuzParcali(c);
      await emirsiz(fark);
      await alindi(a.t, 2);
      assert.deepEqual(await net(a.e), { op10: [2 - kapanan, kapanan - 2], op20: [kapanan, 2 - kapanan], ham: 0 }, `${String(c)} ${String(fark)}`);
      if (x !== null) assert.deepEqual(await net(x.e), YERINDE(c));
    }
  });
  test('sayımla kapanmış eksi, öteki emir C nin parçasını kendi adıyla kullanınca yeniden açık görünmez', async () => {
    await yeniFreze();
    const a = await eksili(2);
    await emirsiz(2);
    await lotsuzParcali(2);
    const d = await emirAc(2);
    await ayriMakine(d.id);
    await basla(d.id);
    await say(d.id, 2);
    await bitir(d.id);
    await basla(d.id);
    await say(d.id, 2);
    const once = await net(a.e);
    await alindi(a.t, 2);
    assert.deepEqual([once, await net(a.e)], [ACIK(2), { op10: [2, -2], op20: [0, 2], ham: 0 }]);
  });
  test('K19: C nin parçasından emirsiz çıkan kadarı bulunmaz; olmayan parça lotlanmaz', async () => {
    const x = await ortak(2, 3);
    await emirsiz(-2);
    assert.equal(await satir(), -1);
    await alindi(x.c.ham, 3);
    assert.deepEqual([await net(x.a.e), await net(x.c.e)], [ACIK(2), { op10: [1, 2], op20: [0, 0], ham: -2 }]);
    await alindi(x.a.t, 2);
    assert.deepEqual([await net(x.a.e), await satir()], [KAPALI(2), 0 || null]);
  });
  test('K12: A nın ürünü son adımda sarf edilmişse çıkışı lotuyla yeniden yazılır', async () => {
    const x = await ortak(2, 3);
    await op30(x.a.e.id, 2);
    await alindi(x.a.t, 2);
    assert.deepEqual([(await net(x.a.e)).op10, (await net(x.a.e)).op20, await net(x.c.e)], [[0, 0], [0, 0], YERINDE(3)]);
    const l = await o().vt.sorgu("SELECT parti_id IS NOT NULL AS l, sum(miktar)::int AS m FROM stok_hareketi h WHERE malzeme_id = $1 AND uretim_emri_id = $2 AND tur = 'cikis' AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id) GROUP BY 1", [yer.hm, x.a.e.id]);
    assert.deepEqual(l, [{ l: true, m: 2 }]);
  });
  test('ürünü yoldayken son adımda sarf edilmiş emrin çıkışı, öteki emrin aynı satırdaki ürünüyle gelmiş sayılmaz', async () => {
    await yeniFreze();
    const son = await istasyon('talasli');
    const urunu = async (id: number, adet: number): Promise<Teslim> => { await bitir(id); return urunuGonder(id, adet, son); };
    const sayan = async (adet: number): Promise<{ e: Emir; t: Teslim }> => {
      const e = await emirAc(adet, { op30: son });
      await op10(e, adet);
      const t = await gonder(e, adet);
      await ayriMakine(e.id);
      await basla(e.id);
      await say(e.id, adet);
      return { e, t };
    };
    const a = await sayan(2);
    const yolda = await urunu(a.e.id, 2);
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $2 WHERE uretim_emri_id = $1 AND op_no = 30', [a.e.id, son.makine]);
    await basla(a.e.id);
    await say(a.e.id, 2);
    const d = await sayan(3);
    await alindi(await urunu(d.e.id, 3), 3);
    const sonda = async (): Promise<number> => Number((await o().vt.tek<{ m: string }>('SELECT COALESCE(sum(miktar), 0)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND parti_id IS NULL', [yer.hm, son.konum]))!.m);
    assert.equal(await sonda(), 1);
    await alindi(a.t, 2);
    assert.deepEqual([(await net(a.e)).op10, await sonda()], [[2, -2], 1]);
    await alindi(yolda, 2);
    assert.deepEqual([(await net(a.e)).op10, (await net(a.e)).op20, await sonda()], [[0, 0], [0, 0], 3]);
    await denge();
  });
  test('K16: A nın sayımı düşürülünce önce örtülü eksi azalır; lotlu ürünü ve C nin parçası yerinde kalır', async () => {
    await yeniFreze();
    const { e, t } = await eksili(4, 2);
    const c = await lotsuzParcali(3);
    assert.deepEqual(await net(e), { op10: [0, -2], op20: [2, 2], ham: 0 });
    for (const kalan of [1, 0]) {
      await say(e.id, -1);
      assert.deepEqual([await net(e), await net(c.e)], [{ op10: [0, -kalan || 0], op20: [2, kalan], ham: 0 }, YERINDE(3)]);
      await denge();
    }
    await alindi(t, 2);
    assert.deepEqual([await net(e), await net(c.e)], [{ op10: [2, 0], op20: [2, 0], ham: 0 }, YERINDE(3)]);
  });
  test('eksisi lotuyla kapanmış emrin sayımı düşürülünce kendi lotlu ürünü geri çevrilir, öteki emrin lotsuz ürünü yerinde kalır', async () => {
    await yeniFreze();
    // D önce sayar: lotsuz satır, A nın lotlu satırından eskidir ve sırada öndedir.
    const d = await eksili(2);
    const a = await eksili(2);
    await alindi(a.t, 2);
    assert.deepEqual([await net(a.e), await net(d.e)], [KAPALI(2), ACIK(2)]);
    await say(a.e.id, -1);
    assert.deepEqual([await net(a.e), await net(d.e)], [{ op10: [1, 0], op20: [1, 0], ham: 0 }, ACIK(2)]);
    await alindi(d.t, 2);
    assert.deepEqual(await net(d.e), KAPALI(2));
    await denge();
  });
  test('H6: üretim etiketi basılmış parça örtülü satırda da lotsuz kalır', async () => {
    const x = await ortak(2, 3);
    await o().sahip.sorgu(
      `INSERT INTO stok_uretim_etiketi (no, kaynak_kimligi, konum_id, malzeme_id, parti_id, statu_id, uretim_emri_id, cikis_op_no, hedef_op_no, hedef_ad, fason, miktar, kisi_id)
       VALUES ('ORN-UET-2', $1, $2, $3, NULL, $4, $5, 20, 30, NULL, false, 1, $6)`, [randomUUID(), yer.freze.konum, yer.hm, statu.get(20), x.a.e.id, kisiler.get('yonetici')]);
    await alindi(x.a.t, 2);
    assert.deepEqual([await net(x.a.e), await net(x.c.e)], [{ op10: [1, -1], op20: [1, 1], ham: 0 }, YERINDE(3)]);
  });

  // Üst, açık kolun payını da saymış: kolun payı kadar eksi üsttedir, kolun lotu istasyondadır.
  const kollu = async (kollar: readonly number[] = [2], adimlar: 3 | 4 = 3) => {
    await yeniFreze();
    const e = await emirAc(4, adimlar === 4 ? { adimlar } : {});
    await op10(e, 4);
    const kol: number[] = [];
    for (const n of kollar) kol.push(await kolAyir(e.id, n, adimlar * 10));
    return { e, kol };
  };
  const ustSayar = async (e: Emir, kol: readonly number[], pay: readonly number[]): Promise<void> => {
    const ustun = 4 - pay.reduce((x, n) => x + n, 0);
    await alindi(await gonder(e, ustun), ustun);
    for (const [i, id] of kol.entries()) await alindi(await gonder(e, pay[i]!, { uretimEmriId: id }), pay[i]!);
    await basla(e.id);
    await say(e.id, 4);
  };
  const iptal = async (id: number) => olur(istek('yonetici', 'POST', `/adimli-emirler/${String(id)}/iptal`, { surum: await surumu(id) }));
  const freze = async () => (await o().vt.sorgu<{ s: number; l: boolean; m: string }>(
    'SELECT statu_id AS s, parti_id IS NOT NULL AS l, sum(miktar)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 GROUP BY 1, 2 ORDER BY 1, 2', [yer.hm, yer.freze.konum])).map((x) => [x.s === statu.get(10) ? 10 : 20, x.l ? 'lotlu' : 'lotsuz', Number(x.m)]);
  test('K1, K2: kolun payını üst saymışsa kol katılınca ya da iptal edilince üstün eksisi kapanır', async () => {
    for (const don of [async (k: number) => { await basla(k); await bitir(k); }, iptal]) {
      const { e, kol } = await kollu();
      await ustSayar(e, kol, [2]);
      assert.deepEqual(await freze(), [[10, 'lotsuz', -2], [10, 'lotlu', 2], [20, 'lotsuz', 2], [20, 'lotlu', 2]]);
      const once = (await denge()).toplam;
      await don(kol[0]!);
      assert.deepEqual([await freze(), (await denge()).toplam], [[[20, 'lotlu', 4]], once]);
    }
  });
  test('K3: hatalı ayrılan parçanın kaydı geri alınınca üstün eksisi kapanır', async () => {
    await yeniFreze();
    const e = await emirAc(4);
    await op10(e, 4);
    const t = await gonder(e, 2);
    await alindi(await gonder(e, 2), 2);
    await basla(e.id);
    const k = await ayir(e.id, 2);
    await say(e.id, 2);
    assert.deepEqual(await freze(), [[10, 'lotsuz', -2], [10, 'lotlu', 2], [20, 'lotsuz', 2]]);
    await olur(istek('operator', 'POST', `/uretim-emirleri/${String(e.id)}/hatali-kayitlari/${String(k.kayit)}/iptal`, {}));
    assert.deepEqual(await freze(), [[20, 'lotlu', 2]]);
    await alindi(t, 2);
    assert.deepEqual(await freze(), [[10, 'lotlu', 2], [20, 'lotlu', 2]]);
  });
  test('K23: kolda ayrılan hiç yokken de dönüşte denenir', async () => {
    for (const don of [async (k: number) => { await basla(k); await bitir(k); }, iptal]) {
      const { e, kol } = await kollu();
      await ustSayar(e, kol, [2]);
      await o().sahip.sorgu('DELETE FROM stok_rezerve WHERE uretim_emri_id = $1', [kol[0]]);
      await don(kol[0]!);
      assert.deepEqual(await freze(), [[20, 'lotlu', 4]]);
    }
  });
  test('K4: üstün eksisi yoksa kolun katılması hareket yazmaz', async () => {
    const { e, kol } = await kollu();
    for (const id of [e.id, kol[0]!]) await alindi(await gonder(e, 2, { uretimEmriId: id }), 2);
    for (const id of [kol[0]!, e.id]) { await basla(id); await say(id, 2); }
    const kapananlar = () => o().vt.sorgu("SELECT id FROM stok_hareketi WHERE malzeme_id = $1 AND aciklama LIKE '%eksiyi kapattı%'", [yer.hm]);
    await bitir(kol[0]!);
    assert.deepEqual([await freze(), await kapananlar()], [[[20, 'lotlu', 4]], []]);
  });
  test('H4: üst kapalıyken kol iptal edilir, eksi denenmez', async () => {
    const { e, kol } = await kollu();
    await ustSayar(e, kol, [2]);
    await durumYaz(e.id, 'bitti');
    const once = await hareketSayisi();
    await iptal(kol[0]!);
    assert.equal(await hareketSayisi(), once);
  });
  test('H2: kol payının bir kısmını sayıp katılmışsa üstün eksisi yalnız artan parça kadar kapanır', async () => {
    const { e, kol } = await kollu();
    await ustSayar(e, kol, [2]);
    await basla(kol[0]!);
    await say(kol[0]!, 1);
    await bitir(kol[0]!);
    assert.deepEqual(await freze(), [[10, 'lotsuz', -1], [20, 'lotsuz', 1], [20, 'lotlu', 4]]);
  });
  test('H3: kolun kolu iptal olunca parça kolundur; üstün eksisi kol da dönünce kapanır', async () => {
    const { e, kol } = await kollu([2], 4);
    const alt = await kolAyir(kol[0]!, 1);
    await alindi(await gonder(e, 2), 2);
    await alindi(await gonder(e, 1, { uretimEmriId: kol[0]! }), 1);
    await alindi(await gonder(e, 1, { uretimEmriId: alt }), 1);
    await basla(e.id);
    await say(e.id, 4);
    const once = await freze();
    await iptal(alt);
    assert.deepEqual(await freze(), once);
    await iptal(kol[0]!);
    assert.deepEqual(await freze(), [[20, 'lotlu', 4]]);
  });
  test('kol altıyla birlikte iptal edilir: ikisinin parçası da üstün eksisini kapatır', async () => {
    const { e, kol } = await kollu([2], 4);
    const alt = await kolAyir(kol[0]!, 1);
    await alindi(await gonder(e, 2), 2);
    for (const id of [kol[0]!, alt]) await alindi(await gonder(e, 1, { uretimEmriId: id }), 1);
    await basla(e.id);
    await say(e.id, 4);
    await olur(istek('yonetici', 'POST', `/adimli-emirler/${String(kol[0])}/iptal`, { surum: await surumu(kol[0]!), altlariyla: true, altEmirIdleri: [alt] }));
    assert.deepEqual(await freze(), [[20, 'lotlu', 4]]);
    await denge();
  });
  test('kapanış kilit bekleyemezse kol yine katılır; eksi parçanın sonraki ilerleyişinde kapanır', async () => {
    const { e, kol } = await kollu();
    await ustSayar(e, kol, [2]);
    await basla(kol[0]!);
    const once = await freze();
    await tx(async (db) => {
      await db.sorgu('SELECT id FROM stok_bakiye WHERE malzeme_id = $1 AND parti_id IS NULL AND miktar < 0 FOR UPDATE', [yer.hm]);
      await bitir(kol[0]!);
    });
    assert.deepEqual([await freze(), await o().vt.tek('SELECT birlestigi_emir_id AS e FROM uretim_emri WHERE id = $1', [kol[0]])], [once, { e: e.id }]);
    const yolda = await gonder({ ...e, ist: yer.freze }, 2, { statuId: statu.get(20)!, partiId: null, hedef: { istasyonId: yer.depo.id } });
    await alindi(yolda, 2);
    const s = await net(e);
    assert.deepEqual([s.op10[1], s.op20[1]], [0, 0]);
  });
  test('H7: üstün geride kalan lotunu başka emir harcamışsa kol dönünce eksi açık kalır, öteki emrin hareketine dokunulmaz', async () => {
    const { e, kol } = await kollu();
    await ustSayar(e, kol, [2]);
    const d = await emirAc(2);
    await op10(d, 2);
    await tx(async (db) => {
      const kisiId = kisiler.get('yonetici')!;
      const [konumId, statuId] = [yer.freze.konum, statu.get(10)!];
      await sorgular.hareketYaz(db, hareket({ tur: 'transfer', malzemeId: yer.hm, miktar: '2', kisiId, partiId: e.parti, partiSecimi: 'kisi', uretimEmriId: d.id, kaynakKonumId: konumId, kaynakStatuId: statuId, hedefKonumId: konumId, hedefStatuId: statu.get(20)! }));
      await bakiyeDegistir(db, { malzemeId: yer.hm, konumId, partiId: e.parti, statuId, fark: -2000n });
      await bakiyeDegistir(db, { malzemeId: yer.hm, konumId, partiId: e.parti, statuId: statu.get(20)!, fark: 2000n });
    });
    const once = await net(d.id);
    await iptal(kol[0]!);
    assert.deepEqual([(await net(e)).op10[1], await net(d.id)], [-2, once]);
    await denge();
  });

  // Stok satırları tutulurken iki iş kilitte buluşur; sonra ikisi de koşar.
  const birlikte = async (isler: (() => Promise<unknown>)[]): Promise<void> => {
    let sonuc: Promise<PromiseSettledResult<unknown>[]> | undefined;
    await tx(async (db) => {
      await db.sorgu('SELECT id FROM stok_bakiye WHERE malzeme_id = $1 FOR UPDATE', [yer.hm]);
      const pid = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid;
      sonuc = Promise.allSettled(isler.map((x) => x()));
      await kilitteBekleyenler(o().sahip, pid, 1);
    });
    for (const x of await sonuc!) assert.equal(x.status, 'fulfilled', x.status === 'rejected' ? String(x.reason) : '');
  };
  const al = async (t: Teslim, miktar: number): Promise<void> => { const alan = await kisi('yonetici'); await tx((db) => teslimAl(db, alan, t.id, { surum: t.surum, alinan: String(miktar) })); };
  const turlar = [0, 1, 2, 3, 4, 5, 6, 7];
  test('K24a: satır yokken iki emrin kapanışı aynı anda; ikisi de kapanır', async () => {
    for (const i of turlar) {
      const x = await ortak(2, 2);
      assert.equal(await satir(), null);
      const isler = [() => al(x.a.t, 2), () => al(x.c.ham, 2)];
      if (i % 4 < 2) await birlikte(i % 2 === 0 ? isler : isler.reverse()); else await Promise.all((i % 2 === 0 ? isler : isler.reverse()).map((f) => f()));
      assert.deepEqual([await net(x.a.e), await net(x.c.e), await satir()], [KAPALI(2), LOTLU(2), null], String(i));
      await denge();
    }
  });
  test('satır yokken de bir yerin eksisini aynı anda iki iş kapatmaz: ikincisi birincinin bitmesini bekler', async () => {
    const x = await ortak(2, 2);
    let ikinci: Promise<unknown> | undefined;
    await tx(async (db) => {
      await islemKilidiAl(db, `stok_eksi_kapanis:${String(yer.freze.konum)}:${String(statu.get(10))}`, yer.hm);
      ikinci = al(x.a.t, 2);
      await kilitteBekleyenler(o().sahip, (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid, 1);
      assert.deepEqual(await net(x.a.e), ACIK(2));
    });
    await ikinci;
    assert.deepEqual([await net(x.a.e), await net(x.c.e)], [KAPALI(2), YERINDE(2)]);
  });
  test('K13: A nın kapanışı ile C nin sayımı aynı anda; kilitlenme yok, toplam doğru', async () => {
    for (const i of turlar) {
      const x = await ortak(2, 3);
      const once = (await denge()).toplam;
      await basla(x.c.e.id);
      const isler = [() => al(x.a.t, 2), () => say(x.c.e.id, 3)];
      await birlikte(i % 2 === 0 ? isler : isler.reverse());
      assert.deepEqual([(await net(x.a.e)).op20[0]! + (await net(x.a.e)).op20[1]!, (await denge()).toplam], [2, once]);
    }
  });
  test('K24b: kolun katılması ya da iptali ile üstün teslimi aynı anda; eksi bir kez kapanır, iş düşmez', async () => {
    for (const i of turlar) {
      const { e, kol } = await kollu();
      await alindi(await gonder(e, 2, { uretimEmriId: kol[0]! }), 2);
      const t = await gonder(e, 2);
      await basla(e.id);
      await say(e.id, 4);
      if (i % 2 === 0) await basla(kol[0]!);
      const isler = [() => al(t, 2), async () => { await (i % 2 === 0 ? bitir(kol[0]!) : iptal(kol[0]!)); }];
      await birlikte(i % 4 < 2 ? isler : isler.reverse());
      const s = await freze();
      const topla = (op: number) => s.filter((x) => x[0] === op).reduce((n, x) => n + Number(x[2]), 0);
      assert.deepEqual([topla(10), topla(20)], [0, 4]);
      assert.ok(s.every((x) => x[1] === 'lotsuz' || Number(x[2]) > 0), JSON.stringify(s));
      await denge();
    }
  });
  test('birleşme planı olmayan kolun iptali ile üstün sayımı aynı anda; eksi bir kez kapanır, toplam doğru', async () => {
    // Bu iki iş ayrılanın taşınmasında birbirini kilitleyebilir (kapanıştan bağımsız): düşen iş, ekrandaki gibi yeniden denenir.
    const yinele = (f: () => Promise<unknown>) => async (): Promise<unknown> => { try { return await f(); } catch { return f(); } };
    for (const i of turlar) {
      const { e, kol } = await kollu();
      await o().sahip.sorgu('UPDATE uretim_emri SET birlesme_op_no = NULL WHERE id = $1', [kol[0]]);
      await alindi(await gonder(e, 2), 2);
      await alindi(await gonder(e, 2, { uretimEmriId: kol[0]! }), 2);
      await basla(e.id);
      const isler = [yinele(() => iptal(kol[0]!)), yinele(() => say(e.id, 4))];
      await birlikte(i % 2 === 0 ? isler : isler.reverse());
      const s = await freze();
      const topla = (op: number) => s.filter((x) => x[0] === op).reduce((n, x) => n + Number(x[2]), 0);
      assert.deepEqual([topla(10), topla(20)], [0, 4], JSON.stringify(s));
      await denge();
    }
  });
  test('K24c: aynı üstün iki kolu aynı anda döner', async () => {
    for (const i of turlar) {
      const { e, kol } = await kollu([1, 1]);
      await ustSayar(e, kol, [1, 1]);
      const isler = kol.map((k) => () => iptal(k));
      const r = await Promise.allSettled((i % 2 === 0 ? isler : isler.reverse()).map((f) => f()));
      for (const x of r) assert.equal(x.status, 'fulfilled', x.status === 'rejected' ? String(x.reason) : '');
      assert.deepEqual(await freze(), [[20, 'lotlu', 4]]);
      await denge();
    }
  });
  const sayarak = async (f: (db: Db) => Promise<unknown>): Promise<number> => {
    let s = 0;
    await tx(async (db) => f(new Proxy(db, { get: (h, ad, alici) => {
      const d = Reflect.get(h, ad, alici) as unknown;
      return typeof d !== 'function' ? d : (...y: unknown[]) => { if (ad === 'sorgu' || ad === 'tek') s += 1; return (d as (...z: unknown[]) => unknown).apply(h, y); };
    } })));
    return s;
  };
  test('K15: satırdaki öteki emir sayısı sorgu sayısını artırmaz; kapanmış eski eksi aday olmaz', async () => {
    const olc = async (oteki: number): Promise<number> => {
      const x = await ortak(2, 3);
      for (let i = 1; i < oteki; i += 1) { const e = await emirAc(1, { hamYeri: yer.depo }); await op10(e, 1); await lotsuzGetir(e, 1); }
      const alan = await kisi('yonetici');
      const s = await sayarak((db) => teslimAl(db, alan, x.a.t.id, { surum: x.a.t.surum, alinan: '2' }));
      assert.deepEqual(await net(x.a.e), KAPALI(2));
      assert.deepEqual(await sorgular.emirlerinEksiYerleri(o().vt, [x.a.e.id], yer.hm, [x.a.e.id]), []);
      return s;
    };
    assert.equal(await olc(5), await olc(1));
  });
});
