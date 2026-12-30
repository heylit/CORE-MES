// 2b (5473): şartlı malzemeden doğan üretim lotunun yolları: iade, tek alış lotunda iki kalite, sonradan gelen karar, bölünmüş iş, kısmi alma, eski iş.
// Ölçü: şartlı giren = şartlı duran + şartlı ürün; lotsuz satır yok; ayrılan sayılmayan kadardır. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { altParcaOrtami, type UstIs } from './alt-parca-ortak.test.ts';
import { BIRAK } from './uygunsuzluk-soy-ortak.test.ts';

type Pay = readonly [KaliteDurumu, number];
interface Is { u: UstIs; hm: number; parti: number }

describe('şartlı malzemeden doğan lotun yolları (gerçek PostgreSQL)', { timeout: 420_000 }, () => {
  const t = altParcaOrtami('sartli_veris_yollari');
  const lotNo = (x: Is): string => `ORN-LT-${String(x.hm)}`;
  // Depoda tek alış lotu; satırları verilen kalitelerdedir, hepsi işe ayrılmıştır.
  const kur = async (paylar: readonly Pay[], g: { lotlu?: boolean } = {}): Promise<Is> => {
    await t.ayarla('stok.uretim-lotu-akisi', g.lotlu === false ? null : true);
    const hm = await t.kart('hammadde'), u = await t.ustAc(hm, 6), sahip = t.o().sahip, kisi = (await t.kisi('yonetici')).id;
    const parti = await t.ekle('INSERT INTO stok_parti (malzeme_id, lot_no, acan_kisi_id) VALUES ($1, $2, $3) RETURNING id::int', [hm, `ORN-LT-${String(hm)}`, kisi]);
    for (const [q, m] of paylar) await sahip.sorgu(`WITH f AS (INSERT INTO stok_hareket_fisi (tur, islem_kimligi, kisi_id) VALUES ('giris', pg_current_xact_id(), $6) RETURNING id),
        h AS (INSERT INTO stok_hareketi (tur, malzeme_id, hedef_konum_id, parti_id, parti_secimi, hedef_kalite_durumu, miktar, giris_kaynagi, kisi_id) VALUES ('giris', $1, $2, $3, 'giris', $4, $5, 'mal_kabul', $6) RETURNING id),
        s AS (INSERT INTO stok_hareket_fisi_satiri (fis_id, hareket_id) SELECT f.id, h.id FROM f, h)
      INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, $3, $4, $5, now())`, [hm, t.yer.depo.konum, parti, q, m, kisi]);
    await sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, uretim_emri_id, miktar) VALUES ($1, $2, 6)', [hm, u.is.id]);
    return { u, hm, parti };
  };
  const gonder = (x: Is, q: KaliteDurumu, m: number, g: { parti?: number; is?: number | null; iade?: true; hm?: number } = {}) => t.istek<{ teslim: { id: number; surum: number } }>('yonetici', 'POST', '/stok/teslimler/gonder', {
    malzemeId: g.hm ?? x.hm, miktar: String(m), statuId: null, partiId: g.parti ?? x.parti, kaliteDurumu: q, uretimEmriId: g.iade === true ? null : g.is === undefined ? x.u.is.id : g.is,
    kaynak: { konumId: g.iade === true ? x.u.yer.konum : t.yer.depo.konum }, hedef: { konumId: g.iade === true ? t.yer.depo.konum : x.u.yer.konum }, kartOnayi: true, not: null, kaynakKimligi: randomUUID() });
  const ver = async (x: Is, q: KaliteDurumu, m: number, g: Parameters<typeof gonder>[3] & { alinan?: number } = {}): Promise<void> => {
    const { teslim } = await t.olur(gonder(x, q, m, g));
    await t.olur(t.istek('yonetici', 'POST', `/stok/teslimler/${String(teslim.id)}/teslim-al`, { surum: teslim.surum, alinan: String(g.alinan ?? m) }));
  };
  const kartlar = (x: Is): Promise<{ id: number; no: string | null }[]> => t.sql('SELECT id::int AS id, lot_no AS no FROM stok_refakat_partisi WHERE uretim_emri_id = $1 ORDER BY id', [x.u.is.id]);
  const lotu = async (x: Is, sira = 0): Promise<{ kart: number; no: string; parti: number }> => (await t.sql<{ kart: number; no: string; parti: number }>(
    'SELECT r.id::int AS kart, r.lot_no AS no, p.id::int AS parti FROM stok_refakat_partisi r JOIN stok_parti p ON p.refakat_partisi_id = r.id WHERE r.uretim_emri_id = $1 AND p.malzeme_id = $2 AND r.lot_no IS NOT NULL ORDER BY r.id', [x.u.is.id, x.hm]))[sira]!;
  const depoda = async (x: Is, q: KaliteDurumu = 'sartli'): Promise<number> => (await t.sql<{ m: number }>("SELECT COALESCE(sum(miktar), 0)::float8 AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND kalite_durumu = $3", [x.hm, t.yer.depo.konum, q]))[0]!.m;
  // Kalite başına ham, işlenmiş ve ürün; sıfır olan yazılmaz. Lotsuz ve eksi satır hiç olmaz.
  const durus = async (x: Is): Promise<Record<string, number>> => {
    const l = await t.sql<{ s: string; m: number; bozuk: boolean }>(
      `SELECT concat(kalite_durumu, ' ', CASE WHEN malzeme_id <> $1 THEN 'urun' WHEN statu_id IS NULL THEN 'ham' ELSE 'islenmis' END) AS s, sum(miktar)::float8 AS m, bool_or(parti_id IS NULL OR miktar < 0) AS bozuk
         FROM stok_bakiye WHERE malzeme_id IN ($1, $2) AND miktar <> 0 GROUP BY 1 ORDER BY 1`, [x.hm, x.u.mamul]);
    assert.ok(l.every((y) => !y.bozuk), `lotsuz ya da eksi satır: ${JSON.stringify(l)}`);
    await t.defter();
    return Object.fromEntries(l.map((y) => [y.s, y.m]));
  };
  const ayrilan = async (x: Is, is = x.u.is.id): Promise<number> => (await t.sql<{ m: number }>('SELECT COALESCE(sum(miktar), 0)::float8 AS m FROM stok_rezerve WHERE malzeme_id = $1 AND uretim_emri_id = $2 AND statu_id IS NULL', [x.hm, is]))[0]!.m;
  let sira = 0;
  const kayitNo = (): string => `ORN-SV-${String(sira += 1)}`;

  for (const q of ['sartli', 'serbest'] as const) {
    test(`sayılmadan iade edilen ${q} lot kalitesini korur, ayrılan değişmez, aynı işe yeniden verilir`, async () => {
      const x = await kur([[q, 6]]);
      await ver(x, q, 4);
      const { parti } = await lotu(x);
      await ver(x, q, 4, { parti, iade: true });
      assert.deepEqual([await durus(x), await depoda(x, q), await ayrilan(x)], [{ [`${q} ham`]: 6 }, 6, 6]);
      await ver(x, q, 4, { parti });
      assert.deepEqual([await depoda(x, q), (await kartlar(x)).length], [2, 1], 'aynı kartla gider');
      await t.basla(x.u);
      await t.say(x.u, 2);
      assert.deepEqual([await durus(x), await ayrilan(x)], [{ [`${q} ham`]: 4, [`${q} islenmis`]: 2 }, 4]);
      // Yarısı sayılmış lot bölünmeden gönderilmez; kural iki kalitede aynıdır.
      const c = await gonder(x, q, 2, { parti, iade: true });
      assert.equal(c.durum, 400);
      assert.deepEqual([await durus(x), await ayrilan(x)], [{ [`${q} ham`]: 4, [`${q} islenmis`]: 2 }, 4]);
    });
  }
  for (const sirasi of [['serbest', 'sartli'], ['sartli', 'serbest']] as const) {
    test(`tek alış lotundaki iki kalite ayrı lotlara gider, ürün 2 serbest 4 şartlı olur (önce ${sirasi[0]})`, async () => {
      const x = await kur([['serbest', 2], ['sartli', 4]]), adet = { serbest: 2, sartli: 4 };
      for (const q of sirasi) await ver(x, q, adet[q]);
      assert.deepEqual([await durus(x), await depoda(x)], [{ 'sartli ham': 4, 'serbest ham': 2 }, 0]);
      await t.basla(x.u);
      for (const op of [10, 20, 30]) for (const [i, q] of sirasi.entries()) await t.kartlaSay(x.u, (await lotu(x, i)).kart, adet[q], op);
      assert.deepEqual([await durus(x), await ayrilan(x)], [{ 'sartli urun': 4, 'serbest urun': 2 }, 0]);
    });
  }
  for (const [ad, sayilan] of [['sayılmadan', 0], ['2si sayılınca', 2]] as const) for (const kaynak of [false, true]) {
    test(`${kaynak ? 'alış lotuna' : 'üretim lotuna'} ${ad} yazılan uygunsuzluk lotu kırmızı yapar, kapanınca şartlı döner`, async () => {
      const x = await kur([['sartli', 6]]);
      await ver(x, 'sartli', 4);
      if (sayilan > 0) { await t.basla(x.u); await t.say(x.u, sayilan); }
      const once = await durus(x), alanlar = { lot: kaynak ? lotNo(x) : (await lotu(x)).no }, no = kayitNo();
      const { surum } = await t.ac(no, alanlar), islenmis = sayilan === 0 ? {} : { 'red islenmis': sayilan };
      assert.deepEqual(await durus(x), kaynak ? { 'red ham': 6 - sayilan, ...islenmis } : { 'red ham': 4 - sayilan, ...islenmis, 'sartli ham': 2 });
      await t.kapandi(no, alanlar, surum, BIRAK);
      assert.deepEqual(await durus(x), once);
    });
  }
  test('bölünmüş işte kola verilen şartlı lot o kolda sayılır, ana işin serbest payı değişmez', async () => {
    const x = await kur([['serbest', 2], ['sartli', 4]]);
    await t.yeniFreze();
    const id = await t.kolAyir(x.u.is.id, 2, 20, 1, x.u.yer), kol = { ...x.u.is, id };
    await ver(x, 'sartli', 2, { is: id });
    await ver(x, 'serbest', 2);
    await ver(x, 'sartli', 2);
    assert.deepEqual([await ayrilan(x), await ayrilan(x, id)], [4, 2]);
    await t.adimaBasla(kol, 10);
    await t.adimaSay(kol, 10, 2);
    assert.deepEqual([await durus(x), await ayrilan(x), await ayrilan(x, id)], [{ 'sartli ham': 2, 'sartli islenmis': 2, 'serbest ham': 2 }, 4, 0]);
    await t.adimaBasla(x.u.is, 10);
    for (const i of [0, 1]) await t.kartlaSay(x.u, (await lotu(x, i)).kart, 2);
    assert.deepEqual([await durus(x), await ayrilan(x)], [{ 'sartli islenmis': 4, 'serbest islenmis': 2 }, 0]);
  });
  test('4 gönderilip 3 alınınca kalan 1 depoda şartlı durur', async () => {
    const x = await kur([['sartli', 6]]);
    await ver(x, 'sartli', 4, { alinan: 3 });
    assert.deepEqual([await durus(x), await depoda(x), await ayrilan(x)], [{ 'sartli ham': 6 }, 3, 6]);
  });
  test('numarasız kartla başlamış iş akışa girmez; şartlı ve serbest malzeme aynı kartla gider', async () => {
    const x = await kur([['serbest', 2], ['sartli', 4]], { lotlu: false });
    await ver(x, 'sartli', 2);
    await t.ayarla('stok.uretim-lotu-akisi', true);
    await ver(x, 'sartli', 2);
    await ver(x, 'serbest', 2);
    assert.deepEqual((await kartlar(x)).map((k) => k.no), [null]);
    assert.equal((await t.sql('SELECT 1 FROM stok_uretim_lotu_emri WHERE uretim_emri_id = $1', [x.u.is.id])).length, 0);
    await t.basla(x.u);
    await t.say(x.u, 6);
    assert.deepEqual([await durus(x), await ayrilan(x)], [{ 'sartli islenmis': 4, 'serbest islenmis': 2 }, 0]);
  });
  // İşin bütün izi: akış işareti, kart, lot, ayrılan, stok, hareket, teslim.
  const iz = async (x: Is, hm = x.hm): Promise<unknown> => (await t.sql(
    `SELECT (SELECT count(*)::int FROM stok_uretim_lotu_emri WHERE uretim_emri_id = $1) AS akis, (SELECT count(*)::int FROM stok_refakat_partisi WHERE uretim_emri_id = $1) AS kart,
            (SELECT count(*)::int FROM stok_parti WHERE malzeme_id = $2) AS lot, (SELECT count(*)::int FROM stok_hareketi WHERE malzeme_id = $2) AS hareket, (SELECT count(*)::int FROM stok_teslim WHERE malzeme_id = $2) AS teslim,
            (SELECT json_agg(b ORDER BY b.konum_id, b.parti_id, b.kalite_durumu) FROM stok_bakiye b WHERE b.malzeme_id = $2) AS stok, (SELECT json_agg(r ORDER BY r.uretim_emri_id) FROM stok_rezerve r WHERE r.malzeme_id = $2) AS ayrilan`, [x.u.is.id, hm]))[0];
  for (const q of ['karar_bekliyor', 'red'] as const) {
    test(`reddedilen ${q} verişi iz bırakmaz; iş adı yazılmadan gönderim bugünkü gibi geçer`, async () => {
      const x = await kur([['serbest', 2], [q, 4]]);
      await ver(x, 'serbest', 2);
      const once = await iz(x);
      assert.equal((await gonder(x, q, 4)).durum, 400);
      assert.deepEqual(await iz(x), once);
      await ver(x, q, 4, { is: null });
      assert.equal((await durus(x))[`${q} ham`], 4);
    });
  }
  test('reçete dışı şartlı malzeme: Durdurur iz bırakmaz, Uyarır lotu açar ve uyarır', async () => {
    const x = await kur([['sartli', 6]]), y = await kur([['sartli', 4]]);
    try {
      await t.ayarla('stok.recete-disi-lot', 'durdur');
      const once = await iz(x, y.hm);
      assert.equal((await gonder(x, 'sartli', 4, { hm: y.hm, parti: y.parti })).durum, 400);
      assert.deepEqual(await iz(x, y.hm), once);
    } finally { await t.ayarla('stok.recete-disi-lot', null); }
    await t.o().sahip.sorgu('DELETE FROM stok_rezerve WHERE malzeme_id = $1', [y.hm]);
    await ver(x, 'sartli', 4, { hm: y.hm, parti: y.parti });
    assert.deepEqual((await kartlar(x)).map((k) => k.no !== null), [true]);
    assert.equal((await t.sql("SELECT 1 FROM denetim_kaydi WHERE yol = '/stok/refakat-partileri/recete-disi' AND govde->>'uretimEmriId' = $1", [String(x.u.is.id)])).length, 1);
  });
});
