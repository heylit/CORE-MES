import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe } from 'node:test';
import { kilitteBekleyenler } from '../../test-ortak.ts';
import { bolumunTesti } from './bolum-ortak.test.ts';
import { teslimAl } from './servis/uretim.ts';
import { kararEksisiOrtami, type Teslim } from './karar-eksisi-ortak.test.ts';

// 4862: teslim alınmadan sayılan işte hatalı ayrılıp kabul, şartlı kabul ya da hurda edilen parçanın eksisi parçanın kolundadır; teslim alınınca o
// da kapanır. Rota: OP 10 torna, OP 20 freze, OP 30 (son adım). Satın alma lotu emirsizdir. Veriler uydurmadır (ORN-).
// Paketler ayrı veritabanında koşar; süre sınırı paket başınadır.
for (const paket of ['karar', 'urun'] as const) for (const bolum of [0, 1]) describe(`stok: hatalı ayrılan parçanın eksisi teslimle kapanır, ${paket} (gerçek PostgreSQL), ${bolum + 1}. bölüm`, { timeout: 180_000 }, () => {
  const test = bolumunTesti(bolum, 2);
  const { yer, alindi, alinmadan, ayir, basla, bitir, denge, durum, emirAc, gonder, hareketleri, istasyon, istek, karar, kisi, kisiler, kolAyir, o, olur, op10, op30, reworkYap, say, statu, tx, urunuGonder, yeniFreze } = kararEksisiOrtami(`stok_karar_eksisi_${paket}_${bolum}`);

  const SARF = (id: number, kalite: string, lot: string, m: number) => ['uretime_sarf', 30, id, kalite, lot, m];
  if (paket === 'karar') {
  for (const [ne, urun20] of [['kabul', [['serbest', 'lotlu', 3]]], ['sartli_kabul', [['sartli', 'lotlu', 1], ['serbest', 'lotlu', 2]]]] as const) {
    test(`${ne}: teslim alınınca hatalı ayrılan parçanın eksisi de kapanır, ürün lotuna kavuşur`, async () => {
      const { t } = await alinmadan(2, 1, ne);
      assert.deepEqual((await durum()).girdi, [0, -3]);
      await alindi(t, 3);
      assert.deepEqual(await durum(), { girdi: [0, 0], urun: urun20, cikis: [] });
    });
    test(`${ne}: parçalar sonraki adımda kullanılmış ve biri hurda olmuşsa sarf ve hurda kendi kalitesiyle lotlanır`, async () => {
      const { e, t } = await alinmadan(3, 1, ne);
      await op30(e.id, 3, 1);
      const once = (await durum()).cikis;
      assert.deepEqual([once.length > 0, once.every((c) => c[4] === 'lotsuz')], [true, true]);
      await alindi(t, 4);
      assert.deepEqual(await durum(), { girdi: [0, 0], urun: [], cikis: once.map((c) => c.with(4, 'lotlu')) });
    });
  }
  test('hurda: teslim alınınca hurda çıkışı lotuyla yeniden yazılır; neden ve iş emri aynı kalır', async () => {
    const { t, k } = await alinmadan(2, 1, 'hurda');
    const once = await durum();
    assert.deepEqual([once.girdi, once.cikis], [[0, -3], [['fire', once.cikis[0]![1], k.kol, 'serbest', 'lotsuz', 1]]]);
    await alindi(t, 3);
    assert.deepEqual(await durum(), { girdi: [0, 0], urun: [['serbest', 'lotlu', 2]], cikis: [once.cikis[0]!.with(4, 'lotlu')] });
  });
  test('reddedilen gelen malzemeden kırmızıya alınır, eksi yazmaz; karar teslimden sonraysa eksi doğmaz, iptal edilen kaydın kolunda hareket yoktur', async () => {
    const red = await alinmadan(2, 1, 'red');
    await alindi(red.t, 3, true);
    assert.deepEqual([await durum(), (await hareketleri([red.k.kol])).length], [{ girdi: [0, 0], urun: [['serbest', 'lotlu', 2]], cikis: [] }, 0]);
    const sonra = await alinmadan(2, 1, null);
    await alindi(sonra.t, 3);
    assert.deepEqual((await durum()).girdi, [1, 0]);
    await karar(sonra.k, 'kabul');
    assert.deepEqual(await durum(), { girdi: [0, 0], urun: [['serbest', 'lotlu', 3]], cikis: [] });
    await denge();
    const { e, t, k } = await alinmadan(2, 1, null);
    await olur(istek('operator', 'POST', `/uretim-emirleri/${String(e.id)}/hatali-kayitlari/${String(k.kayit)}/iptal`));
    const yeni = await ayir(e.id, 1);
    await karar(yeni, 'kabul');
    await alindi(t, 3);
    assert.deepEqual([await durum(), (await hareketleri([k.kol])).length], [{ girdi: [0, 0], urun: [['serbest', 'lotlu', 3]], cikis: [] }, 0]);
  });
  test('adımdaki bütün parça hatalıysa kol açılmaz; kabul edilenin eksisi emrindir ve kapanır', async () => {
    const { e, t, k } = await alinmadan(0, 2, 'kabul');
    assert.equal(k.kol, e.id);
    await alindi(t, 2);
    assert.deepEqual(await durum(), { girdi: [0, 0], urun: [['serbest', 'lotlu', 2]], cikis: [] });
  });
  test('teslimler parça parça alınınca her biri kendi kadarını kapatır; iki kolun parçası bir sarftan iki kez sayılmaz', async () => {
    await yeniFreze();
    const e = await emirAc(5);
    await op10(e, 5);
    const teslimler = [await gonder(e, 1), await gonder(e, 1), await gonder(e, 3)];
    await basla(e.id);
    await say(e.id, 3);
    for (const ne of ['kabul', 'sartli_kabul'] as const) await karar(await ayir(e.id, 1), ne);
    await op30(e.id, 5);
    for (const [t, miktar, toplam] of [[teslimler[0]!, 1, 1], [teslimler[1]!, 1, 2], [teslimler[2]!, 3, 5]] as const) {
      await alindi(t, miktar);
      const d = await durum();
      const lotlu = d.cikis.filter((c) => c[4] === 'lotlu').reduce((x, c) => x + Number(c[5]), 0);
      assert.deepEqual([d.girdi, d.urun, lotlu], [[0, toplam - 5], [], toplam]);
    }
    assert.deepEqual((await durum()).cikis, [SARF(e.id, 'sartli', 'lotlu', 1), SARF(e.id, 'serbest', 'lotlu', 4)]);
    // Sayım bir azalır: parça lotuyla geri gelir, eksi yeniden doğmaz.
    await say(e.id, -1);
    const d = await durum();
    assert.deepEqual([d.girdi, d.urun.map((x) => x.slice(1))], [[0, 0], [['lotlu', 1]]]);
    await denge();
  });
  test('eksik alınan teslimde açık kalan, kalan parça yeniden gönderilip alınınca kapanır; ondalık miktarda fark kalmaz', async () => {
    const { e, t } = await alinmadan(2, 1, 'kabul');
    await alindi(t, '2.5');
    assert.deepEqual(await durum(), { girdi: [0, -0.5], urun: [['serbest', 'lotsuz', 0.5], ['serbest', 'lotlu', 2.5]], cikis: [] });
    await alindi(await gonder(e, 0.5), '0.5');
    assert.deepEqual(await durum(), { girdi: [0, 0], urun: [['serbest', 'lotlu', 3]], cikis: [] });
  });
  test('karar iki teslimin arasında verilir ya da parça karardan sonra gönderilirse de eksi kapanır', async () => {
    await yeniFreze();
    const e = await emirAc(4);
    await op10(e, 4);
    const t1 = await gonder(e, 2);
    await basla(e.id);
    await say(e.id, 2);
    const k = await ayir(e.id, 2);
    await alindi(t1, 2);
    assert.deepEqual((await durum()).girdi, [0, 0]);
    await karar(k, 'kabul');
    assert.deepEqual((await durum()).girdi, [0, -2]);
    await alindi(await gonder(e, 2), 2);
    assert.deepEqual(await durum(), { girdi: [0, 0], urun: [['serbest', 'lotlu', 4]], cikis: [] });
  });
  test('ilk adım: hammaddesi alınmadan sayılan emirde kabul edilen parçanın hammadde eksisi de kapanır', async () => {
    await yeniFreze();
    const e = await emirAc(3, { hamYeri: yer.depo });
    const t = await gonder(e, 3, { statuId: null, kaynak: { istasyonId: yer.depo.id }, hedef: { istasyonId: e.ist.id } });
    const satirlar = async () => (await o().vt.sorgu<{ s: number | null; l: boolean; m: string }>(
      'SELECT statu_id AS s, parti_id IS NOT NULL AS l, sum(miktar)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND miktar <> 0 GROUP BY 1, 2 ORDER BY 1 NULLS FIRST, 2', [yer.hm, e.ist.konum]))
      .map((x) => [x.s === null ? 'ham' : 'OP 10', x.l ? 'lotlu' : 'lotsuz', Number(x.m)]);
    await basla(e.id);
    await say(e.id, 2);
    await karar(await ayir(e.id, 1), 'kabul');
    assert.deepEqual(await satirlar(), [['ham', 'lotsuz', -3], ['OP 10', 'lotsuz', 3]]);
    await alindi(t, 3);
    assert.deepEqual(await satirlar(), [['OP 10', 'lotlu', 3]]);
  });
  test('son adımda kabul edilen parçanın kolu katılmaz; sarfı kendi adıyla lotlanır', async () => {
    await yeniFreze();
    const e = await emirAc(3, { adimlar: 2 });
    await op10(e, 3);
    const t = await gonder(e, 3);
    await basla(e.id);
    await say(e.id, 2);
    const k = await ayir(e.id, 1);
    await karar(k, 'kabul');
    const sarfi = async () => (await o().vt.sorgu<{ e: number; l: boolean; m: string }>(
      `SELECT h.uretim_emri_id AS e, h.parti_id IS NOT NULL AS l, sum(h.miktar)::text AS m FROM stok_hareketi h WHERE h.malzeme_id = $1 AND h.tur = 'cikis' AND h.kaynak_statu_id = $2
          AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id) GROUP BY 1, 2 ORDER BY 1, 2`, [yer.hm, statu.get(10)])).map((x) => [x.e, x.l, Number(x.m)]);
    assert.deepEqual(await sarfi(), [[e.id, false, 2], [k.kol, false, 1]]);
    await alindi(t, 3);
    assert.deepEqual([(await durum()).girdi, await sarfi()], [[0, 0], [[e.id, true, 2], [k.kol, true, 1]]]);
  });
  test('rework: tekrar adımı teslim alınmadan sayılan parçanın ve onun yeniden hatalı çıkıp kabul edilen kısmının eksisi kapanır', async () => {
    const { e, t, k } = await alinmadan(2, 2, null);
    await reworkYap(k, 2);
    await basla(k.kol);
    await say(k.kol, 1);
    const kk = await ayir(k.kol, 1);
    await karar(kk, 'sartli_kabul');
    assert.deepEqual((await durum()).girdi, [0, -4]);
    await alindi(t, 4);
    assert.deepEqual(await durum(), { girdi: [0, 0], urun: [['sartli', 'lotlu', 1], ['serbest', 'lotlu', 3]], cikis: [] });
    assert.notEqual(kk.kol, e.id);
  });
  test('vardiya kolunda hatalı ayrılıp kabul edilen parçanın eksisi ana emrin teslimiyle kapanır', async () => {
    await yeniFreze();
    const e = await emirAc(4);
    await op10(e, 4);
    const t = await gonder(e, 4);
    const kol = await kolAyir(e.id, 2);
    await basla(kol);
    await say(kol, 1);
    const kk = await ayir(kol, 1);
    await karar(kk, 'sartli_kabul');
    await bitir(kol);
    await basla(e.id);
    await say(e.id, 2);
    await op30(e.id, 4);
    assert.deepEqual((await durum()).girdi, [0, -4]);
    await alindi(t, 4);
    assert.deepEqual(await durum(), { girdi: [0, 0], urun: [], cikis: [SARF(e.id, 'sartli', 'lotlu', 1), SARF(e.id, 'serbest', 'lotlu', 3)] });
  });
  test('kola katılan kol: hatalı parçanın kolu vardiya koluna, o da ana emre katılmışsa son emrin sarfı lotlanır', async () => {
    await yeniFreze();
    const e = await emirAc(4, { adimlar: 4 });
    await op10(e, 4);
    const t = await gonder(e, 4);
    const kol = await kolAyir(e.id, 2, 40);
    await basla(kol);
    await say(kol, 1);
    const kk = await ayir(kol, 1);
    await karar(kk, 'kabul');
    await op30(kol, 2);
    await bitir(kol);
    await basla(e.id);
    await say(e.id, 2);
    await op30(e.id, 2);
    await bitir(e.id);
    await basla(e.id);
    await say(e.id, 4);
    const birlesen = await o().vt.sorgu<{ id: number; b: number | null }>('SELECT id, birlestigi_emir_id AS b FROM uretim_emri WHERE id = ANY($1::int[]) ORDER BY id', [[kol, kk.kol]]);
    assert.deepEqual(birlesen.map((x) => x.b), [e.id, kol]);
    assert.deepEqual((await durum()).girdi, [0, -4]);
    await alindi(t, 4);
    const d = await durum();
    assert.deepEqual([d.girdi, d.urun, d.cikis.map((c) => [c[2], c[4], c[5]])], [[0, 0], [], [[e.id, 'lotlu', 4]]]);
  });
  }

  if (paket === 'urun') {
  test('ürün ana emrin adıyla sonraki istasyona geçmiş ve duruyorsa orada lotuna kavuşur', async () => {
    const op30Yeri = await istasyon('talasli');
    const { e, t } = await alinmadan(2, 1, 'sartli_kabul', { op30: op30Yeri });
    await alindi(await urunuGonder(e.id, 2, op30Yeri), 2);
    await alindi(await urunuGonder(e.id, 1, op30Yeri, 'sartli'), 1);
    assert.deepEqual((await durum()).girdi, [0, -3]);
    await alindi(t, 3);
    assert.deepEqual(await durum(), { girdi: [0, 0], urun: [['sartli', 'lotlu', 1], ['serbest', 'lotlu', 2]], cikis: [] });
  });
  test('ürün yoldayken alınan teslimde eksi açık kalır; ürün ana emrin adıyla alınınca kolunki de kapanır', async () => {
    const { e, t } = await alinmadan(2, 1, 'kabul');
    const u = await urunuGonder(e.id, 3, yer.depo);
    await alindi(t, 3);
    assert.deepEqual(await durum(), { girdi: [3, -3], urun: [['serbest', 'lotsuz', 3]], cikis: [] });
    await alindi(u, 3);
    assert.deepEqual(await durum(), { girdi: [0, 0], urun: [['serbest', 'lotlu', 3]], cikis: [] });
  });
  test('ana emrin ürünü yoldayken yalnız kolun şartlı parçası kullanılmışsa eksi toplamı doğru kalır, yoldaki alınınca hepsi kapanır', async () => {
    const { e, t } = await alinmadan(2, 1, 'sartli_kabul');
    const u = await urunuGonder(e.id, 2, yer.depo);
    await op30(e.id, 1);
    assert.deepEqual((await durum()).cikis, [SARF(e.id, 'sartli', 'lotsuz', 1)]);
    await alindi(t, 3);
    assert.deepEqual(await durum(), { girdi: [2, -2], urun: [['serbest', 'lotsuz', 2]], cikis: [SARF(e.id, 'sartli', 'lotlu', 1)] });
    await alindi(u, 2);
    assert.deepEqual(await durum(), { girdi: [0, 0], urun: [['serbest', 'lotlu', 2]], cikis: [SARF(e.id, 'sartli', 'lotlu', 1)] });
  });
  test('kolda yeniden hatalı çıkıp kabul edilenin ürünü sonradan ilerlerse lot, parçayı bırakan kolda bulunur', async () => {
    await yeniFreze();
    const e = await emirAc(5);
    await op10(e, 5);
    const kol = await kolAyir(e.id, 3);
    const t = await gonder({ ...e, id: kol }, 3);
    await basla(kol);
    await say(kol, 1);
    const kk = await ayir(kol, 1);
    await karar(kk, 'sartli_kabul');
    const u = await urunuGonder(e.id, 1, yer.depo, 'sartli');
    await alindi(t, 3);
    assert.deepEqual(await durum(), { girdi: [2, -1], urun: [['sartli', 'lotsuz', 1], ['serbest', 'lotlu', 1]], cikis: [] });
    await alindi(u, 1);
    assert.deepEqual(await durum(), { girdi: [1, 0], urun: [['sartli', 'lotlu', 1], ['serbest', 'lotlu', 1]], cikis: [] });
  });
  test('katılmış kolun adıyla istasyona gelen parça ana emrindir: ana emrin yoldaki ürünü alınınca eksisi ondan kapanır', async () => {
    await yeniFreze();
    const e = await emirAc(4);
    await op10(e, 4);
    const kol = await kolAyir(e.id, 2);
    const [t, ta] = [await gonder({ ...e, id: kol }, 2), await gonder(e, 2)];
    await basla(kol);
    await say(kol, 2);
    await bitir(kol);
    await basla(e.id);
    await say(e.id, 2);
    const u = await urunuGonder(e.id, 4, yer.depo);
    await alindi(t, 2);
    assert.deepEqual(await durum(), { girdi: [2, -4], urun: [['serbest', 'lotsuz', 4]], cikis: [] });
    await alindi(u, 4);
    assert.deepEqual(await durum(), { girdi: [0, -2], urun: [['serbest', 'lotsuz', 2], ['serbest', 'lotlu', 2]], cikis: [] });
    await alindi(ta, 2);
    assert.deepEqual(await durum(), { girdi: [0, 0], urun: [['serbest', 'lotlu', 4]], cikis: [] });
  });
  test('katılmamış kolun eksisi ana emrin duran ürününden ve sarfından kapanmaz', async () => {
    await yeniFreze();
    const e = await emirAc(5);
    await op10(e, 5);
    const kol = await kolAyir(e.id, 2);
    const t = await gonder({ ...e, id: kol }, 2);
    await basla(e.id);
    await say(e.id, 3);
    await basla(kol);
    await say(kol, 2);
    const u = await gonder({ id: kol, ist: yer.freze, parti: 0 }, 2, { statuId: statu.get(20)!, partiId: null, hedef: { istasyonId: yer.depo.id } });
    const once = await hareketleri([e.id]);
    await alindi(t, 2);
    assert.deepEqual([await durum(), await hareketleri([e.id])], [{ girdi: [2, -5], urun: [['serbest', 'lotsuz', 5]], cikis: [] }, once]);
    await alindi(u, 2);
    assert.deepEqual([await durum(), await hareketleri([e.id])], [{ girdi: [0, -3], urun: [['serbest', 'lotsuz', 3], ['serbest', 'lotlu', 2]], cikis: [] }, once]);
  });
  for (const tur of ['karar', 'vardiya'] as const) test(`aynı yerde başka emrin lotsuz ürünü ve sarfı: ${tur} kolunun eksisi onlardan kapanmaz, o emir kendi teslimiyle kapanır`, async () => {
    await yeniFreze();
    const x = await emirAc(4);
    await op10(x, 4);
    const y = await emirAc(3, { ist: x.ist, parti: x.parti });
    await op10(y, 3);
    const [tx1, ty] = [await gonder(x, 4), await gonder(y, 3)];
    if (tur === 'karar') {
      await basla(x.id);
      await say(x.id, 2);
      await karar(await ayir(x.id, 2), 'kabul');
    } else {
      const kol = await kolAyir(x.id, 2);
      await basla(kol);
      await say(kol, 2);
      await bitir(kol);
      await basla(x.id);
      await say(x.id, 2);
    }
    await op30(x.id, 4);
    await bitir(x.id);
    await basla(y.id);
    await say(y.id, 2);
    const ky = await ayir(y.id, 1);
    await karar(ky, 'kabul');
    const onceY = await hareketleri([y.id, ky.kol]);
    assert.deepEqual(await durum(), { girdi: [0, -7], urun: [['serbest', 'lotsuz', 3]], cikis: [SARF(x.id, 'serbest', 'lotsuz', 4)] });
    await alindi(tx1, 4);
    assert.deepEqual([await durum(), await hareketleri([y.id, ky.kol])], [{ girdi: [0, -3], urun: [['serbest', 'lotsuz', 3]], cikis: [SARF(x.id, 'serbest', 'lotlu', 4)] }, onceY]);
    await alindi(ty, 3);
    assert.deepEqual(await durum(), { girdi: [0, 0], urun: [['serbest', 'lotlu', 3]], cikis: [SARF(x.id, 'serbest', 'lotlu', 4)] });
  });
  test('kolun etiketi basılmış ürünü lotsuz kalır, o kadar eksi açık kalır', async () => {
    const { t, k } = await alinmadan(2, 1, 'kabul');
    await o().sahip.sorgu(
      `INSERT INTO stok_uretim_etiketi (no, kaynak_kimligi, konum_id, malzeme_id, parti_id, statu_id, uretim_emri_id, cikis_op_no, hedef_op_no, hedef_ad, fason, miktar, kisi_id)
       VALUES ('ORN-UET-1', $1, $2, $3, NULL, $4, $5, 20, 30, NULL, false, 1, $6)`, [randomUUID(), yer.freze.konum, yer.hm, statu.get(20), k.kol, kisiler.get('yonetici')]);
    await alindi(t, 3);
    assert.deepEqual(await durum(), { girdi: [1, -1], urun: [['serbest', 'lotsuz', 1], ['serbest', 'lotlu', 2]], cikis: [] });
  });
  // Uçlar kilitlenmeyi yineler ve ters sırayı gizler; komutlar doğrudan çağrılır. İki iş, verilen emrin kilidinde sırayla buluşur.
  const al = async (t: Teslim, miktar: number) => { const alan = await kisi('yonetici'); return () => tx((db) => teslimAl(db, alan, t.id, { surum: t.surum, alinan: String(miktar) })); };
  const sirayla = async (emirId: number, ilk: () => Promise<unknown>, sonra: () => Promise<unknown>): Promise<string[]> => {
    let isler: Promise<PromiseSettledResult<unknown>[]>;
    await tx(async (db) => {
      await db.sorgu('SELECT id FROM uretim_emri WHERE id = $1 FOR UPDATE', [emirId]);
      const pid = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid;
      const birinci = ilk();
      await kilitteBekleyenler(o().sahip, pid, 1);
      isler = Promise.allSettled([birinci, sonra()]);
      await kilitteBekleyenler(o().sahip, pid, 2);
    });
    return (await isler!).map((r) => (r.status === 'rejected' ? String(r.reason) : 'tamam'));
  };
  const ikiSira = async (kur: () => Promise<{ emirId: number; a: () => Promise<unknown>; b: () => Promise<unknown>; bak: () => Promise<void> }>): Promise<void> => {
    for (const ters of [false, true]) {
      const { emirId, a, b, bak } = await kur();
      assert.deepEqual(await sirayla(emirId, ters ? b : a, ters ? a : b), ['tamam', 'tamam'], ters ? 'ters sıra' : 'sıra');
      await bak();
      await denge();
    }
  };
  test('teslim alma ile karar aynı anda: hangisi önce olursa olsun kilitlenme olmaz, eksi kalmaz', async () => {
    await ikiSira(async () => {
      const { e, t, k } = await alinmadan(2, 1, null);
      return { emirId: e.id, a: await al(t, 3), b: () => karar(k, 'kabul'), bak: async () => assert.deepEqual(await durum(), { girdi: [0, 0], urun: [['serbest', 'lotlu', 3]], cikis: [] }) };
    });
  });
  test('teslim alma ile son adımın kolunun kararı aynı anda: kilitlenme olmaz, eksi yine kalmaz', async () => {
    await ikiSira(async () => {
      await yeniFreze();
      const e = await emirAc(3, { adimlar: 2 });
      await op10(e, 3);
      const t = await gonder(e, 3);
      await basla(e.id);
      await say(e.id, 2);
      const k = await ayir(e.id, 1);
      return { emirId: k.kol, a: await al(t, 3), b: () => karar(k, 'kabul'), bak: async () => assert.deepEqual((await durum()).girdi, [0, 0]) };
    });
  });
  test('teslim alma ile OP 30 sayımı aynı anda: kilitlenme olmaz, sarf lotludur', async () => {
    await ikiSira(async () => {
      const { e, t } = await alinmadan(2, 1, 'sartli_kabul');
      await bitir(e.id);
      await basla(e.id);
      return { emirId: e.id, a: await al(t, 3), b: () => say(e.id, 3), bak: async () =>
        assert.deepEqual(await durum(), { girdi: [0, 0], urun: [], cikis: [SARF(e.id, 'sartli', 'lotlu', 1), SARF(e.id, 'serbest', 'lotlu', 2)] }) };
    });
  });
  test('kolun adıyla gelen teslim ile ana emrin OP 30 düzeltmesi aynı anda: aynı sarf iki kez geri alınmaz', async () => {
    await ikiSira(async () => {
      await yeniFreze();
      const e = await emirAc(4);
      await op10(e, 4);
      const kol = await kolAyir(e.id, 2);
      const [t, ta] = [await gonder({ ...e, id: kol }, 2), await gonder(e, 2)];
      await basla(kol);
      await say(kol, 2);
      await bitir(kol);
      await alindi(ta, 2);
      await basla(e.id);
      await say(e.id, 2);
      await op30(e.id, 4);
      return { emirId: e.id, a: await al(t, 2), b: () => say(e.id, -1), bak: async () => {
        const d = await durum();
        assert.deepEqual([d.girdi, d.cikis.reduce((x, c) => x + Number(c[5]), 0)], [[0, 0], 3]);
        assert.ok([...d.urun, ...d.cikis].every((x) => x.includes('lotlu')), JSON.stringify(d));
      } };
    });
  });
  test('kola katılmış kol da teslimde stoktan önce kilitlenir: onu tutan iş bitince teslim sürer, eksiler kapanır', async () => {
    const { t, k } = await alinmadan(2, 1, 'kabul');
    const katilan = await emirAc(1);
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now(), birlestigi_emir_id = $2 WHERE id = $1", [katilan.id, k.kol]);
    let is: Promise<void>;
    await tx(async (db) => {
      await db.sorgu('SELECT id FROM uretim_emri WHERE id = $1 FOR UPDATE', [katilan.id]);
      const pid = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid;
      is = alindi(t, 3);
      await kilitteBekleyenler(o().sahip, pid, 1);
    });
    await is!;
    assert.equal((await durum()).girdi[1], 0);
    await denge();
  });
  test('kolun emri başka işte kilitliyken ürünün ilerlemesi beklemez: teslim geçer, eksi açık kalır', async (b) => {
    const { e, t, k } = await alinmadan(2, 1, 'kabul');
    const u = await urunuGonder(e.id, 3, yer.depo);
    await alindi(t, 3);
    const yazi = b.mock.method(process.stderr, 'write', () => true);
    await tx(async (db) => {
      await db.sorgu('SELECT id FROM uretim_emri WHERE id = $1 FOR UPDATE', [k.kol]);
      await alindi(u, 3);
    });
    yazi.mock.restore();
    assert.deepEqual((await durum()).girdi, [3, -3]);
    await denge();
  });
  test('sorgu sayısı: hatalı kaydı olmayan emirde artmaz, kararsız ve red kayıtla büyümez; açık eksili kol başına üç okumadır', async () => {
    const olc = async (n: number, ne: 'red' | 'kabul'): Promise<number> => {
      await yeniFreze();
      const e = await emirAc(8);
      await op10(e, 8);
      const ilk = ne === 'red' ? await gonder(e, 7) : null, t = await gonder(e, ne === 'red' ? 1 : 8);
      await basla(e.id);
      await say(e.id, 1);
      for (let i = 0; i < n; i += 1) { const k = await ayir(e.id, 1); if (ne === 'kabul' || i % 2 === 1) await karar(k, ne); }
      // Reddedilen parça ilk gelen malzemeden bir kez kırmızıya alınır (5717); ölçülen, sonraki teslimin okumasıdır.
      if (ilk !== null) await alindi(ilk, 7, true);
      // Ürün yoldadır: eksi okunur, kapanmaz.
      if (ne === 'kabul') await urunuGonder(e.id, n + 1, yer.depo);
      const alan = await kisi('yonetici');
      let s = 0;
      await tx(async (db) => {
        // İşlemin nesnesi değişmez: parça sahibinin kaydı kayıt noktası açar, sarılmış db işlem sayılmaz.
        for (const ad of ['sorgu', 'tek'] as const) {
          const asil = db[ad].bind(db) as (...x: unknown[]) => Promise<unknown>;
          Object.assign(db, { [ad]: (...x: unknown[]) => { s += 1; return asil(...x); } });
        }
        await teslimAl(db, alan, t.id, { surum: t.surum, alinan: ne === 'red' ? '1' : '8' });
      });
      return s;
    };
    const [yok, bir, bes] = [await olc(0, 'red'), await olc(2, 'red'), await olc(6, 'red')];
    // Ailede hatalı kol da varken gelen parçanın payı bir kez okunur (34 okuma); kayıt sayısıyla büyümediğini aşağıdaki eşitlik ölçer.
    // Parçanın sahibi de değişir: kayıt noktası açılır, devir yazılır, nokta bırakılır (3).
    assert.ok(bir <= yok + 34 + 3, `${String(yok)} ${String(bir)}`);
    assert.equal(bes, bir);
    const [birEksi, besEksi] = [await olc(1, 'kabul'), await olc(5, 'kabul')];
    assert.equal(besEksi - birEksi, 4 * 3, `${String(birEksi)} ${String(besEksi)}`);
  });
  }
});
