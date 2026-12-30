import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import { fasonOrtami, type FasonIsi } from './elle-payi-fason-ortak.test.ts';

// Bölünen işin partisi fasona kendi lotuyla gider ve döner; sonraki içerideki operasyon parçasını o lotta bulur.
describe('5500: bölünen işin lotu fasonda', { timeout: 280_000 }, () => {
  const t = fasonOrtami('stok_bolunen_lot_fason', { lotlu: true });
  const s = () => t.o().sahip;
  // Hangi işin lotunda, hangi yerde ve hâlde kaç parça var.
  const lotlar = async (x: FasonIsi, adlar: Record<number, string>): Promise<Record<string, number>> => Object.fromEntries((await s().sorgu<{ e: number | null; h: string; n: number }>(
    `SELECT r.uretim_emri_id AS e, CASE WHEN b.malzeme_id <> $1 THEN 'ürün' ELSE COALESCE('OP' || right(st.kaynak_adim, 2), 'ham') END || CASE WHEN k.firma_id IS NULL THEN '' ELSE ' firmada' END AS h,
            (sum(b.miktar) / CASE WHEN b.malzeme_id = $1 THEN 5 ELSE 1 END)::float8 AS n
       FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id LEFT JOIN recete_rota_statu st ON st.id = b.statu_id LEFT JOIN stok_parti p ON p.id = b.parti_id
       LEFT JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id
      WHERE b.malzeme_id IN ($1, (SELECT malzeme_no FROM uretim_emri WHERE id = $2)) GROUP BY b.malzeme_id, 1, 2 HAVING sum(b.miktar) <> 0 ORDER BY 1, 2`, [x.k.ham, x.k.id]))
    .map((r) => [`${r.e === null ? 'lotsuz' : adlar[r.e] ?? String(r.e)} ${r.h}`, r.n]));
  // Dönen parça geldiği yerden istasyona, lotu bozulmadan alınır.
  const istasyona = async (x: FasonIsi, emir: number): Promise<void> => {
    const satirlar = await s().sorgu<{ konum: number; parti: number; statu: number; m: string }>(
      `SELECT b.konum_id::int AS konum, b.parti_id::int AS parti, b.statu_id::int AS statu, b.miktar::text AS m FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id
         JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id JOIN stok_konum k ON k.id = b.konum_id
        WHERE b.malzeme_id = $1 AND r.uretim_emri_id = $2 AND b.konum_id <> $3 AND k.firma_id IS NULL AND b.miktar > 0`, [x.k.ham, emir, x.k.konum]);
    const istasyon = (await s().tek<{ id: number }>('SELECT istasyon_id AS id FROM stok_konum WHERE id = $1', [x.k.konum]))!.id;
    for (const b of satirlar) {
      const c = await t.istek<{ teslim: { id: number; surum: number } }>('yonetici', 'POST', '/stok/teslimler/gonder', {
        malzemeId: x.k.ham, miktar: b.m, statuId: b.statu, partiId: b.parti, kaynak: { konumId: b.konum }, hedef: { istasyonId: istasyon }, uretimEmriId: emir, kartOnayi: true, not: null, kaynakKimligi: randomUUID() });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      const a = await t.istek<object>('operator', 'POST', `/stok/teslimler/${String(c.govde.teslim.id)}/teslim-al`, { surum: c.govde.teslim.surum, alinan: b.m });
      assert.equal(a.durum, 200, JSON.stringify(a.govde));
    }
  };
  for (const kanal of ['ret', 'terminal'] as const) test(`${kanal === 'ret' ? 'terminal dışı' : 'terminal'}: 13 parça 7 ve 6 dağıtılır, ikisi de fasona gidip döner, içeride sayılır`, async () => {
    t.kanalSec('ret');
    const x = await t.isKur({ adet: 13, stok: '65', adimlar: [{ op: 10, ham: '5' }, { op: 20 }, { op: 30 }] });
    t.kanalSec(kanal);
    await t.say(x.k.id, 13, 0, 10);
    const [p1, p2] = await t.dagit(x.k.id, [7, 6]) as [number, number];
    const adlar = { [x.k.id]: 'ana', [p1]: 'p1', [p2]: 'p2' };
    const isler = [{ e: p1, n: 7, f: { ...x, isEmriId: await t.adimi(p1, 20) } }, { e: p2, n: 6, f: { ...x, isEmriId: await t.adimi(p2, 20) } }];
    assert.deepEqual(await lotlar(x, adlar), { 'p1 OP10': 7, 'p2 OP10': 6 });
    for (const { f, n } of isler) assert.equal(await t.gidis(f, n), 0, 'hepsi taşınır');
    assert.deepEqual(await lotlar(x, adlar), { 'p1 OP10 firmada': 7, 'p2 OP10 firmada': 6 });
    for (const { f, n, e } of isler) { await t.donusYazildi(f, n); assert.equal(await t.tamamla(f), 200); await istasyona(x, e); }
    assert.deepEqual(await lotlar(x, adlar), { 'p1 OP20': 7, 'p2 OP20': 6 });
    for (const { e, n } of isler) await t.say(e, n, 0, 30);
    assert.deepEqual(await lotlar(x, adlar), { 'p1 ürün': 7, 'p2 ürün': 6 });
  });
  test('parti firmadayken bölünen iş: kısım kısım döner, her dönüş partinin lotuna girer', async () => {
    t.kanalSec('ret');
    const x = await t.isKur({ stok: '45', adimlar: [{ op: 10, ham: '5' }, { op: 20 }, { op: 30 }] });
    await t.say(x.k.id, 9, 0, 10);
    const [p1, p2] = await t.dagit(x.k.id, [5, 4]) as [number, number];
    const adlar = { [x.k.id]: 'ana', [p1]: 'p1', [p2]: 'p2' };
    const f = { ...x, isEmriId: await t.adimi(p1, 20) };
    await t.gidis(f, 5);
    await t.donusYazildi(f, 2);
    assert.deepEqual(await lotlar(x, adlar), { 'p1 OP10 firmada': 3, 'p1 OP20': 2, 'p2 OP10': 4 });
    await t.donusYazildi(f, 3);
    assert.deepEqual(await lotlar(x, adlar), { 'p1 OP20': 5, 'p2 OP10': 4 });
  });
  // İki lot aynı istasyondadır; kim önce giderse gitsin kendi lotundan gider, öteki parçasını yerinde bulur.
  for (const once of ['kol', 'ana'] as const) for (const kanal of ['ret', 'terminal'] as const) test(`${kanal === 'ret' ? 'terminal dışı' : 'terminal'}: dört parça kola ayrılır, önce ${once === 'kol' ? 'kol' : 'ana iş'} fasona gider: ikisi de kendi lotuyla gidip döner`, async () => {
    t.kanalSec('ret');
    const x = await t.isKur({ stok: '45', adimlar: [{ op: 10, ham: '5' }, { op: 20 }, { op: 30 }] });
    t.kanalSec(kanal);
    await t.say(x.k.id, 9, 0, 10);
    const kol = await t.kolAyir(x.k.id, 2, 4);
    const adlar = { [x.k.id]: 'ana', [kol]: 'kol' };
    assert.deepEqual(await lotlar(x, adlar), { 'ana OP10': 5, 'kol OP10': 4 });
    const k = { ad: 'kol', n: 4, f: { ...x, isEmriId: await t.adimi(kol, 20) } }, ana = { ad: 'ana', n: 5, f: x };
    const [bir, iki] = once === 'kol' ? [k, ana] : [ana, k];
    assert.equal(await t.gidis(bir.f, bir.n), 0, 'hepsi taşınır');
    assert.deepEqual(await lotlar(x, adlar), { [`${bir.ad} OP10 firmada`]: bir.n, [`${iki.ad} OP10`]: iki.n });
    assert.equal(await t.gidis(iki.f, iki.n), 0, 'hepsi taşınır');
    for (const g of [bir, iki]) await t.donusYazildi(g.f, g.n);
    assert.deepEqual(await lotlar(x, adlar), { 'ana OP20': 5, 'kol OP20': 4 });
  });
  test('dört parça kola ayrılır, kol ve ana iş sırayla kısım kısım gider (1, 3, 3, 2): her gidiş kendi lotundandır, hepsi döner', async () => {
    t.kanalSec('ret');
    const x = await t.isKur({ stok: '45', adimlar: [{ op: 10, ham: '5' }, { op: 20 }, { op: 30 }] });
    await t.say(x.k.id, 9, 0, 10);
    const kol = await t.kolAyir(x.k.id, 2, 4);
    const adlar = { [x.k.id]: 'ana', [kol]: 'kol' };
    const k = { ...x, isEmriId: await t.adimi(kol, 20) };
    for (const [f, n] of [[k, 1], [x, 3], [k, 3], [x, 2]] as const) assert.equal(await t.gidis(f, n), 0, 'hepsi taşınır');
    assert.deepEqual(await lotlar(x, adlar), { 'ana OP10 firmada': 5, 'kol OP10 firmada': 4 });
    for (const [f, n] of [[k, 4], [x, 5]] as const) await t.donusYazildi(f, n);
    assert.deepEqual(await lotlar(x, adlar), { 'ana OP20': 5, 'kol OP20': 4 });
  });
  for (const kanal of ['ret', 'terminal'] as const) test(`${kanal === 'ret' ? 'terminal dışı' : 'terminal'}: kol fason operasyonunda katılır, iki lot birlikte gider, 6 ve 3 döner: ürün 5 ve 4`, async () => {
    t.kanalSec('ret');
    const x = await t.isKur({ stok: '45', adimlar: [{ op: 10, ham: '5' }, { op: 20 }, { op: 30 }, { op: 40 }], fasonOp: 30 });
    await t.say(x.k.id, 9, 0, 10);
    const kol = await t.kolAyir(x.k.id, 2, 4, 30);
    await t.makineVer(kol);
    const adlar = { [x.k.id]: 'ana', [kol]: 'kol' };
    t.kanalSec(kanal);
    await t.say(kol, 4, 0, 20);
    await t.say(x.k.id, 5, 0, 20);
    assert.deepEqual(await lotlar(x, adlar), { 'ana OP20': 5, 'kol OP20': 4 });
    assert.equal(await t.gidis(x, 9), 0, 'hepsi taşınır');
    assert.deepEqual(await lotlar(x, adlar), { 'ana OP20 firmada': 5, 'kol OP20 firmada': 4 });
    await t.donusYazildi(x, 6);
    const ara = await lotlar(x, adlar);
    assert.deepEqual([(ara['ana OP30'] ?? 0) + (ara['kol OP30'] ?? 0), (ara['ana OP20 firmada'] ?? 0) + (ara['kol OP20 firmada'] ?? 0)], [6, 3], JSON.stringify(ara));
    await t.donusYazildi(x, 3);
    assert.deepEqual(await lotlar(x, adlar), { 'ana OP30': 5, 'kol OP30': 4 });
  });
});
