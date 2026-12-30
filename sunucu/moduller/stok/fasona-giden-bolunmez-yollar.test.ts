import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { emirDilimi } from '../uretim-emirleri/disari.ts';
import { fasonOrtami, type FasonIsi } from './elle-payi-fason-ortak.test.ts';

// 5701'in yan yolları: elle verilen malzeme, geri birleşme, tek sipariş, bir üründen üç parça çıkan dal, önceden fazla göndermiş iş.
// Her denemede gidiş kaydı, firmadaki stok ve ayrılan birlikte ölçülür. Veriler uydurmadır.
for (const lotlu of [false, true]) describe(`fasona giden parça bölünmez, yan yollar (lot akışı ${lotlu ? 'açık' : 'kapalı'})`, { timeout: 280_000 }, () => {
  const t = fasonOrtami(`stok_giden_yollar_${lotlu ? 'acik' : 'kapali'}`, { lotlu });
  const sayi = async (sql: string, d: unknown[]): Promise<number> => Number((await t.o().sahip.tek<{ n: number }>(sql, d))!.n);
  const surum = (id: number): Promise<number> => sayi('SELECT surum AS n FROM uretim_emri WHERE id = $1', [id]);
  const kolu = async (x: FasonIsi, id: number, op = 20): Promise<FasonIsi> => ({ ...x, k: { ...x.k, id }, isEmriId: await t.adimi(id, op) });
  const dagitilir = async (x: FasonIsi, adetler: readonly number[], op = 20): Promise<FasonIsi[]> => Promise.all((await t.dagit(x.k.id, [...adetler])).map((id) => kolu(x, id, op)));
  const giden = async (n: number, elle = '0'): Promise<FasonIsi> => {
    const x = await t.isKur();
    if (elle !== '0') await t.verildi(x.k, elle);
    await t.say(x.k.id, 9);
    assert.equal(await t.gidis(x, n), 0);
    return x;
  };
  const kayit = (isler: readonly FasonIsi[]): Promise<number> => sayi("SELECT COALESCE(sum(adet), 0) AS n FROM uretim_emirleri_fason_hareketi WHERE yon = 'gidis' AND is_emri_id = ANY($1)", [isler.map((i) => i.isEmriId)]);
  const firmada = (x: FasonIsi): Promise<number> => sayi("SELECT COALESCE(sum(b.miktar), 0)::float8 AS n FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE b.malzeme_id = $1 AND (k.tur = 'yolda' OR k.firma_id IS NOT NULL)", [x.k.ham]);
  const ayrilan = async (i: FasonIsi): Promise<number> => sayi('SELECT COALESCE(sum(miktar), 0)::float8 AS n FROM stok_rezerve WHERE uretim_emri_id = $1 AND malzeme_id = $2', [i.k.id, i.k.ham]);
  const bitir = async (x: FasonIsi, isler: readonly (readonly [FasonIsi, number])[]): Promise<void> => {
    await t.istasyonaAl(x);
    for (const [i, n] of isler) {
      if (await sayi("SELECT count(*) AS n FROM uretim_emirleri_is_emri WHERE id = $1 AND durum = 'tamam'", [i.isEmriId]) === 0) assert.equal(await t.tamamla(i), 200);
      await t.say(i.k.id, n);
    }
    await t.denkMi(x.k);
  };

  for (const elle of ['0', '20', '45']) test(`elle verilen ${elle} kg: ayrılanın giden payı ana işte kalır, tek siparişle hepsi döner, iş biter`, async () => {
    const x = await giden(4, elle), p = await dagitilir(x, [3, 2]) as [FasonIsi, FasonIsi];
    if (elle === '0') assert.deepEqual([await ayrilan(x), await ayrilan(p[0]), await ayrilan(p[1])], [20, 15, 10]);
    assert.deepEqual([await t.gidis(p[1], 2), await t.gidis(p[0], 3)], [0, 0], 'partilerin parçası taşınır');
    assert.deepEqual([await kayit([x, ...p]), await firmada(x)], [9, 45]);
    const siparisSatirId = await t.hizmetSiparisi(x.firma);
    for (const [i, n] of [[p[0], 3], [x, 4], [p[1], 2]] as const) await t.donusYazildi(i, n, { siparisSatirId });
    assert.equal(await t.elleKalan(x), 0);
    await bitir(x, [[x, 4], [p[0], 3], [p[1], 2]]);
    assert.equal(await sayi("SELECT count(*) AS n FROM uretim_emri WHERE id = ANY($1) AND durum = 'bitti'", [[x.k.id, p[0].k.id, p[1].k.id]]), 3);
  });
  test('ekrana giden emir okuması fasona gitmiş adedi taşır; gitmemiş ya da hepsi dönüp biten adımda alan yoktur', async () => {
    const x = await giden(4);
    const okunan = async (): Promise<unknown> => (await t.tx((db) => emirDilimi(db))).find((e) => e.id === x.k.id)!.isEmirleri.map((i) => i.fasonGiden);
    assert.deepEqual(await okunan(), [undefined, 4, undefined]);
    await t.donusYazildi(x, 2);
    assert.deepEqual(await okunan(), [undefined, 4, undefined], 'dönse de gidendir');
    assert.equal((await t.gidisDuzelt(x, 2)).durum, 200);
    assert.deepEqual(await okunan(), [undefined, 2, undefined]);
  });
  test('başlamamış parti ana işe geri birleşir: ana iş 7 adet olur, 3 parça daha gönderir', async () => {
    const x = await giden(4), p = await dagitilir(x, [3, 2]) as [FasonIsi, FasonIsi];
    const c = await t.istek<{ mesaj?: string }>('planlama', 'POST', `/adimli-emirler/${x.k.id}/birlestir`, { kaynakEmirId: p[0].k.id, surum: await surum(x.k.id), kaynakSurum: await surum(p[0].k.id) });
    if (c.durum !== 200) { assert.fail(`${String(c.durum)} ${String(c.govde.mesaj)}`); }
    assert.equal(await sayi('SELECT adet AS n FROM uretim_emri WHERE id = $1', [x.k.id]), 7);
    assert.equal(await t.gidis(x, 3), 0);
    assert.notEqual((await t.gidisYaz(x, 1)).durum, 200);
    assert.equal(await t.gidis(p[1], 2), 0);
    assert.deepEqual([await kayit([x, p[1]]), await firmada(x)], [9, 45]);
  });
  test('iki kardeş parti birleşir: toplam 9 kalır', async () => {
    const x = await giden(4), p = await dagitilir(x, [3, 2]) as [FasonIsi, FasonIsi];
    const c = await t.istek<{ mesaj?: string }>('planlama', 'POST', `/adimli-emirler/${p[0].k.id}/birlestir`, { kaynakEmirId: p[1].k.id, surum: await surum(p[0].k.id), kaynakSurum: await surum(p[1].k.id) });
    assert.equal(c.durum, 200, c.govde.mesaj);
    assert.equal(await t.gidis(p[0], 5), 0);
    assert.notEqual((await t.gidisYaz(p[0], 1)).durum, 200);
    assert.deepEqual([await kayit([x, p[0]]), await firmada(x)], [9, 45]);
  });
  test('bir üründen üç parça çıkan dalda 4 parça gitmişse 2 ürün ana işte kalır, 7 si bölünür; ana iş 2 parça daha gönderir', async () => {
    const x = await t.isKur({ adimlar: [
      { op: 5, dal: 'B', oncul: [], ikinci: '2' }, { op: 10, dal: 'A', oncul: [], ham: '5', carpan: 3 }, { op: 15, dal: 'A', oncul: [10], carpan: 3 }, { op: 30, oncul: [5, 15] },
    ], fasonOp: 15, adet: 9, stok: '45' });
    await t.say(x.k.id, 9, 0, 5);
    await t.say(x.k.id, 27, 0, 10);
    assert.equal(await t.gidis(x, 4), 0);
    const c = await t.istek<{ mesaj?: string }>('planlama', 'POST', `/adimli-emirler/${x.k.id}/partilere-dagit`, { surum: await surum(x.k.id), partiler: [{ adet: 4 }, { adet: 4 }] });
    assert.equal(c.govde.mesaj, '2 adet fasona gönderildi, ana işte kalır; partilerin toplamı 7 olmalı.');
    const p = await dagitilir(x, [4, 3], 15) as [FasonIsi, FasonIsi];
    assert.deepEqual([await t.gidis(p[0], 12), await t.gidis(p[1], 9), await t.gidis(x, 2)], [0, 0, 0]);
    for (const [n, i] of [x, ...p].entries()) assert.notEqual((await t.gidisYaz(i, 1)).durum, 200, String(n));
    assert.equal(await kayit([x, ...p]), 27);
    assert.ok(Math.abs(await firmada(x) - 45) <= 0.002);
  });
  test('düzeltmeden önce fazla göndermiş iş: dönüş ve gidiş düzeltmesi yazılır, bölme eksi adet göstermez', async () => {
    const x = await giden(9);
    await t.o().sahip.sorgu('UPDATE uretim_emri SET adet = 7 WHERE id = $1', [x.k.id]);
    const c = await t.istek<{ mesaj?: string }>('planlama', 'POST', `/adimli-emirler/${x.k.id}/partilere-dagit`, { surum: await surum(x.k.id), partiler: [{ adet: 1 }, { adet: 1 }] });
    assert.equal(c.govde.mesaj, '9 adet fasona gönderildi, ana işte kalır; dağıtılacak adet kalmadı.');
    assert.equal((await t.gidisDuzelt(x, 7)).durum, 200);
    await t.donusYazildi(x, 7);
  });
});
