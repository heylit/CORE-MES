import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { bolunenKararOrtami, KARARLAR } from './bolunen-karar-ortak.test.ts';
import { bolunenLotOrtami } from './bolunen-lot-ortak.test.ts';
import { DALLI, DUZ, ONCULLU } from './gec-karar-ortak.test.ts';
import type { Rota } from './malzemesiz-ilk-adim-ortak.test.ts';

describe('5500: bölünen lotun özel hâlleri', { timeout: 280_000 }, () => {
  const t = bolunenLotOrtami('stok_bolunen_ozel');
  type X = Awaited<ReturnType<typeof t.isAc>>;
  // İşin kartlarındaki ham satırlar, stok birimiyle; işin adı ve malzeme.
  const birimle = async (x: X, adlar: Record<number, string>): Promise<Record<string, number>> => Object.fromEntries((await t.s().sorgu<{ e: number | null; m: string; n: number }>(
    `SELECT r.uretim_emri_id AS e, CASE b.malzeme_id WHEN $1 THEN 'ham' WHEN $2 THEN 'ikinci' ELSE 'ürün' END || COALESCE(' OP' || right(s.kaynak_adim, 2), '') AS m, sum(b.miktar)::float8 AS n
       FROM stok_bakiye b LEFT JOIN recete_rota_statu s ON s.id = b.statu_id LEFT JOIN stok_parti p ON p.id = b.parti_id LEFT JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id
      WHERE b.malzeme_id IN ($1, $2, (SELECT malzeme_no FROM uretim_emri WHERE id = $3)) GROUP BY 1, 2 HAVING sum(b.miktar) <> 0 ORDER BY 1, 2`, [x.ham, x.ikinci, x.id]))
    .map((r) => [`${r.e === null ? 'lotsuz' : adlar[r.e] ?? String(r.e)} ${r.m}`, r.n]));
  const eksiler = async (x: X): Promise<number> => (await t.s().tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_bakiye WHERE malzeme_id = $1 AND miktar < 0', [x.ham]))!.n;

  test('kesirli birim (parça başına 0,333 kg): partilerin payı lota eşit, sonda binde kalmaz', async () => {
    const kesirli: Rota = { ad: 'kesirli', malzemesiz: [], adimlar: [{ op: 10, ham: '0.333' }, { op: 20 }, { op: 30 }, { op: 40 }] };
    for (const adetler of [[5, 4], [2, 3, 4], [1, 1, 7]]) {
      const x = await t.isAcMiktarla(kesirli, '2.997');
      const p = await t.dagitOlcusuz(x.id, adetler);
      const adlar = Object.fromEntries(p.map((e, i) => [e, `p${String(i + 1)}`]));
      assert.deepEqual(await birimle(x, adlar), Object.fromEntries(adetler.map((n, i) => [`p${String(i + 1)} ham`, Math.round(n * 333) / 1000])));
      for (const [i, e] of p.entries()) for (const op of [10, 20, 30, 40]) await t.olcusuzSay(e, op, adetler[i]!);
      assert.deepEqual(await birimle(x, adlar), Object.fromEntries(adetler.map((n, i) => [`p${String(i + 1)} ürün`, n])));
    }
  });

  test('iki malzemeli dallı iş: her parti iki lottan da payını alır, iki malzeme de biter', async () => {
    t.kanalSec('ret');
    const x = await t.isAcMiktarla(DALLI, '45');
    const [p1, p2] = await t.dagitOlcusuz(x.id, [5, 4]) as [number, number];
    const adlar = { [p1]: 'p1', [p2]: 'p2' };
    assert.deepEqual(await birimle(x, adlar), { 'p1 ham': 25, 'p1 ikinci': 10, 'p2 ham': 20, 'p2 ikinci': 8 });
    for (const [e, n] of [[p1, 5], [p2, 4]] as const) for (const op of [10, 20, 25, 30]) await t.olcusuzSay(e, op, n);
    assert.deepEqual(await birimle(x, adlar), { 'p1 ürün': 5, 'p2 ürün': 4 });
  });

  test('parça iki istasyondayken dağıtılır: her yerdeki satır ayrı bölünür, partilerin toplamı 5 ve 4', async () => {
    const x = await t.isAc(DUZ, 'terminal');
    await t.say(x, x.id, 10, 9);
    const g = await t.gonder(x, 3, [x.id]);
    await t.olay(x, 'alma', () => g.al());
    await t.dagit(x, x.id, [5, 4]);
    assert.deepEqual(await t.tablo(x), { 'p1 OP10': 5, 'p2 OP10': 4 });
  });

  test('malzemesi eksik sayılmış iş: bölme durmaz, eksi satır çoğalmaz, toplam değişmez', async () => {
    const x = await t.isAcMiktarla(DUZ, '25');
    t.kanalSec('terminal');
    await t.olcusuzSay(x.id, 10, 9);
    const toplam = async () => (await t.s().tek<{ n: number }>('SELECT COALESCE(sum(miktar), 0)::float8 AS n FROM stok_bakiye WHERE malzeme_id = $1', [x.ham]))!.n;
    const once = [await eksiler(x), await toplam()];
    await t.dagitOlcusuz(x.id, [5, 4]);
    assert.deepEqual([await eksiler(x), await toplam()], once);
  });

  test('lotu olmayan iş bölünür: stok satırına dokunulmaz', async () => {
    const x = await t.malzemesizAc(DUZ);
    t.kanalSec('terminal');
    await t.olcusuzSay(x.id, 10, 9);
    const oku = () => t.s().sorgu('SELECT id, parti_id, statu_id, miktar FROM stok_bakiye WHERE malzeme_id = $1 ORDER BY id', [x.ham]);
    const once = await oku();
    await t.dagitOlcusuz(x.id, [5, 4]);
    assert.deepEqual(await oku(), once);
  });

  // Kolun payı bir kez ayrılır: sonradan gelen malzeme kalanındır.
  test('partinin iki lotu varken elde kalan ana iş kartı geçmez: hangi lotun sayıldığı seçilmez, sayım yazılmaz', async () => {
    const x = await t.isAcMiktarla(DUZ, '20');
    await t.lotluVer(x.id, x.ham, '25');
    const ana = await t.s().sorgu<{ id: number }>('SELECT id::int FROM stok_refakat_partisi WHERE uretim_emri_id = $1 AND lot_no IS NOT NULL ORDER BY id', [x.id]);
    const [p1] = await t.dagitOlcusuz(x.id, [5, 4]) as [number, number];
    const kendi = await t.s().sorgu<{ id: number }>('SELECT id::int FROM stok_refakat_partisi WHERE uretim_emri_id = $1 AND lot_no IS NOT NULL ORDER BY id', [p1]);
    assert.equal(kendi.length, 2);
    await assert.rejects(t.kartlaBasla(p1, 10, ana[0]!.id), /Bu kart üst partinin/);
    await t.kartlaSay(p1, 1, kendi[0]!.id);
  });

  test('kol hamını işledikten sonra ana işin kalan malzemesi gelir: kol fazladan pay almaz', async () => {
    const x = await t.isAcMiktarla(DUZ, '25');
    t.adla(x.id, 'ana');
    t.kanalSec('terminal');
    const kol = t.adla(await t.kolAyirOlcusuz(x.id, 1, 4, 40), 'kol');
    await t.olcusuzSay(kol, 10, 4);
    assert.equal((await t.tablo(x))['kol OP10'], 4);
    await t.lotluVer(x.id, x.ham, '20');
    const sonra = await t.tablo(x);
    assert.deepEqual([sonra['kol ham'] ?? 0, sonra['kol OP10'], sonra['ana ham']], [0, 4, 5], JSON.stringify(sonra));
    // Ana işin kendi iki lotu vardır (ilk gelen ve sonradan gelen); ikisinin kartı okutulur.
    const lotlar = await t.s().sorgu<{ id: number }>("SELECT id::int FROM stok_refakat_partisi WHERE uretim_emri_id = $1 AND lot_no IS NOT NULL ORDER BY id", [x.id]);
    await t.kartlaBasla(x.id, 10, lotlar[0]!.id);
    await t.kartlaSay(x.id, 4, lotlar[1]!.id);
    await t.bitir(x.id);
    assert.deepEqual(await t.tablo(x), { 'ana OP10': 5, 'kol OP10': 4 });
  });

  test('partinin partisi partiye, parti ana işe katılır: üç kart, üç ürün lotu', async () => {
    const x = await t.isAc(DUZ, 'terminal');
    await t.say(x, x.id, 10, 9);
    const kol = await t.kolAyir(x, x.id, 2, 5, 40);
    const torun = await t.kolAyir(x, kol, 2, 2, 30, 'torun');
    assert.deepEqual(await t.tablo(x), { 'ana OP10': 4, 'kol OP10': 3, 'torun OP10': 2 });
    await t.say(x, torun, 20, 2);
    await t.say(x, kol, 20, 3);
    // Ana işin kendi operasyonlarında kart sorulmaz.
    await t.sirayla(x, x.id, [20, 30], 4);
    const kartlar = { ana: await t.lotIdsi(x.id), kol: await t.lotIdsi(kol), torun: await t.lotIdsi(torun) };
    await t.olay(x, 'kol OP 30', async () => { await t.kartlaBasla(kol, 30, kartlar.kol); await t.kartlaSay(kol, 2, kartlar.kol); await t.kartlaSay(kol, 2, kartlar.torun); await t.bitir(kol); });
    await t.olay(x, 'ana OP 40', async () => {
      await t.kartlaBasla(x.id, 40, kartlar.ana);
      for (const [n, k] of [[3, kartlar.ana], [3, kartlar.kol], [2, kartlar.torun]] as const) await t.kartlaSay(x.id, n, k);
      await t.bitir(x.id);
    });
    assert.deepEqual(await t.tablo(x), { 'ana ürün': 4, 'kol ürün': 3, 'torun ürün': 2 });
  });

  // Katıldıktan sonra hatalı parça, kartı okutulan lottan ayrılır.
  for (const [r, op] of [[DUZ, 40], [ONCULLU, 30]] as const) for (const kimin of ['ana', 'kol'] as const) for (const k of KARARLAR) {
    test(`${r.ad} rota, katılma operasyonunda ${kimin === 'ana' ? 'ana işin' : 'partinin'} kartıyla bir hatalı: ${k}, öteki lot değişmez`, async () => {
      const x = await t.isAc(r, 'terminal');
      await t.say(x, x.id, 10, 9);
      const kol = await t.kolAyir(x, x.id, 2, 4, op);
      const ara = [20, 30].filter((o) => o < op);
      await t.sirayla(x, kol, ara, 4);
      await t.sirayla(x, x.id, ara, 5);
      const kart = { ana: await t.lotIdsi(x.id), kol: await t.lotIdsi(kol) }, oteki = kimin === 'ana' ? 'kol' : 'ana';
      const tam = { ana: 5, kol: 4 };
      await t.olay(x, 'başlatma', () => t.kartlaBasla(x.id, op, kart[oteki]));
      if (tam[oteki] > 1) await t.olay(x, 'öteki kart', () => t.kartlaSay(x.id, tam[oteki] - 1, kart[oteki]));
      await t.olay(x, 'kartla', () => t.kartlaSay(x.id, tam[kimin] - 1, kart[kimin]));
      const h = await t.olay(x, 'hatalı', () => t.hataliKartla(x.id, 1, kart[kimin]));
      await t.olay(x, 'bitiş', () => t.bitir(x.id));
      const bekleyen = Object.entries(await t.tablo(x)).filter(([ad]) => ad.includes('karar_bekliyor'));
      assert.deepEqual(bekleyen.map(([ad, n]) => [ad.split(' ')[0], n]), [[kimin, 1]]);
      await t.olay(x, k, () => t.karar(h, k), k === 'hurda' ? 8 : 9);
      const sonra = await t.tablo(x), cikti = op === 40 ? 'ürün' : 'OP30';
      const say = (is: string): number => Object.entries(sonra).filter(([ad]) => ad.startsWith(`${is} ${cikti}`)).reduce((n, [, m]) => n + m, 0);
      assert.equal(say(oteki), tam[oteki], JSON.stringify(sonra));
      assert.ok(say(kimin) >= tam[kimin] - 1, JSON.stringify(sonra));
    });
  }
});

describe('5500: üretim lotu akışı kapalıyken bölme', { timeout: 120_000 }, () => {
  const t = bolunenKararOrtami('stok_bolunen_kapali', false);
  for (const r of [DUZ, ONCULLU]) test(`${r.ad} rota: lot açılmaz, satır bölünmez, ürün 9`, async () => {
    const x = await t.isAc(r, 'terminal');
    await t.say(x.id, 10, 9);
    const oku = () => t.o().sahip.sorgu('SELECT id, parti_id, statu_id, miktar FROM stok_bakiye WHERE malzeme_id = $1 ORDER BY id', [x.ham]);
    const once = await oku();
    const [p1, p2] = await t.dagit(x.id, [5, 4]) as [number, number];
    assert.deepEqual(await oku(), once);
    assert.deepEqual(await t.o().sahip.sorgu('SELECT id FROM stok_refakat_partisi WHERE uretim_emri_id = ANY($1::int[]) AND lot_no IS NOT NULL', [[x.id, p1, p2]]), []);
    for (const [e, n] of [[p1, 5], [p2, 4]] as const) for (const op of [20, 30, 40]) await t.say(e, op, n);
    await t.urun(x, { serbest: 9 });
  });
});
