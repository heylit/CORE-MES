import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { aileleriKarsilastir } from './gece-karsilastirma.ts';
import { malzemesizIlkAdimOrtami, ONCULLU, ROTALAR, type Is, type Rota } from './malzemesiz-ilk-adim-ortak.test.ts';
import { adimCiktisiCozucusuKaydet } from './servis.ts';

describe('stok: önünde malzemesiz operasyon olan işin bölünmesi, hurdası ve eski kaydı (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const t = malzemesizIlkAdimOrtami('stok_malzemesiz_ilk_adim_bolunen');
  const { sayAdim, oplar, eslesir, o } = t;
  const [EKLI, IKINCIDE] = [ROTALAR[0]!, ROTALAR[1]!];
  const malzemeliOp = (r: Rota): number => r.adimlar.find((a) => a.ham !== undefined)!.op;
  const urun = async (x: Is): Promise<number> => (await o().sahip.tek<{ m: number }>(
    'SELECT COALESCE(sum(b.miktar), 0)::float8 AS m FROM stok_bakiye b JOIN uretim_emri e ON e.malzeme_no = b.malzeme_id WHERE e.id = $1', [x.id]))!.m;
  const eksiYok = async (x: Is): Promise<void> => assert.deepEqual(await o().sahip.sorgu('SELECT statu_id, miktar FROM stok_bakiye WHERE malzeme_id = $1 AND miktar < 0', [x.ham]), []);

  // Ortam bölünen işe son açılan işin istasyonunu verir; parti burada kendi işinin istasyonunda kalır.
  const dagit = async (y: Is, adetler: number[]): Promise<number[]> => {
    const p = await t.dagit(y.id, adetler);
    await o().sahip.sorgu(
      `UPDATE uretim_emirleri_is_emri i SET makine_id = a.makine_id, istasyon_id = a.istasyon_id
         FROM (SELECT makine_id, istasyon_id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 LIMIT 1) a WHERE i.uretim_emri_id = ANY($2::int[])`, [y.id, p]);
    await o().sahip.sorgu('UPDATE uretim_emri SET istasyon_id = (SELECT istasyon_id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 LIMIT 1) WHERE id = ANY($2::int[])', [y.id, p]);
    return p;
  };
  for (const rota of [EKLI, IKINCIDE]) test(`${rota.ad}: partilere dağıtılan iş, her parti ayrı sayılır`, async () => {
    const partiler = new Map<number, number[]>();
    await eslesir(rota, '45', [
      async (y) => { partiler.set(y.id, await dagit(y, [6, 3])); },
      ...[0, 1].flatMap((i) => oplar(rota).map((op) => (y: Is) => sayAdim(y, op, [i === 0 ? 6 : 3], 0, partiler.get(y.id)![i]!))),
    ]);
  });
  test('bölündükten sonra partiye başa ek konur; öteki parti eskisi gibi', async () => {
    const partiler = new Map<number, number[]>();
    await eslesir(EKLI, '45', [
      async (y) => { const p = await dagit(y, [6, 3]); partiler.set(y.id, p); if (!y.es) await t.ekKoy(p[0]!); },
      ...[5, 10, 20, 30].map((op) => (y: Is) => sayAdim(y, op, [6], 0, partiler.get(y.id)![0]!)),
      ...[10, 20, 30].map((op) => (y: Is) => sayAdim(y, op, [3], 0, partiler.get(y.id)![1]!)),
    ], { ekSonra: true });
  });
  for (const rota of [EKLI, IKINCIDE]) for (const elle of [undefined, '45'] as const) test(`${rota.ad}: malzemenin girdiği operasyondan kol ayrılır${elle === undefined ? '' : ', malzeme elle verilmiş'}`, async () => {
    const x = await t.isAc(rota, '45', false);
    if (elle !== undefined) await t.verildi(x, elle);
    const kol = await t.kolAyir(x.id, 2, 4);
    await sayAdim(x, oplar(rota)[0]!, [9]);
    for (const op of oplar(rota).filter((p) => p >= malzemeliOp(rota) && p < 30)) await sayAdim(x, op, [4], 0, kol);
    for (const op of oplar(rota).filter((p) => p >= malzemeliOp(rota) && p < 30)) await sayAdim(x, op, [5]);
    await sayAdim(x, 30, [9]);
    assert.equal(await urun(x), 9);
    await t.denkMi(x);
  });

  // Stoğun kalanı başka işe ayrılıdır: kol, ham malzemeyi yalnız kendi payının ayrılanıyla alabilir. Eş işte payı bölmede geçer.
  for (const kanal of ['ret', 'terminal'] as const) for (const rota of [EKLI, IKINCIDE, ONCULLU]) test(`${rota.ad}: ham malzeme işe ayrılmışken öndeki operasyondan kol ayrılır (${kanal})`, async () => {
    const x = await t.isAc(rota, '100', false), baska = await t.isAc(rota, '0', false);
    await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, uretim_emri_id, miktar) VALUES ($1, $2, 45), ($1, $3, 55)', [x.ham, x.id, baska.id]);
    const kol = await t.kolAyir(x.id, 1, 4);
    await o().sahip.sorgu(
      `UPDATE uretim_emirleri_is_emri i SET makine_id = a.makine_id, istasyon_id = a.istasyon_id
         FROM (SELECT makine_id, istasyon_id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 LIMIT 1) a WHERE i.uretim_emri_id = $2`, [x.id, kol]);
    await o().sahip.sorgu('UPDATE uretim_emri SET istasyon_id = (SELECT istasyon_id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 LIMIT 1) WHERE id = $2', [x.id, kol]);
    const hamAyrilani = async (): Promise<number[]> => (await o().sahip.sorgu<{ e: number; m: number }>(
      'SELECT uretim_emri_id AS e, miktar::float8 AS m FROM stok_rezerve WHERE malzeme_id = $1 AND statu_id IS NULL', [x.ham])).reduce((l, r) => { l[[x.id, kol, baska.id].indexOf(r.e)] = r.m; return l; }, [0, 0, 0]);
    assert.deepEqual(await hamAyrilani(), [25, 20, 55]);
    t.kanalSec(kanal);
    try {
      t.uyarilar.splice(0);
      for (const op of oplar(rota).filter((p) => p < 30)) await sayAdim(x, op, [4], 0, kol);
      assert.deepEqual(await hamAyrilani(), [25, 0, 55]);
      for (const op of oplar(rota).filter((p) => p < 30)) await sayAdim(x, op, [5]);
      assert.deepEqual([await hamAyrilani(), t.uyarilar.splice(0)], [[0, 0, 55], []]);
      await sayAdim(x, 30, [9]);
    } finally { t.kanalSec('ret'); }
    assert.equal(await urun(x), 9);
    assert.equal(await t.toplam(x.ham), 55);
  });

  // Hurda ve hatalı parça malzemesiz operasyonda da olsa ham malzemeden gider: iş toplamda dokuz parçalık malzeme kullanır.
  for (const rota of [EKLI, IKINCIDE]) for (const elle of [undefined, '45'] as const) test(`${rota.ad}: malzemesiz operasyonda hurda${elle === undefined ? '' : ', malzeme elle verilmiş'}`, async () => {
    const x = await t.isAc(rota, elle === undefined ? '45' : '90', false);
    if (elle !== undefined) await t.verildi(x, elle);
    await sayAdim(x, oplar(rota)[0]!, [8], 1);
    for (const op of oplar(rota).slice(1)) await sayAdim(x, op, [8]);
    assert.equal(await urun(x), 8);
    await t.denkMi(x, elle === undefined ? 0 : 45);
  });
  test('malzemesiz operasyondan ayrılan kola ek operasyon konur: malzemeyi yalnız işin OP 20\'si düşer', async () => {
    const x = await t.isAc(IKINCIDE, '45', false);
    const kol = await t.kolAyir(x.id, 1, 4, 20);
    await t.ekKoy(kol, 15, 10);
    await sayAdim(x, 10, [5]);
    for (const op of [10, 15]) await sayAdim(x, op, [4], 0, kol);
    assert.deepEqual(await t.durum(x), [{ kart: 'ham', hal: null, kalite: 'serbest', m: 45 }]);
    for (const op of [20, 30]) await sayAdim(x, op, [9]);
    assert.equal(await urun(x), 9);
    await t.denkMi(x);
  });

  test('baştaki operasyonun çıktı kartı varsa parça odur, malzeme ayrı girdidir', async () => {
    const x = await t.isAc(IKINCIDE, '45', false);
    adimCiktisiCozucusuKaydet(async (_db, g) => (g.uretimEmriId === x.id && g.opNo === 10 ? x.ikinci : null));
    try {
      await sayAdim(x, 10, [9]);
      assert.deepEqual([await t.toplam(x.ikinci), await t.toplam(x.ham)], [9, 45]);
      await sayAdim(x, 20, [9]);
      assert.deepEqual([await t.durum(x)], [[{ kart: 'ikinci', hal: '20', kalite: 'serbest', m: 9 }]]);
      await sayAdim(x, 30, [9]);
      assert.deepEqual([await t.toplam(x.ikinci), await t.toplam(x.ham), await urun(x)], [0, 0, 9]);
    } finally { adimCiktisiCozucusuKaydet(async () => null); }
  });

  // Eski sürüm malzemenin girdiği operasyonda ikinci bir sarf yazıyordu; kayıt elle kurulur.
  const eskiFazla = async (x: Is, op: number): Promise<void> => o().sahip.tx(async (db) => {
    await db.sorgu(
      `WITH h AS (INSERT INTO stok_hareketi (tur, malzeme_id, miktar, kaynak_konum_id, kaynak_kalite_durumu, uretim_emri_id, is_emri_id, cikis_nedeni, aciklama, kisi_id)
         SELECT 'cikis', h.malzeme_id, 45, h.kaynak_konum_id, 'serbest', h.uretim_emri_id, i.id, 'uretime_sarf', h.aciklama, h.kisi_id
           FROM stok_hareketi h JOIN uretim_emirleri_is_emri i ON i.uretim_emri_id = h.uretim_emri_id AND i.op_no = $2
          WHERE h.uretim_emri_id = $1 AND h.malzeme_id = $3 ORDER BY h.id DESC LIMIT 1 RETURNING id)
       INSERT INTO stok_hareket_fisi_satiri (hareket_id, fis_id) SELECT h.id, (SELECT max(id) FROM stok_hareket_fisi) FROM h`, [x.id, op, x.ham]);
    await db.sorgu('UPDATE stok_bakiye SET miktar = miktar - 45 WHERE malzeme_id = $1 AND statu_id IS NULL', [x.ham]);
  });
  for (const rota of [EKLI, IKINCIDE, ONCULLU]) test(`${rota.ad}: eski sürümde iki kat düşmüş iş; azaltma parça başına bir kat verir, gece farkı görür`, async () => {
    const m = malzemeliOp(rota);
    const [x, es] = await eslesir(rota, '145', oplar(rota).filter((op) => op <= m).map((op) => (y: Is) => sayAdim(y, op, [9])));
    const bak = async (y: Is) => (await o().vt.okumaTx((db) => aileleriKarsilastir(db, [y.id])))[0]!;
    assert.deepEqual([(await bak(x)).neden ?? null, (await bak(x)).farklar], [(await bak(es)).neden ?? null, []]);
    await eskiFazla(x, m);
    assert.deepEqual((await bak(x)).farklar.map((f) => [f.malzemeId, f.statuId, Number(f.yazilan) - Number(f.gereken)]), [[x.ham, null, -45000]]);
    const ham = async (y: Is): Promise<number> => (await t.stok(y.ham))['null']!;
    assert.equal(await ham(x), 55);
    await t.duzelt(x, m, -2); await t.duzelt(es, m, -2);
    assert.deepEqual([await ham(x), await ham(es)], [65, 110]);
    await sayAdim(x, 20 === m ? 30 : 20, [7]); await sayAdim(es, 20 === m ? 30 : 20, [7]);
    await eksiYok(x);
  });
});
