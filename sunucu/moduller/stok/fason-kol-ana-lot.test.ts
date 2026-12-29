import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { before, describe, test } from 'node:test';
import { testAcilisKontrolModeli } from '../uretim-emirleri/disari.ts';
import { fasonOrtami, type FasonIsi } from './elle-payi-fason-ortak.test.ts';

// 5514: malzemesi üretim lotuyla verilmiş ya da ilk operasyonu sayılmış iş bölünür, bölünenin parçası fasona gider. Lot ana işindir, dönüş bölünenin
// operasyonunu sayar. Veriler uydurmadır.
describe('ana işin üretim lotunda fasona giden kol: dönüş yazılır', () => {
  const t = fasonOrtami('stok_fason_kol_ana_lot');
  const { istek, o } = t;
  before(async () => {
    await o().sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('stok.uretim-lotu-akisi', 'true'::jsonb, $1) ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger", [t.yonetici()]);
    await t.karantinaAc();
  });
  type Is = FasonIsi & { lot: number };
  // [lotun emri, yer, parçanın çıktığı operasyon, kalite, adet (parçası 5 kg)]; yer: firma, giris (dönüşün konduğu yer) ya da istasyon.
  const lotlar = (x: FasonIsi) => o().sahip.sorgu<{ e: number | null; y: string; s: number | null; q: string; m: number }>(
    `SELECT p.uretim_emri_id AS e, CASE WHEN k.firma_yeri THEN 'firma' WHEN k.tur = 'istasyon' THEN 'istasyon' ELSE 'giris' END AS y,
            (SELECT split_part(s.kaynak_adim, '-o', 2)::int FROM recete_rota_statu s WHERE s.id = b.statu_id) AS s, b.kalite_durumu AS q, sum(b.miktar)::float8 / 5 AS m
       FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id LEFT JOIN stok_parti p ON p.id = b.parti_id WHERE b.malzeme_id = $1 AND b.miktar <> 0 GROUP BY 1, 2, 3, 4 ORDER BY 1, 2, 3, 4`, [x.k.ham]).then((l) => l.map((r) => [r.e, r.y, r.s, r.q, r.m]));
  const kolIsi = async (x: Is, id: number): Promise<Is> => ({ ...x, isEmriId: await t.adimi(id, 20), k: { ...x.k, id } });
  const kismiFason = async (x: Is, adet: number, op = 20): Promise<Is> => {
    const c = await istek('yonetici', 'POST', `/adimli-emirler/${String(x.k.id)}/is-emirleri/${String(await t.adimi(x.k.id, op))}/kismi-fason`, { adet, firmaId: x.firma, surum: await t.surum(x.k.id) });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return kolIsi(x, (await o().sahip.tek<{ id: number }>('SELECT max(id) AS id FROM uretim_emri WHERE ust_emir_id = $1', [x.k.id]))!.id);
  };
  // Dokuz parçanın ilk operasyonu lotuyla sayılmıştır.
  const kur = async (kontrol: 'rota' | 'karantina' = 'karantina'): Promise<Is> => {
    testAcilisKontrolModeli(kontrol);
    const k = await t.kur({ stok: '0' }).finally(() => testAcilisKontrolModeli('karantina')), x = { k, firma: await t.fasonFirmasi(), isEmriId: 0, lot: 0 };
    const lot = (await t.uretimLotuKoy(x, '45', 9)).id;
    await t.lotaSay(x, lot, 9);
    return { ...x, lot };
  };
  const istasyonaTasi = async (x: Is): Promise<void> => {
    for (const r of await o().sahip.sorgu<{ k: number; p: number; s: number; m: string }>("SELECT b.konum_id AS k, b.parti_id::int AS p, b.statu_id AS s, b.miktar::text AS m FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE b.malzeme_id = $1 AND b.miktar > 0 AND b.kalite_durumu = 'serbest' AND k.tur <> 'istasyon'", [x.k.ham])) {
      const g = await istek<{ teslim: { id: number; surum: number } }>('yonetici', 'POST', '/stok/teslimler/gonder', { malzemeId: x.k.ham, miktar: String(Number(r.m)), statuId: r.s, kaynak: { konumId: r.k }, hedef: { istasyonId: t.istasyon() }, partiId: r.p, uretimEmriId: x.k.id, kaynakKimligi: randomUUID() });
      assert.equal(g.durum, 200, JSON.stringify(g.govde));
      const c = await istek('yonetici', 'POST', `/stok/teslimler/${g.govde.teslim.id}/teslim-al`, { surum: g.govde.teslim.surum, alinan: String(Number(r.m)) });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
    }
  };

  for (const kanal of ['ret', 'terminal'] as const) for (const once of [true, false]) {
    test(`${kanal}, içeride kalan ${once ? 'dönüşten önce' : 'dönüşten sonra'} sayılır: dönüş ve son operasyon yazılır, stokta bir şey kalmaz`, async () => {
      t.kanalSec(kanal);
      const x = await kur(), kol = await kismiFason(x, 4);
      assert.equal(await t.gidis(kol, 4), 0);
      if (once) await t.lotaSay(x, x.lot, 5);
      await t.donusYazildi(kol, 4);
      if (!once) await t.lotaSay(x, x.lot, 5);
      assert.deepEqual(await lotlar(x), [[x.k.id, 'giris', 20, 'karar_bekliyor', 4], [x.k.id, 'istasyon', 20, 'serbest', 5]]);
      await t.fasonKarari(kol, { serbest: 4 });
      await istasyonaTasi(x);
      await t.lotaSay(x, x.lot, 9);
      await t.denkMi(x.k);
      t.kanalSec('ret');
    });
  }
  test('kısım kısım dönüş: her seferinde yalnız dönen kadar, firmadaki ve istasyondaki parça yerinde kalır', async () => {
    const x = await kur(), kol = await kismiFason(x, 4);
    await t.gidis(kol, 4);
    await t.donusYazildi(kol, 1);
    assert.deepEqual(await lotlar(x), [[x.k.id, 'firma', 10, 'serbest', 3], [x.k.id, 'giris', 20, 'karar_bekliyor', 1], [x.k.id, 'istasyon', 10, 'serbest', 5]]);
    await t.donusYazildi(kol, 3);
    assert.deepEqual(await lotlar(x), [[x.k.id, 'giris', 20, 'karar_bekliyor', 4], [x.k.id, 'istasyon', 10, 'serbest', 5]]);
  });
  test('iki kol aynı lottan gider: birinin dönüşü ötekinin parçasını saymaz', async () => {
    const x = await kur(), a = await kismiFason(x, 2), b = await kismiFason(x, 3);
    await t.gidis(a, 2);
    await t.gidis(b, 3);
    await t.donusYazildi(b, 3);
    assert.deepEqual(await lotlar(x), [[x.k.id, 'firma', 10, 'serbest', 2], [x.k.id, 'giris', 20, 'karar_bekliyor', 3], [x.k.id, 'istasyon', 10, 'serbest', 4]]);
    await t.donusYazildi(a, 2);
    assert.deepEqual(await lotlar(x), [[x.k.id, 'giris', 20, 'karar_bekliyor', 5], [x.k.id, 'istasyon', 10, 'serbest', 4]]);
  });
  test('dönen parçanın biri reddedilir: kırmızı ana işin lotunda, adedi kadar', async () => {
    const x = await kur(), kol = await kismiFason(x, 4);
    await t.gidis(kol, 4);
    await t.donusYazildi(kol, 4);
    await t.fasonKarari(kol, { serbest: 3, red: 1 });
    assert.deepEqual((await lotlar(x)).filter((r) => r[1] === 'giris').map((r) => [r[0], r[2], r[3], r[4]]).sort((p, q) => String(p[2]).localeCompare(String(q[2]))), [[x.k.id, 20, 'red', 1], [x.k.id, 20, 'serbest', 3]]);
  });
  test('partilere dağıtılmış işin partisinden bölünen: lot iki üstteki işindir, dönüş yazılır', async () => {
    const x = await kur();
    const [, p] = await t.dagit(x.k.id, [5, 4]) as [number, number];
    const kol = await kismiFason(await kolIsi(x, p), 2);
    assert.equal(await t.gidis(kol, 2), 0);
    await t.donusYazildi(kol, 2);
    assert.deepEqual(await lotlar(x), [[x.k.id, 'giris', 20, 'karar_bekliyor', 2], [x.k.id, 'istasyon', 10, 'serbest', 7]]);
  });
  // Bölünen işin operasyonu bütünüyle fasona alınır.
  const fasonaAl = async (x: Is, emir: number, op: number): Promise<Is> => {
    const c = await istek('yonetici', 'POST', `/adimli-emirler/${emir}/uretim-yeri`, { opNo: op, yer: 'fason', firmaId: x.firma, terminGun: null, surum: await t.surum(emir) });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return { ...x, isEmriId: await t.adimi(emir, op), k: { ...x.k, id: emir } };
  };
  for (const [ad, bol] of [['partilere dağıtılan', async (x: Is) => (await t.dagit(x.k.id, [5, 4]))[1]!], ['ikiye bölünen', (x: Is) => t.kolAyir(x.k.id, 2, 4)]] as const) test(`${ad} işin operasyonu bütünüyle fasonda: dönüş yazılır, öteki parça yerinde kalır`, async () => {
    const x = await kur(), p = await fasonaAl(x, await bol(x), 20);
    assert.equal(await t.gidis(p, 4), 0);
    await t.donusYazildi(p, 4);
    assert.deepEqual(await lotlar(x), [[x.k.id, 'giris', 20, 'karar_bekliyor', 4], [x.k.id, 'istasyon', 10, 'serbest', 5]]);
  });
  test('partinin son operasyonu fasonda: ürün döner, parça ana işin lotundan düşer', async () => {
    const x = await kur();
    await t.lotaSay(x, x.lot, 9);
    const [, b] = await t.dagit(x.k.id, [5, 4]) as [number, number];
    const p = await fasonaAl(x, b, 30), urun = (await o().sahip.tek<{ m: number }>('SELECT malzeme_no AS m FROM uretim_emri WHERE id = $1', [b]))!.m;
    assert.equal(await t.gidis(p, 4), 0);
    await t.donusYazildi(p, 4, { malzemeId: urun });
    assert.deepEqual([await lotlar(x), await t.toplam(urun)], [[[x.k.id, 'istasyon', 20, 'serbest', 5]], 4]);
  });
  test('dönen parça kontrol istemiyorsa serbest girer; gidişi düzeltmeden önce yazılmış iş aynı yoldan kapanır', async () => {
    const x = await kur('rota'), kol = await kismiFason(x, 4);
    await t.gidis(kol, 4);
    await t.donusYazildi(kol, 4);
    assert.deepEqual(await lotlar(x), [[x.k.id, 'giris', 20, 'serbest', 4], [x.k.id, 'istasyon', 10, 'serbest', 5]]);
  });
});
