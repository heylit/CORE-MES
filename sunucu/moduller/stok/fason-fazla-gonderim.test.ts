import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { kaliteDegistir } from './servis/hareket.ts';
import { statuTasi } from './servis/uretim.ts';
import { fasonOrtami, type FasonIsi } from './elle-payi-fason-ortak.test.ts';

// 5051 D1: onaylı fazla fason gönderimi. 9 adetlik iş, parça başına 5 kg; OP 10 sayılmış, OP 20 fasonda. İş 5 + 4 bölünür. Veriler uydurmadır.
describe('stok: onayla fazla gönderilen parça başka işin payından alınmaz (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const t = fasonOrtami('stok_fason_fazla');
  const { o, adimi, dagit, donus, gidis, gidisDuzelt, gidisYaz, isKur, kolAyir, say, sayimYaz } = t;
  const ONAY = { engelOnayi: true };
  const op20 = async (x: FasonIsi, emir: number): Promise<FasonIsi> => ({ ...x, isEmriId: await adimi(emir, 20) });
  // Stok bir satın alma lotuna bağlanır: emirler lotu paylaşır, onaylı eksi lotsuz satıra düşer.
  const lotla = async (x: FasonIsi): Promise<void> => {
    await o().sahip.sorgu(
      `WITH p AS (INSERT INTO stok_parti (malzeme_id, acan_kisi_id, lot_no) VALUES ($1, $2, 'ORN-LOT-' || $1::int) RETURNING id)
       UPDATE stok_bakiye SET parti_id = (SELECT id FROM p) WHERE malzeme_id = $1`, [x.k.ham, t.yonetici()]);
  };
  // [yer, lotlu mu, miktar]; eksi ve artı ayrı satırdır.
  const yerler = async (x: FasonIsi): Promise<[string, string, number][]> => (await o().sahip.sorgu<{ y: string; l: boolean; m: number }>(
    `SELECT CASE WHEN k.firma_id IS NOT NULL THEN 'firma' ELSE k.tur END AS y, b.parti_id IS NOT NULL AS l, sum(b.miktar)::float8 AS m
       FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE b.malzeme_id = $1 AND b.miktar <> 0 GROUP BY 1, 2 ORDER BY 1, 2 DESC`, [x.k.ham])).map((r) => [r.y, r.l ? 'lot' : 'lotsuz', r.m]);
  let rafNo = 0;
  const raf = async (): Promise<number> => (await o().sahip.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, $1, 'depo_zemini' FROM stok_depo ORDER BY id LIMIT 1 RETURNING id", [`ORN-RAF-${String(rafNo += 1)}`]))!.id;
  const ayrilan = async (x: FasonIsi, emir: number): Promise<number> =>
    (await o().sahip.tek<{ m: number }>('SELECT COALESCE(sum(miktar), 0)::float8 AS m FROM stok_rezerve WHERE malzeme_id = $1 AND uretim_emri_id = $2', [x.k.ham, emir]))!.m;
  const bolunmus = async (g: Parameters<typeof isKur>[0] & { sayilan?: number; parti?: true } = {}) => {
    const { sayilan = 9, parti, ...kurulum } = g;
    const x = await isKur(kurulum);
    await lotla(x);
    await say(x.k.id, sayilan);
    const [ana, kol] = parti === true ? await dagit(x.k.id, [5, 4]) as [number, number] : [x.k.id, await kolAyir(x.k.id, 2, 4)];
    return { x, ana, kol, ust: await op20(x, ana), y: await op20(x, kol) };
  };

  for (const kontrol of ['rota', 'karantina'] as const) for (const parti of [undefined, true] as const) {
    test(`K1, K2, K16: kol 4 hakla 6 gönderir; ana işin parçası durur ve hepsi gider (${kontrol}, ${parti ? 'parti' : 'kol'})`, async () => {
      for (const gidisler of [[6], [4, 2]]) {
        const { x, ana, kol, ust, y } = await bolunmus({ kontrol, ...(parti ? { parti } : {}) });
        for (const n of gidisler) assert.equal(await gidis(y, n, ONAY), 0);
        assert.deepEqual(await yerler(x), [['firma', 'lot', 20], ['firma', 'lotsuz', 10], ['istasyon', 'lot', 25], ['istasyon', 'lotsuz', -10]]);
        assert.equal(await gidis(ust, 5), 0);
        assert.deepEqual(await yerler(x), [['firma', 'lot', 45], ['firma', 'lotsuz', 10], ['istasyon', 'lotsuz', -10]]);
        assert.deepEqual([await ayrilan(x, ana), await ayrilan(x, kol)], [25, 20]);
      }
    });
  }
  test('K5: ana iş hakkından fazla gönderir; kolun payı kalır', async () => {
    const { x, ust, y } = await bolunmus();
    assert.equal(await gidis(ust, 7, ONAY), 0);
    assert.deepEqual(await yerler(x), [['firma', 'lot', 25], ['firma', 'lotsuz', 10], ['istasyon', 'lot', 20], ['istasyon', 'lotsuz', -10]]);
    assert.equal(await gidis(y, 4), 0);
  });
  test('K4: kolun gönderecek parçası kalmamışken gönderilenin hepsi eksiye düşer', async () => {
    const { x, y } = await bolunmus();
    assert.equal(await gidis(y, 4), 0);
    assert.equal(await gidis(y, 3, ONAY), 0);
    assert.deepEqual(await yerler(x), [['firma', 'lot', 20], ['firma', 'lotsuz', 15], ['istasyon', 'lot', 25], ['istasyon', 'lotsuz', -15]]);
  });
  test('K6: elle verilen malzemede kolun fazlası ana işin elle verileninden tamamlanmaz', async () => {
    const x = await isKur();
    await t.verildi(x.k, '45');
    await say(x.k.id, 9);
    const y = await op20(x, await kolAyir(x.k.id, 2, 4));
    assert.equal(await gidis(y, 6, ONAY), 0);
    assert.deepEqual(await yerler(x), [['firma', 'lotsuz', 30], ['istasyon', 'lotsuz', -10]]);
    assert.equal(await gidis(x, 5), 0);
    assert.deepEqual(await yerler(x), [['firma', 'lotsuz', 55], ['istasyon', 'lotsuz', -10]]);
  });
  test('K9: şartlı kabul edilmiş ve depoya kaldırılmış parçada da ana işinki durur', async () => {
    for (const yer of ['sartli', 'depo'] as const) {
      const { x, ust, y } = await bolunmus();
      const b = (await o().sahip.tek<{ s: number; p: number }>('SELECT statu_id AS s, parti_id::int AS p FROM stok_bakiye WHERE malzeme_id = $1 AND miktar > 0', [x.k.ham]))!;
      if (yer === 'sartli') await t.tx((db) => kaliteDegistir(db, t.yonetici(), { malzemeId: x.k.ham, konumId: x.k.konum, partiId: b.p, statuId: b.s, kaynak: 'serbest', hedef: 'sartli', miktar: 45000n, uretimEmriId: x.k.id, aciklama: 'ORN' }));
      else {
        const hedefKonumId = await raf();
        await t.tx((db) => statuTasi(db, t.yonetici(), { malzemeId: x.k.ham, partiId: b.p, kaynakKonumId: x.k.konum, hedefKonumId, kaynakStatuId: b.s, hedefStatuId: b.s, miktar: 45000n, aciklama: 'ORN rafa', uretimEmriId: x.k.id }));
      }
      assert.equal(await gidis(y, 6, ONAY), 0);
      const duran = (await yerler(x)).filter(([k]) => k !== 'firma').map(([, l, m]) => [l, m]);
      assert.deepEqual(new Set(duran.map(String)), new Set(['lot,25', 'lotsuz,-10']), yer);
      assert.equal(await gidis(ust, 5), 0, yer);
    }
  });
  test('K8: önceki adım da fasondaysa fazlası öteki işin dönen parçasından alınmaz, taşınamadı diye döner', async () => {
    await t.karantinaAc();
    const x = await isKur({ kontrol: 'karantina', sonFason: await t.firmaAc() });
    await lotla(x);
    await say(x.k.id, 9);
    assert.equal(await gidis(x, 9), 0);
    await t.donusYazildi(x, 9);
    await t.fasonKarari(x, { serbest: 9 });
    const [ana, kol] = await dagit(x.k.id, [5, 4]) as [number, number];
    const op30 = async (e: number): Promise<FasonIsi> => ({ ...x, isEmriId: await adimi(e, 30) });
    assert.equal(await gidis(await op30(kol), 6, ONAY), 2);
    assert.equal(await gidis(await op30(ana), 5), 0);
  });
  test('K15: dallı rotada fazlası öteki dalın parçasından alınmaz', async () => {
    const x = await isKur({ fasonOp: 15, stok: '90', adimlar: [{ op: 10, dal: 'A', oncul: [], ham: '5' }, { op: 15, dal: 'A', oncul: [10] }, { op: 20, dal: 'B', oncul: [], ham: '5' }, { op: 30, oncul: [15, 20] }] });
    await lotla(x);
    await say(x.k.id, 9, 0, 10);
    const [ana, kol] = await dagit(x.k.id, [5, 4]) as [number, number];
    for (const [e, n] of [[ana, 5], [kol, 4]] as const) await say(e, n, 0, 20);
    assert.equal(await gidis({ ...x, isEmriId: await adimi(kol, 15) }, 6, ONAY), 0);
    assert.deepEqual((await t.istasyonda(x)).filter(([hal]) => hal === 20), [[20, 45]]);
    assert.deepEqual(await yerler(x), [['firma', 'lot', 20], ['firma', 'lotsuz', 10], ['istasyon', 'lot', 70], ['istasyon', 'lotsuz', -10]]);
  });
  test('K19: kolun eksisi, kol ana işe katılınca da ana işin parçasından sessizce düşmez', async () => {
    await t.karantinaAc();
    const { x, ust, y } = await bolunmus({ kontrol: 'karantina' });
    await gidis(y, 6, ONAY);
    assert.equal((await donus(y, 6)).durum, 200);
    await t.fasonKarari(y, { serbest: 6 });
    assert.deepEqual((await yerler(x)).filter(([k]) => k === 'istasyon'), [['istasyon', 'lot', 25], ['istasyon', 'lotsuz', -10]]);
    assert.equal(await gidis(ust, 5), 0);
    assert.deepEqual((await yerler(x)).filter(([k]) => k === 'istasyon'), [['istasyon', 'lotsuz', -10]]);
  });
  test('K10, K18: gidiş azaltılınca önce eksi kapanır, sonra gerçek parça geri gelir', async () => {
    const beklenen: Record<number, Awaited<ReturnType<typeof yerler>>> = {
      5: [['firma', 'lot', 20], ['firma', 'lotsuz', 5], ['istasyon', 'lot', 25], ['istasyon', 'lotsuz', -5]],
      4: [['firma', 'lot', 20], ['istasyon', 'lot', 25]],
      3: [['firma', 'lot', 15], ['istasyon', 'lot', 30]],
      0: [['istasyon', 'lot', 45]],
    };
    for (const [adet, son] of Object.entries(beklenen)) {
      const { x, ana, kol, ust, y } = await bolunmus();
      await gidis(y, 6, ONAY);
      assert.equal((await gidisDuzelt(y, Number(adet))).durum, 200);
      assert.deepEqual(await yerler(x), son, `6'dan ${adet}'e`);
      assert.deepEqual([await ayrilan(x, ana), await ayrilan(x, kol)], [25, 20]);
      assert.equal(await gidis(ust, 5), 0);
    }
  });
  test('K11: önceki adım sonradan sayılınca eksi kapanır, kolun parçası durur', async () => {
    const x = await isKur();
    await t.basla(x.k.id);
    await sayimYaz(x.k.id, 6);
    const kol = await kolAyir(x.k.id, 2, 4);
    assert.deepEqual([await ayrilan(x, x.k.id), await ayrilan(x, kol)], [15, 20]);
    assert.equal(await gidis(x, 5, ONAY), 0);
    // Lotsuz satır ortaktır: ana işin -10'u kolun 20'siyle birlikte 10 görünür (4975).
    assert.deepEqual(await t.istasyonda(x).then((r) => r.filter(([hal]) => hal === 10)), [[10, 10]]);
    await sayimYaz(x.k.id, 2);
    assert.deepEqual(await t.istasyonda(x), [[10, 20]]);
    await t.bitir(x.k.id);
    assert.equal(await gidis(await op20(x, kol), 4), 0);
    assert.deepEqual(await yerler(x), [['firma', 'lotsuz', 45]]);
  });
  test('K12: kol ile ana iş aynı anda gönderir; iki sırada da herkes kendi parçasını alır', async () => {
    for (const once of ['kol', 'ana'] as const) {
      const { x, ust, y } = await bolunmus();
      const isler = [() => gidisYaz(y, 6, ONAY), () => gidisYaz(ust, 5)];
      const c = await Promise.all((once === 'kol' ? isler : isler.reverse()).map((f) => f()));
      assert.deepEqual(c.map((r) => [r.durum, r.govde.tasinamayan ?? 0]), [[200, 0], [200, 0]], JSON.stringify(c.map((r) => r.govde)));
      assert.deepEqual(await yerler(x), [['firma', 'lot', 45], ['firma', 'lotsuz', 10], ['istasyon', 'lotsuz', -10]]);
    }
  });
  test('K13: 6 parçanın hepsi döner, firmada kalan olmaz', async () => {
    await t.karantinaAc();
    const { x, y } = await bolunmus({ kontrol: 'karantina' });
    await gidis(y, 6, ONAY);
    assert.equal((await donus(y, 6)).durum, 200);
    assert.deepEqual((await yerler(x)).filter(([k]) => k === 'firma'), []);
    assert.equal((await yerler(x)).filter(([k]) => k === 'karantina').reduce((n, [, , m]) => n + m, 0), 30);
  });
  test('K14: 0,3333 kg parçada iki tur tek gidişle aynı miktarı taşır', async () => {
    const { x, ust, y } = await bolunmus({ birAdet: '0.3333', stok: '3' });
    assert.equal(await gidis(y, 6, ONAY), 0);
    assert.deepEqual(await yerler(x), [['firma', 'lot', 1.334], ['firma', 'lotsuz', 0.666], ['istasyon', 'lot', 1.666], ['istasyon', 'lotsuz', -0.666]]);
    assert.equal(await gidis(ust, 5), 0);
    assert.deepEqual((await yerler(x)).filter(([k, l]) => k === 'istasyon' && l === 'lot'), []);
  });
  test('K17: onay verilmeden fazla gönderim hiçbir şey yazmaz', async () => {
    const { x, y } = await bolunmus();
    assert.equal((await gidisYaz(y, 6)).durum, 409);
    assert.deepEqual(await yerler(x), [['istasyon', 'lot', 45]]);
  });
  test('K7: girdisiz rotada kolun fazlası ana işin ürününü almaz', async () => {
    const x = await isKur({ adimlar: [{ op: 10 }, { op: 20 }, { op: 30 }] });
    await say(x.k.id, 9);
    // Ana işin partisindeki bitmiş ürünü aynı istasyonda durur.
    const urun = (await o().sahip.tek<{ m: number }>('SELECT malzeme_no AS m FROM uretim_emri WHERE id = $1', [x.k.id]))!.m;
    await o().sahip.sorgu(
      `WITH p AS (INSERT INTO stok_parti (malzeme_id, acan_kisi_id, uretim_emri_id, lot_no) VALUES ($1, $2, $3, 'ORN-URUN') RETURNING id)
       INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, kalite_durumu, miktar, ilk_giris) SELECT $1, $4, id, 'serbest', 9, now() FROM p`, [urun, t.yonetici(), x.k.id, x.k.konum]);
    // [firmada mı, ana işin partisi mi, miktar]
    const satirlar = async (): Promise<[boolean, boolean, number][]> => (await o().sahip.sorgu<{ f: boolean; a: boolean; m: number }>(
      `SELECT k.firma_id IS NOT NULL AS f, p.uretim_emri_id = $2 AS a, b.miktar::float8 AS m FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id JOIN stok_parti p ON p.id = b.parti_id
        WHERE b.malzeme_id = $1 AND b.miktar <> 0 ORDER BY 1, 2 DESC, 3 DESC`, [urun, x.k.id])).map((r) => [r.f, r.a, r.m]);
    const y = await op20(x, await kolAyir(x.k.id, 2, 4));
    assert.equal(await gidis(y, 6, ONAY), 0);
    assert.deepEqual(await satirlar(), [[false, true, 5], [false, false, -2], [true, true, 4], [true, false, 2]]);
    assert.equal(await gidis(x, 5), 0);
    assert.deepEqual(await satirlar(), [[false, false, -2], [true, true, 9], [true, false, 2]]);
  });
  test('K20: ana işin 5 parçası firmadayken kolun istasyondaki 4 parçası ana iş adına gönderilmez; kol sonra 4 gönderir', async () => {
    const { x, ana, kol, ust, y } = await bolunmus();
    await gidis(ust, 5);
    const b = (await o().sahip.tek<{ s: number; p: number }>('SELECT statu_id AS s, parti_id::int AS p FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND miktar > 0', [x.k.ham, x.k.konum]))!;
    const c = await t.istek<{ mesaj?: string }>('yonetici', 'POST', '/stok/teslimler/gonder', {
      malzemeId: x.k.ham, miktar: '10', partiId: b.p, statuId: b.s, kaynak: { konumId: x.k.konum }, hedef: { konumId: await raf() }, uretimEmriId: ana, kartOnayi: true, not: null, kaynakKimligi: 'orn-k20', birak: true });
    const no = (await o().sahip.tek<{ n: string }>('SELECT emir_no AS n FROM uretim_emri WHERE id = $1', [kol]))!.n;
    assert.deepEqual([c.durum, c.govde.mesaj], [400, `Burada bu iş için 0 var; kalanı ${no} (20) işinin. O parçayı kendi işinin adıyla gönderin.`]);
    assert.equal(await gidis(y, 4), 0);
    assert.deepEqual(await yerler(x), [['firma', 'lot', 45]]);
  });
});
