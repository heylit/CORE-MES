import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { IsinLotlariCevabi, LotAyirCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { BolmeLotOnerisiCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { LOT_HARF_SIRASI_EN_COK } from './uretim-lotu-kurallar.ts';
import { bolunenLotOrtami } from './bolunen-lot-ortak.test.ts';
import { DALLI, DUZ, ONCULLU } from './gec-karar-ortak.test.ts';

// 5500 K2 ve K14: planlamacı hangi partinin hangi lottan alacağını seçer; 5500'den önce bölünmüş işin partileri paylarını düğmeyle alır.
describe('5500: bölmede lot seçimi ve bölünmüş eski iş', { timeout: 280_000 }, () => {
  const t = bolunenLotOrtami('stok_bolunen_secim');
  type X = Awaited<ReturnType<typeof t.isAc>>;
  interface Lot { id: number; malzeme: number }
  // 9 parçalık işin hammaddesi iki lotta: önce 4, sonra 5 parçalık (parça başına 5 kg).
  const ikiLotlu = async (r = DUZ): Promise<{ x: X; a: Lot; b: Lot }> => {
    const x = await t.isAcMiktarla(r, '20');
    t.adla(x.id, 'ana');
    await t.lotluVer(x.id, x.ham, '25');
    const [a, b] = await t.s().sorgu<{ id: number }>('SELECT id::int FROM stok_refakat_partisi WHERE uretim_emri_id = $1 AND lot_no IS NOT NULL ORDER BY id', [x.id]);
    return { x, a: { id: a!.id, malzeme: x.ham }, b: { id: b!.id, malzeme: x.ham } };
  };
  const al = (l: Lot, adet: string) => ({ lotId: l.id, malzemeId: l.malzeme, statuId: null, adet });
  const dagit = async (x: X, partiler: readonly object[]) =>
    t.istek<{ altEmirIdleri: number[]; hata?: { ileti: string } }>('planlama', 'POST', `/adimli-emirler/${String(x.id)}/partilere-dagit`, { surum: await t.surum(x.id), partiler });
  const oner = async (x: X, govde: object) => {
    const c = await t.istek<BolmeLotOnerisiCevabi>('planlama', 'POST', `/adimli-emirler/${String(x.id)}/bolme-lotlari`, govde);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde.gruplar;
  };
  // Partinin aldığı miktar, geldiği lot başına.
  const kaynaklar = async (e: number): Promise<Record<number, number>> => Object.fromEntries((await t.s().sorgu<{ ust: number; n: number }>(
    `SELECT s.ust_refakat_partisi_id::int AS ust, sum(b.miktar)::float8 AS n FROM stok_refakat_partisi r JOIN stok_uretim_lotu_soyu s ON s.alt_refakat_partisi_id = r.id AND s.tur = 'bolme'
       JOIN stok_parti p ON p.refakat_partisi_id = r.id JOIN stok_bakiye b ON b.parti_id = p.id WHERE r.uretim_emri_id = $1 GROUP BY 1 HAVING sum(b.miktar) <> 0`, [e])).map((r) => [r.ust, r.n]));
  const iz = async (x: X) => t.s().tek(
    `SELECT (SELECT count(*) FROM uretim_emri WHERE id = $1 OR ust_emir_id = $1)::int AS is, (SELECT surum FROM uretim_emri WHERE id = $1) AS surum, (SELECT count(*) FROM stok_refakat_partisi)::int AS lot,
            (SELECT count(*) FROM stok_hareketi)::int AS hareket, (SELECT string_agg(parti_id || ':' || miktar, ',' ORDER BY id) FROM stok_bakiye WHERE malzeme_id = $2) AS bakiye`, [x.id, x.ham]);
  const lotlari = async (e: number): Promise<IsinLotlariCevabi> => {
    const c = await t.istek<IsinLotlariCevabi>('planlama', 'GET', `/stok/is-lotlari/${String(e)}`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde;
  };
  const ayir = async (e: number): Promise<LotAyirCevabi> => {
    const c = await t.istek<LotAyirCevabi>('planlama', 'POST', `/stok/is-lotlari/${String(e)}/partilere-ayir`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde;
  };
  // 5500'den önceki bölme: iş bölünürken partiler lottan pay almazdı. Kayıt yalnız ekleme kabul eder, eski hâl için denemenin kendi
  // şemasında tetik kısa süre kapanır.
  const eskiGibi = async <T>(x: X, bol: () => Promise<T>): Promise<T> => {
    await t.s().sorgu('ALTER TABLE stok_uretim_lotu_emri DISABLE TRIGGER USER');
    const satirlar = await t.s().sorgu<{ kisi: number }>('DELETE FROM stok_uretim_lotu_emri WHERE uretim_emri_id = $1 RETURNING kisi_id AS kisi', [x.id]);
    assert.equal(satirlar.length, 1);
    const c = await bol();
    await t.s().sorgu('INSERT INTO stok_uretim_lotu_emri (uretim_emri_id, kisi_id) VALUES ($1, $2)', [x.id, satirlar[0]!.kisi]);
    await t.s().sorgu('ALTER TABLE stok_uretim_lotu_emri ENABLE TRIGGER USER');
    return c;
  };

  for (const r of [DUZ, ONCULLU]) test(`${r.ad} rota: öneri en eski lotu ilk partiye verir, hiçbir şey yazmaz; dokunulmazsa öyle bölünür`, async () => {
    const { x, a, b } = await ikiLotlu(r);
    assert.equal((await lotlari(x.id)).cokLotlu, true);
    const once = await iz(x);
    const [grup, ...baska] = await oner(x, { dagit: { surum: await t.surum(x.id), partiler: [{ adet: 5 }, { adet: 4 }] } });
    assert.deepEqual(baska, []);
    assert.deepEqual([grup!.malzemeId, grup!.statuId, grup!.hal], [x.ham, null, null]);
    assert.deepEqual(grup!.lotlar.map((l) => [l.lotId, Number(l.bosta)]), [[a.id, 20], [b.id, 25]]);
    assert.ok(grup!.lotlar.every((l) => l.yer !== '' && l.lotNo !== ''));
    assert.deepEqual(grup!.partiler.map((p) => [p.sira, Number(p.pay), p.oneri.map(Number)]), [[0, 25, [20, 5]], [1, 20, [0, 20]]]);
    assert.deepEqual(await iz(x), once);
    const [p1, p2] = await t.dagitOlcusuz(x.id, [5, 4]) as [number, number];
    assert.deepEqual([await kaynaklar(p1), await kaynaklar(p2)], [{ [a.id]: 20, [b.id]: 5 }, { [b.id]: 20 }]);
  });

  test('seçilen lot yazılır: ilk parti yalnız ikinci lottan alır', async () => {
    const { x, a, b } = await ikiLotlu();
    const c = await dagit(x, [{ adet: 5, lotlar: [al(b, '25'), al(a, '0')] }, { adet: 4, lotlar: [al(a, '20')] }]);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const [p1, p2] = c.govde.altEmirIdleri as [number, number];
    assert.deepEqual([await kaynaklar(p1), await kaynaklar(p2)], [{ [b.id]: 25 }, { [a.id]: 20 }]);
  });

  test('kol ayırmada da lot seçilir; kalan ana işin lotlarında durur', async () => {
    const { x, a, b } = await ikiLotlu();
    const govde = async () => ({ adimSira: 1, adet: 4, birlesmeOpNo: 40, surum: await t.surum(x.id) });
    const [grup] = await oner(x, { bol: await govde() });
    assert.deepEqual(grup!.partiler.map((p) => [p.sira, Number(p.pay), p.oneri.map(Number)]), [[0, 20, [20, 0]]]);
    const c = await t.istek<{ altEmirId: number }>('planlama', 'POST', `/adimli-emirler/${String(x.id)}/bol`, { ...await govde(), lotlar: [al(b, '20')] });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual(await kaynaklar(c.govde.altEmirId), { [b.id]: 20 });
    assert.equal((await t.tablo(x))['ana ham'], 5);
    assert.equal((await lotlari(x.id)).cokLotlu, true);
    assert.deepEqual((await lotlari(x.id)).bekleyen, []);
    assert.deepEqual(Object.keys(await kaynaklar(x.id)), [], String(a.id));
  });

  test('tutmayan seçim reddedilir, bölme de yazılmaz', async () => {
    const { x, a, b } = await ikiLotlu();
    const once = await iz(x);
    const haller: [string, object[]][] = [
      ['pay eksik', [{ adet: 5, lotlar: [al(b, '20')] }, { adet: 4, lotlar: [al(a, '20')] }]],
      ['öteki parti seçilmemiş', [{ adet: 5, lotlar: [al(b, '25')] }, { adet: 4 }]],
      ['lotta o kadar yok', [{ adet: 5, lotlar: [al(a, '25')] }, { adet: 4, lotlar: [al(b, '20')] }]],
      ['eksi adet', [{ adet: 5, lotlar: [al(b, '30'), al(a, '-5')] }, { adet: 4, lotlar: [al(a, '20')] }]],
      ['işte olmayan hâl', [{ adet: 5, lotlar: [{ ...al(b, '25'), statuId: 999_999 }] }, { adet: 4 }]],
      ['başka malzeme', [{ adet: 5, lotlar: [{ ...al(b, '25'), malzemeId: x.id + 999_999 }] }, { adet: 4 }]],
    ];
    for (const [ad, partiler] of haller) {
      const c = await dagit(x, partiler);
      assert.equal(c.durum, 409, `${ad}: ${JSON.stringify(c.govde)}`);
      assert.match(JSON.stringify(c.govde), /Lotlardaki adet bu sırada değişti/, ad);
      assert.deepEqual(await iz(x), once, ad);
    }
  });

  test('tek lotlu iş ve reddedilecek bölme öneri vermez', async () => {
    const x = await t.isAc(DUZ, 'ret');
    assert.equal((await lotlari(x.id)).cokLotlu, false);
    assert.deepEqual(await oner(x, { dagit: { surum: await t.surum(x.id), partiler: [{ adet: 5 }, { adet: 4 }] } }), []);
    const { x: y } = await ikiLotlu();
    assert.deepEqual(await oner(y, { dagit: { surum: await t.surum(y.id), partiler: [{ adet: 5 }, { adet: 40 }] } }), []);
  });

  for (const r of [DUZ, ONCULLU]) for (const hal of ['ham', 'OP10'] as const) test(`${r.ad} rota, eski bölünmüş iş, ${hal}: düğme payı partilere ayırır, ikinci basış bir şey yapmaz`, async () => {
    const x = await t.isAc(r, 'ret');
    if (hal === 'OP10') await t.say(x, x.id, 10, 9);
    const [p1, p2] = await eskiGibi(x, () => t.dagitOlcusuz(x.id, [5, 4])) as [number, number];
    t.adla(p1, 'p1'); t.adla(p2, 'p2');
    assert.deepEqual(await t.tablo(x), { [`ana ${hal}`]: 9 });
    const { bekleyen } = await lotlari(x.id);
    assert.deepEqual(bekleyen.map((g) => [g.hal === null, g.lotlar.length, g.partiler.map((p) => [p.emirId, Number(p.pay), p.oneri.map(Number)])]), [[hal === 'ham', 1, [[p1, 25, [25]], [p2, 20, [20]]]]]);
    const ilk = await ayir(x.id);
    assert.deepEqual(await t.tablo(x), { [`p1 ${hal}`]: 5, [`p2 ${hal}`]: 4 });
    assert.deepEqual([ilk.bekleyen, ilk.acilanKartlar.length], [[], 2]);
    const once = await iz(x), ikinci = await ayir(x.id);
    assert.deepEqual([ikinci.bekleyen, ikinci.acilanKartlar], [[], []]);
    assert.deepEqual(await iz(x), once);
    for (const [e, n] of [[p1, 5], [p2, 4]] as const) for (const op of hal === 'ham' ? [10, 20, 30, 40] : [20, 30, 40]) await t.olcusuzSay(e, op, n);
    assert.deepEqual(await t.tablo(x), { 'p1 ürün': 5, 'p2 ürün': 4 });
  });

  test('eski bölünmüş iş, parti malzemesiz saymış: düğmeden sonra iş artıksız biter', async () => {
    const x = await t.isAc(DUZ, 'terminal');
    const [p1, p2] = await eskiGibi(x, () => t.dagitOlcusuz(x.id, [5, 4])) as [number, number];
    t.adla(p1, 'p1'); t.adla(p2, 'p2');
    await t.olcusuzSay(p1, 10, 5);
    await ayir(x.id);
    for (const op of [20, 30, 40]) await t.olcusuzSay(p1, op, 5);
    for (const op of [10, 20, 30, 40]) await t.olcusuzSay(p2, op, 4);
    assert.deepEqual(await t.tablo(x), { 'p1 ürün': 5, 'p2 ürün': 4 });
  });

  test('eski bölünmüş iş, partiler malzemesiz 6 ve 3 saymış: düğme kardeşin artanıyla eksiyi de kapatır', async () => {
    const x = await t.isAc(DUZ, 'terminal');
    const [p1, p2] = await eskiGibi(x, () => t.dagitOlcusuz(x.id, [5, 4])) as [number, number];
    t.adla(p1, 'p1'); t.adla(p2, 'p2');
    await t.olcusuzSay(p1, 10, 6);
    await t.olcusuzSay(p2, 10, 3);
    await ayir(x.id);
    assert.deepEqual(await t.tablo(x), { 'p1 OP10': 6, 'p2 OP10': 3 });
  });

  test('ana iş operasyonu sürdürürken sayılan parça partiye ayrılmayı bekliyor görünmez', async () => {
    const x = await t.isAc(DUZ, 'terminal');
    const kol = await t.kolAyir(x, x.id, 2, 4, 40);
    await t.olay(x, 'ana 7 sayar', async () => { await t.basla(x.id, 10); await t.sayimYaz(x.id, 6); });
    assert.deepEqual((await lotlari(x.id)).bekleyen, []);
    await t.olay(x, 'ana bitirir', async () => { await t.sayimYaz(x.id, 2); await t.bitir(x.id); });
    assert.deepEqual([(await lotlari(x.id)).bekleyen, Object.values(await kaynaklar(kol))], [[], [20]]);
  });

  test('lotun harf eki biter: bölme durmaz, harf alamayan partinin payı işin lotunda bekler ve sayfada görünür', async () => {
    const x = await t.isAc(DUZ, 'terminal');
    await t.say(x, x.id, 10, 9);
    await t.s().sorgu('UPDATE stok_refakat_partisi SET son_harf_sira = $2 WHERE id = $1', [await t.lotIdsi(x.id), LOT_HARF_SIRASI_EN_COK - 1]);
    const [, p2] = await t.dagit(x, x.id, [5, 4]) as [number, number];
    assert.deepEqual(await t.tablo(x), { 'ana OP10': 4, 'p1 OP10': 5 });
    assert.deepEqual((await lotlari(x.id)).bekleyen.flatMap((g) => g.partiler.map((p) => [p.emirId, Number(p.pay)])), [[p2, 20]]);
  });

  test('katılan partilerle eksi sayım: okutulan kartta sayılan yetmezse kalan, en son sayılan lottan düşer', async () => {
    const x = await t.isAc(DUZ, 'terminal');
    await t.say(x, x.id, 10, 9);
    const a = await t.kolAyir(x, x.id, 2, 3, 40, 'a'), b = await t.kolAyir(x, x.id, 2, 3, 40, 'b');
    for (const e of [x.id, a, b]) await t.sirayla(x, e, [20, 30], 3);
    const [ana, la, lb] = [await t.lotIdsi(x.id), await t.lotIdsi(a), await t.lotIdsi(b)];
    await t.kartlaBasla(x.id, 40, ana);
    for (const [kart, adet] of [[ana, 2], [la, 3], [lb, 3]] as const) await t.kartlaSay(x.id, adet, kart);
    assert.match(await t.kartlaSay(x.id, -4, ana), /1 parça .* lotundan düşüldü/);
    assert.deepEqual(await t.s().sorgu(
      `SELECT k.refakat_partisi_id::int AS lot, sum(k.adet)::int AS n FROM uretim_sayimi k JOIN uretim_emirleri_is_emri i ON i.id = k.is_emri_id
        WHERE k.emir_id = $1 AND i.op_no = 40 AND k.tur = 'saglam' GROUP BY 1 ORDER BY 1`, [x.id]), [{ lot: ana, n: 0 }, { lot: la, n: 3 }, { lot: lb, n: 2 }]);
    // Azalan kartın parçası geri gelir; son sayılan öteki lotunki yerinde kalır.
    const once = await t.tablo(x);
    await t.kartlaSay(x.id, -1, la);
    assert.deepEqual(await t.tablo(x), { ...once, 'a ürün': 2, 'a OP30': 1 });
  });

  test('iki malzemeli iş: her malzemenin lot seçimi ayrı uygulanır', async () => {
    const x = await t.isAcMiktarla(DALLI, '20');
    await t.lotluVer(x.id, x.ham, '25');
    const lotlar = await t.s().sorgu<Lot>('SELECT id::int, malzeme_id::int AS malzeme FROM stok_refakat_partisi WHERE uretim_emri_id = $1 AND lot_no IS NOT NULL ORDER BY id', [x.id]);
    const [a, b] = lotlar.filter((l) => l.malzeme === x.ham) as [Lot, Lot], ikinci = lotlar.filter((l) => l.malzeme === x.ikinci);
    assert.equal(ikinci.length, 1, JSON.stringify(lotlar));
    const c = await dagit(x, [{ adet: 5, lotlar: [al(b, '25'), al(ikinci[0]!, '10')] }, { adet: 4, lotlar: [al(a, '20'), al(ikinci[0]!, '8')] }]);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const [p1, p2] = c.govde.altEmirIdleri as [number, number];
    assert.deepEqual([await kaynaklar(p1), await kaynaklar(p2)], [{ [b.id]: 25, [ikinci[0]!.id]: 10 }, { [a.id]: 20, [ikinci[0]!.id]: 8 }]);
  });

  test('düğmeyle ayrılan parti işlenmeden iptal edilir: parçası ana işin lotuna döner', async () => {
    const x = await t.isAc(DUZ, 'ret');
    await t.say(x, x.id, 10, 9);
    const kol = t.adla(await eskiGibi(x, () => t.kolAyirOlcusuz(x.id, 2, 4, 40)), 'kol');
    assert.deepEqual(await t.tablo(x), { 'ana OP10': 9 });
    await ayir(x.id);
    assert.deepEqual(await t.tablo(x), { 'ana OP10': 5, 'kol OP10': 4 });
    await t.iptal(kol);
    assert.deepEqual(await t.tablo(x), { 'ana OP10': 9 });
  });

  test('bölme yetkisi olmayan lotları göremez, ayıramaz', async () => {
    const x = await t.isAc(DUZ, 'ret');
    for (const [y, yol] of [['GET', `/stok/is-lotlari/${String(x.id)}`], ['POST', `/stok/is-lotlari/${String(x.id)}/partilere-ayir`]] as const) assert.equal((await t.istek('operator', y, yol)).durum, 403, yol);
  });
});
