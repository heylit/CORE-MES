// 2c (5473): malzemesi gelmeden sayılan işin üretim lotu ilk sayımda doğar; gelen malzeme aynı lota gider. Veriler uydurmadır (ORN-).
// Ölçü: tek kart; malzeme gelince eksi kalmaz; ham + işlenmiş, verilen kadardır. Eksi, malzeme gelene kadar bugünkü lotsuz satırda görünür.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { emirSayim, kararliSayimiSonuclandir, operatorTerminaliyle, sayimKanaliyla } from '../uretim-emirleri/disari.ts';
import { altParcaOrtami, type UstIs } from './alt-parca-ortak.test.ts';
import { emirBittiYansit } from './servis/emir-kapanisi.ts';
import { BIRAK } from './uygunsuzluk-soy-ortak.test.ts';

interface Is { u: UstIs; hm: number }
interface Kart { id: number; no: string | null; adet: number | null; kaynak: number | null; durum: string }

describe('ilk sayımda doğan lot (gerçek PostgreSQL)', { timeout: 420_000 }, () => {
  const t = altParcaOrtami('ilk_sayim_lotu');
  const alis = async (hm: number, miktar = 6, konumId = t.yer.depo.konum): Promise<number> => {
    await t.olur(t.istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: hm, miktar: String(miktar), konumId }] }));
    return (await t.sql<{ p: number }>('SELECT max(id)::int AS p FROM stok_parti WHERE malzeme_id = $1', [hm]))[0]!.p;
  };
  const kur = async (g: { acik?: boolean; opler?: number; hm?: number } = {}): Promise<Is> => {
    await t.ayarla('stok.uretim-lotu-akisi', g.acik === false ? null : true);
    const hm = g.hm ?? await t.kart('hammadde'), u = await t.ustAc(hm, 6, g.opler === undefined ? {} : { opler: g.opler });
    await t.o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, uretim_emri_id, miktar) VALUES ($1, $2, 6)', [hm, u.is.id]);
    return { u, hm };
  };
  const gonder = (x: Is, parti: number, m: number, g: { hm?: number; kalite?: KaliteDurumu } = {}) => t.istek<{ teslim: { id: number; surum: number } }>('yonetici', 'POST', '/stok/teslimler/gonder', {
    malzemeId: g.hm ?? x.hm, miktar: String(m), statuId: null, partiId: parti, kaliteDurumu: g.kalite ?? 'serbest', uretimEmriId: x.u.is.id, kaynak: { konumId: t.yer.depo.konum }, hedef: { konumId: x.u.yer.konum },
    kartOnayi: true, not: null, kaynakKimligi: randomUUID() });
  const al = (c: { teslim: { id: number; surum: number } }, m: number): Promise<unknown> => t.olur(t.istek('yonetici', 'POST', `/stok/teslimler/${String(c.teslim.id)}/teslim-al`, { surum: c.teslim.surum, alinan: String(m) }));
  const ver = async (x: Is, parti: number, m: number, g: Parameters<typeof gonder>[3] = {}): Promise<void> => { await al(await t.olur(gonder(x, parti, m, g)), m); };
  const kartlar = (x: Is): Promise<Kart[]> => t.sql('SELECT id::int AS id, lot_no AS no, adet, parti_id::int AS kaynak, durum FROM stok_refakat_partisi WHERE uretim_emri_id = $1 ORDER BY id', [x.u.is.id]);
  const tekKart = async (x: Is): Promise<Kart> => { const l = await kartlar(x); assert.equal(l.length, 1, JSON.stringify(l)); return l[0]!; };
  // Depodaki alış lotu dışındaki bütün satırlar: durumu, lotlu mu, miktarı.
  const durus = async (x: Is): Promise<Record<string, number>> => {
    await t.defter();
    return Object.fromEntries((await t.sql<{ s: string; m: number }>(
      `SELECT concat(CASE b.kalite_durumu WHEN 'serbest' THEN '' ELSE b.kalite_durumu || ' ' END, CASE WHEN b.malzeme_id <> $1 THEN 'ürün' WHEN b.statu_id IS NULL THEN 'ham' ELSE 'işlenmiş' END, CASE WHEN b.parti_id IS NULL THEN ' lotsuz' ELSE '' END) AS s,
              sum(b.miktar)::float8 AS m
         FROM stok_bakiye b LEFT JOIN stok_parti p ON p.id = b.parti_id
        WHERE b.malzeme_id IN ($1, $2) AND b.miktar <> 0 AND (b.parti_id IS NULL OR p.refakat_partisi_id IS NOT NULL) GROUP BY 1, b.miktar < 0 ORDER BY 1`, [x.hm, x.u.mamul])).map((y) => [y.s, y.m]));
  };
  const ayrilan = async (x: Is): Promise<number> => (await t.sql<{ m: number }>('SELECT COALESCE(sum(miktar), 0)::float8 AS m FROM stok_rezerve WHERE malzeme_id = $1 AND uretim_emri_id = $2 AND statu_id IS NULL', [x.hm, x.u.is.id]))[0]!.m;
  const akista = async (x: Is): Promise<boolean> => (await t.sql('SELECT 1 FROM stok_uretim_lotu_emri WHERE uretim_emri_id = $1', [x.u.is.id])).length === 1;
  const ilkSay = async (x: Is, m = 3): Promise<void> => { await t.basla(x.u); await t.say(x.u, m); };
  const hurdaSay = async (x: Is, adet: number): Promise<void> => {
    const operator = await t.kisi('operator'), isEmriId = await t.isEmriNo(x.u.is.id, 10);
    const neden = (await t.sql<{ id: number }>('SELECT min(id)::int AS id FROM hurda_nedeni WHERE aktif', []))[0]!.id;
    await t.tx((db) => operatorTerminaliyle(db, () => sayimKanaliyla(db, 'terminal', () => emirSayim(db, operator, x.u.is.id, { tur: 'hurda', adet, hurdaNedeniId: neden }, { isEmriId }))));
  };
  const sonunaKadar = async (x: Is): Promise<void> => {
    const { id } = await tekKart(x);
    for (const op of [20, 30]) await t.kartlaSay(x.u, id, 6, op);
    assert.deepEqual([await durus(x), await ayrilan(x)], [{ ürün: 6 }, 0]);
  };

  test('3 sayılır, 6 malzeme gelir, iş biter: tek kart, 6 adet', async () => {
    const x = await kur();
    const p = await alis(x.hm);
    await ilkSay(x);
    const bos = await tekKart(x);
    assert.deepEqual([bos.adet, bos.kaynak, await akista(x), await durus(x), await ayrilan(x)], [null, null, true, { 'ham lotsuz': -3, 'işlenmiş lotsuz': 3 }, 3]);
    await ver(x, p, 6);
    assert.deepEqual(await tekKart(x), { ...bos, adet: 6, kaynak: p });
    assert.deepEqual([await durus(x), await ayrilan(x)], [{ ham: 3, işlenmiş: 3 }, 3]);
    await t.say(x.u, 3);
    await sonunaKadar(x);
  });
  test('malzeme iki alış lotundan 2 ve 4 gelir: eksi sürdükçe aynı lota gider, lot sonra bölünür', async () => {
    const x = await kur(), a = await alis(x.hm, 2), b = await alis(x.hm, 4);
    await ilkSay(x);
    await ver(x, a, 2);
    assert.deepEqual([(await tekKart(x)).adet, await durus(x)], [null, { 'ham lotsuz': -1, 'işlenmiş lotsuz': 1, işlenmiş: 2 }]);
    await ver(x, b, 4);
    const k = await tekKart(x);
    assert.deepEqual([k.adet, k.kaynak, await durus(x), await ayrilan(x)], [6, a, { ham: 3, işlenmiş: 3 }, 3]);
    await t.say(x.u, 3);
    const c = await t.istek('yonetici', 'POST', `/stok/uretim-lotlari/${String(k.id)}/bol`, { miktar: '2', malzemeId: x.hm });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual([(await kartlar(x)).map((y) => y.adet), await durus(x)], [[6, 2], { işlenmiş: 6 }]);
  });
  test('kapanmış işin depoya dönen malzemesi (5594) 1, 1 ve 4 gelince de aynı lota girer', async () => {
    const a = await kur(), p = await alis(a.hm);
    await ver(a, p, 6);
    const [eski] = await t.sql<{ p: number }>('SELECT p.id::int AS p FROM stok_parti p JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id WHERE r.uretim_emri_id = $1', [a.u.is.id]);
    await al(await t.olur(t.istek<{ teslim: { id: number; surum: number } }>('yonetici', 'POST', '/stok/teslimler/gonder', { malzemeId: a.hm, miktar: '6', statuId: null, partiId: eski!.p, kaliteDurumu: 'serbest', uretimEmriId: a.u.is.id,
      kaynak: { konumId: a.u.yer.konum }, hedef: { konumId: t.yer.depo.konum }, kartOnayi: true, not: null, kaynakKimligi: randomUUID() })), 6);
    await t.o().sahip.sorgu('DELETE FROM stok_rezerve WHERE uretim_emri_id = $1', [a.u.is.id]);
    await t.sql("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [a.u.is.id]);
    const x = await kur({ hm: a.hm });
    await ilkSay(x);
    for (const [m, adet] of [[1, null], [1, null], [4, 6]] as const) {
      await ver(x, eski!.p, m);
      const k = await tekKart(x);
      assert.deepEqual([k.adet, k.kaynak], [adet, p], `${String(m)} geldi`);
    }
    assert.deepEqual([await durus(x), await ayrilan(x)], [{ ham: 3, işlenmiş: 3 }, 3]);
    const soy = await t.sql('SELECT y.tur, y.miktar::float8 AS m FROM stok_uretim_lotu_soyu y JOIN stok_parti p ON p.refakat_partisi_id = y.ust_refakat_partisi_id WHERE p.id = $1 ORDER BY y.id', [eski!.p]);
    assert.deepEqual(soy, [1, 1, 4].map((m) => ({ tur: 'tuketim', m })));
    await t.say(x.u, 3);
    await sonunaKadar(x);
  });
  test('eksi kapandıktan sonra gelen ve lot yoldayken gönderilen malzeme kendi numarasını alır', async () => {
    const x = await kur(), p = await alis(x.hm);
    await ilkSay(x);
    await ver(x, p, 4);
    await ver(x, p, 2);
    assert.deepEqual([(await kartlar(x)).map((k) => k.adet), await durus(x)], [[4, 2], { ham: 3, işlenmiş: 3 }]);
    const y = await kur(), q = await alis(y.hm);
    await ilkSay(y);
    const [bir, iki] = [await t.olur(gonder(y, q, 2)), await t.olur(gonder(y, q, 4))];
    await al(iki, 4);
    await al(bir, 2);
    assert.deepEqual([(await kartlar(y)).length, await durus(y), await ayrilan(y)], [2, { ham: 3, işlenmiş: 3 }, 3]);
  });
  for (const [ad, sira] of [['ilk', 0], ['ikinci', 1]] as const) {
    test(`sayımla doğan lota bağlanan ${ad} alış lotuna yazılan uygunsuzluk sayılmış ve sayılmamış parçayı kırmızı yapar`, async () => {
      const x = await kur(), l = [await alis(x.hm, 2), await alis(x.hm, 4)], no = `ORN-IS-${String(sira)}`;
      await ilkSay(x);
      await ver(x, l[0]!, 2);
      await ver(x, l[1]!, 4);
      const alanlar = { lot: (await t.sql<{ no: string }>('SELECT lot_no AS no FROM stok_parti WHERE id = $1', [l[sira]!]))[0]!.no };
      const { surum } = await t.ac(no, alanlar);
      assert.deepEqual(await durus(x), { 'red ham': 3, 'red işlenmiş': 3 });
      await t.kapandi(no, alanlar, surum, BIRAK);
      assert.deepEqual(await durus(x), { ham: 3, işlenmiş: 3 });
    });
  }
  test('alt işin parçası gelince de aynı lota gider', async () => {
    const c = await t.kur(true, { ayniYer: true });
    const x: Is = { u: c.ust, hm: c.alt.urun };
    await t.yolla(c.alt.urun, c.alt.parti, c.alt.konum, t.yer.depo.konum, 6, null);
    await ilkSay(x);
    const bos = await tekKart(x);
    await t.yolla(c.alt.urun, c.alt.parti, t.yer.depo.konum, c.ust.yer.konum, 6, c.ust.is.id);
    assert.deepEqual(await tekKart(x), { ...bos, adet: 6, kaynak: c.alt.parti });
    await t.say(x.u, 3);
    await sonunaKadar(x);
  });
  test('sayım 0\'a inip yeniden sayılınca kart aynıdır, ikinci numara doğmaz', async () => {
    const x = await kur(), p = await alis(x.hm);
    await ilkSay(x);
    const bos = await tekKart(x);
    await t.say(x.u, -3);
    assert.deepEqual(await durus(x), {});
    await t.say(x.u, 4);
    assert.deepEqual(await tekKart(x), bos);
    await ver(x, p, 6);
    assert.deepEqual([(await tekKart(x)).adet, await durus(x)], [6, { ham: 2, işlenmiş: 4 }]);
  });
  test('ikinci malzeme ve şartlı malzeme bekleyen lota girmez; önce sayılan parça şartlı malzemeden yapılmıştır, şartını alır (5744)', async () => {
    const x = await kur(), baska = await t.kart('hammadde'), p2 = await alis(baska), p = await alis(x.hm);
    await ilkSay(x);
    const bos = await tekKart(x);
    await ver(x, p2, 6, { hm: baska });
    assert.deepEqual([(await kartlar(x)).length, (await kartlar(x))[0]], [2, bos]);
    await t.o().sahip.sorgu("UPDATE stok_bakiye SET kalite_durumu = 'sartli' WHERE parti_id = $1", [p]);
    await t.o().sahip.sorgu('ALTER TABLE stok_hareketi DISABLE TRIGGER USER');
    await t.o().sahip.sorgu("UPDATE stok_hareketi SET hedef_kalite_durumu = 'sartli' WHERE parti_id = $1", [p]);
    await t.o().sahip.sorgu('ALTER TABLE stok_hareketi ENABLE TRIGGER USER');
    await ver(x, p, 6, { kalite: 'sartli' });
    assert.deepEqual([(await kartlar(x)).length, (await kartlar(x))[0]], [3, bos]);
    assert.deepEqual(await durus(x), { 'sartli ham': 3, 'sartli işlenmiş': 3 });
  });
  test('araya giren şartlı malzeme bekleyen lotun adedini kapatmaz', async () => {
    const x = await kur(), p = await alis(x.hm), sartli = await alis(x.hm, 1);
    await t.o().sahip.sorgu("UPDATE stok_bakiye SET kalite_durumu = 'sartli' WHERE parti_id = $1", [sartli]);
    await t.o().sahip.sorgu('ALTER TABLE stok_hareketi DISABLE TRIGGER USER');
    await t.o().sahip.sorgu("UPDATE stok_hareketi SET hedef_kalite_durumu = 'sartli' WHERE parti_id = $1", [sartli]);
    await t.o().sahip.sorgu('ALTER TABLE stok_hareketi ENABLE TRIGGER USER');
    await ilkSay(x, 5);
    await ver(x, p, 2);
    await ver(x, sartli, 1, { kalite: 'sartli' });
    await ver(x, p, 3);
    assert.deepEqual((await kartlar(x)).map((k) => k.adet), [5, 1]);
  });
  test('ilk giriş hurdaysa da lot doğar ve malzeme aynı lota gelir', async () => {
    const x = await kur(), p = await alis(x.hm);
    await t.basla(x.u);
    await hurdaSay(x, 1);
    await t.say(x.u, 2);
    await ver(x, p, 6);
    assert.deepEqual([(await tekKart(x)).adet, await durus(x)], [6, { ham: 3, işlenmiş: 2 }]);
  });
  test('iki kişi aynı anda kartsız sayınca tek lot doğar', async () => {
    const x = await kur(), p = await alis(x.hm);
    await t.basla(x.u);
    await Promise.all([t.say(x.u, 1), t.say(x.u, 2)]);
    await ver(x, p, 6);
    assert.deepEqual([(await tekKart(x)).adet, await durus(x)], [6, { ham: 3, işlenmiş: 3 }]);
  });
  test('sayım ile veriş aynı anda gelince eksi ve ikinci boş kart kalmaz', async () => {
    const x = await kur(), p = await alis(x.hm);
    await t.basla(x.u);
    await Promise.all([t.say(x.u, 3), ver(x, p, 6)]);
    assert.deepEqual([(await tekKart(x)).adet, await ayrilan(x)], [6, 3]);
    assert.deepEqual(await durus(x), { ham: 3, işlenmiş: 3 });
  });
  test('iki veriş aynı anda gelince malzeme dengesi tutar, eksi kalmaz', async () => {
    const x = await kur(), a = await alis(x.hm, 2), b = await alis(x.hm, 4);
    await ilkSay(x);
    await Promise.all([ver(x, a, 2), ver(x, b, 4)]);
    assert.deepEqual([await durus(x), await ayrilan(x)], [{ ham: 3, işlenmiş: 3 }, 3]);
  });
  test('reddedilen ilk sayım akış işareti ve kart bırakmaz', async () => {
    const x = await kur();
    await t.basla(x.u);
    const operator = await t.kisi('operator'), isEmriId = await t.isEmriNo(x.u.is.id, 10);
    await assert.rejects(t.tx((db) => emirSayim(db, operator, x.u.is.id, { tur: 'saglam', adet: 3 }, { ilkParca: 'gerekmez', isEmriId })), /yetmiyor/);
    assert.deepEqual([await kartlar(x), await akista(x), await durus(x)], [[], false, {}]);
  });
  test('malzemesi gelmeyen işin sayımı 0\'a inip iş bitince boş kart kapanır; parçası olan kart kapanmaz', async () => {
    const x = await kur();
    await ilkSay(x);
    await t.tx((db) => emirBittiYansit(db, { uretimEmriId: x.u.is.id, kisiId: 1 }));
    assert.equal((await tekKart(x)).durum, 'acik');
    await t.say(x.u, -3);
    await t.tx((db) => emirBittiYansit(db, { uretimEmriId: x.u.is.id, kisiId: 1 }));
    assert.equal((await tekKart(x)).durum, 'iptal');
  });
  test('malzemesi hiç gelmeyen iş biterse ürün lotun numarasını taşır, eksi stokçunun listesinde kalır', async () => {
    const x = await kur();
    await ilkSay(x, 6);
    const { id, no } = await tekKart(x);
    for (const op of [20, 30]) await t.kartlaSay(x.u, id, 6, op);
    assert.deepEqual(await durus(x), { 'ham lotsuz': -6, ürün: 6 });
    assert.deepEqual(await t.sql("SELECT r.lot_no AS no FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id WHERE b.malzeme_id = $1", [x.u.mamul]), [{ no }]);
  });

  test('hazırlık listesinden gelen malzeme de bekleyen lota gider', async () => {
    const x = await kur();
    const goz = (kod: string): Promise<number> => t.ekle("INSERT INTO stok_konum (depo_id, kod, tur) SELECT min(id), $1, 'depo_zemini' FROM stok_depo RETURNING id::int", [`${kod}-${String(x.u.is.id)}`]);
    const hazirlik = await goz('ORN-HAZ');
    await alis(x.hm, 6, await goz('ORN-DEPO'));
    await ilkSay(x);
    const bos = await tekKart(x);
    const komut = <T>(yol: string, govde: object): Promise<T> => t.olur(t.istek<T>('yonetici', 'POST', yol, govde));
    const { istek } = await komut<{ istek: { id: number } }>('/stok/malzeme-istekleri/ac', { malzemeId: x.hm, miktar: '6', istasyonId: x.u.yer.id, uretimEmriId: x.u.is.id, not: null, kaynakKimligi: randomUUID() });
    const liste = await komut<{ toplama: { id: number; surum: number }; adimlar: { id: number }[] }>('/stok/toplamalar', { ad: 'ORN hazirlik', kalemler: [], istekIdler: [istek.id], hedef: { konumId: hazirlik } });
    const yol = `/stok/toplamalar/${String(liste.toplama.id)}`;
    const toplandi = await komut<{ toplama: { surum: number } }>(`${yol}/adimlar/${String(liste.adimlar[0]!.id)}/topla`, { surum: liste.toplama.surum });
    await komut(`${yol}/kapat`, { surum: toplandi.toplama.surum, durum: 'bitti' });
    assert.deepEqual([(await tekKart(x)).id, (await tekKart(x)).adet, await durus(x)], [bos.id, 6, { ham: 6, 'ham lotsuz': -3, 'işlenmiş lotsuz': 3 }]);
    const lot = (await t.sql<{ p: number }>('SELECT parti_id::int AS p FROM stok_bakiye WHERE konum_id = $1 AND miktar = 6', [hazirlik]))[0]!.p;
    await t.yolla(x.hm, lot, hazirlik, x.u.yer.konum, 6, x.u.is.id);
    assert.deepEqual([(await tekKart(x)).id, await durus(x), await ayrilan(x)], [bos.id, { ham: 3, işlenmiş: 3 }, 3]);
  });
  test('boş kart okutularak da sayılır; malzeme gelince okutulan sayım da aynı lottadır', async () => {
    const x = await kur(), p = await alis(x.hm);
    await ilkSay(x, 1);
    const { id } = await tekKart(x);
    await t.kartlaSay(x.u, id, 2);
    await ver(x, p, 6);
    await t.kartlaSay(x.u, id, 3);
    await sonunaKadar(x);
  });
  test('onay bekleyen ilk parça da lotu doğurur, onaylanınca parça aynı lottadır', async () => {
    const x = await kur(), p = await alis(x.hm);
    await t.basla(x.u);
    const operator = await t.kisi('operator'), isEmriId = await t.isEmriNo(x.u.is.id, 10);
    await t.tx((db) => operatorTerminaliyle(db, () => sayimKanaliyla(db, 'terminal', () => emirSayim(db, operator, x.u.is.id, { tur: 'saglam', adet: 1 }, { kararBekliyor: true, isEmriId }))));
    const bos = await tekKart(x);
    await ver(x, p, 6);
    await t.tx((db) => kararliSayimiSonuclandir(db, 1, x.u.is.id, 'onay', isEmriId));
    await t.say(x.u, 5);
    assert.deepEqual([(await tekKart(x)).id, (await tekKart(x)).adet], [bos.id, 6]);
    await sonunaKadar(x);
  });

  // Lot doğmayan işler bugünkü gibi kalır.
  test('akış kapalıyken ve tek operasyonlu işte lot doğmaz', async () => {
    for (const g of [{ acik: false }, { opler: 1 }]) {
      const x = await kur(g);
      await t.adimaBasla(x.u.is, 10);
      await t.say(x.u, 3);
      assert.deepEqual([await kartlar(x), await akista(x)], [[], false]);
    }
  });
  test('sayımı akış açılmadan başlamış yarım işte lot sayımla doğmaz', async () => {
    for (const kararBekliyor of [false, true]) {
      const x = await kur({ acik: false });
      await t.basla(x.u);
      const operator = await t.kisi('operator'), isEmriId = await t.isEmriNo(x.u.is.id, 10);
      await t.tx((db) => operatorTerminaliyle(db, () => sayimKanaliyla(db, 'terminal', () => emirSayim(db, operator, x.u.is.id, { tur: 'saglam', adet: 1 }, { kararBekliyor, ilkParca: 'gerekmez', isEmriId }))));
      await t.ayarla('stok.uretim-lotu-akisi', true);
      await t.say(x.u, 2);
      assert.deepEqual([await kartlar(x), await akista(x)], [[], false]);
    }
  });
  test('malzemesi elle verilmiş işte lot sayımla doğmaz', async () => {
    const x = await kur(), p = await alis(x.hm);
    await t.olur(t.istek('yonetici', 'POST', '/stok/cikis', { malzemeId: x.hm, konumId: t.yer.depo.konum, partiId: p, miktar: '3', cikisNedeni: 'uretime_sarf', uretimEmriId: x.u.is.id, aciklama: null }));
    await ilkSay(x);
    assert.deepEqual([await kartlar(x), await akista(x)], [[], false]);
  });
  test('malzemesi istasyonda iş adı yazılmadan duran iş onu bugünkü gibi düşer', async () => {
    const x = await kur(), p = await alis(x.hm);
    await t.yolla(x.hm, p, t.yer.depo.konum, x.u.yer.konum, 6, null);
    await ilkSay(x);
    assert.deepEqual([await kartlar(x), await akista(x)], [[], false]);
    assert.equal((await durus(x))['ham lotsuz'], undefined);
  });
  test('malzemesi yoldaki işte ikinci numara doğmaz', async () => {
    const x = await kur(), p = await alis(x.hm);
    const c = await t.olur(gonder(x, p, 6));
    await ilkSay(x);
    await al(c, 6);
    assert.deepEqual([(await tekKart(x)).adet, await durus(x)], [6, { ham: 3, işlenmiş: 3 }]);
  });
  test('bölünmüş işte lot sayımla doğmaz', async () => {
    const x = await kur();
    await t.yeniFreze();
    await t.kolAyir(x.u.is.id, 2, 20, 1, x.u.yer);
    await t.adimaBasla(x.u.is, 10);
    await t.say(x.u, 3);
    assert.deepEqual(await kartlar(x), []);
  });

  const kapat = (c: { teslim: { id: number; surum: number } }, yol: 'iptal-et' | 'reddet'): Promise<unknown> =>
    t.olur(t.istek('yonetici', 'POST', `/stok/teslimler/${String(c.teslim.id)}/${yol}`, { surum: c.teslim.surum, ...(yol === 'reddet' ? { neden: 'ORN' } : {}) }));
  // İşin lotlarının işlenmemiş parçası: depoda ve istasyonda.
  const lotunHami = async (x: Is): Promise<number[]> => (await t.sql<{ m: number }>(
    `SELECT COALESCE((SELECT sum(b.miktar) FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id WHERE p.refakat_partisi_id IS NOT NULL AND b.malzeme_id = $1 AND b.statu_id IS NULL AND b.konum_id = k.id), 0)::float8 AS m
       FROM unnest($2::int[]) WITH ORDINALITY AS k(id, sira) ORDER BY k.sira`, [x.hm, [t.yer.depo.konum, x.u.yer.konum]])).map((y) => y.m);
  const adetler = async (x: Is): Promise<(number | null)[]> => (await kartlar(x)).map((k) => k.adet);
  for (const yol of ['iptal-et', 'reddet'] as const) {
    test(`teslim ${yol}: depoya dönen parça sonraki verişle taşınmaz, eksiyi de kapatmaz`, async () => {
      const x = await kur(), a = await alis(x.hm, 3), b = await alis(x.hm, 4);
      await ilkSay(x, 2);
      await kapat(await t.olur(gonder(x, a, 3)), yol);
      await ver(x, b, 1);
      assert.deepEqual([await lotunHami(x), await durus(x), await adetler(x)], [[3, 0], { ham: 3, 'ham lotsuz': -1, 'işlenmiş lotsuz': 1, işlenmiş: 1 }, [3, 1]]);
      const y = await kur(), c = await alis(y.hm, 1), d = await alis(y.hm, 4);
      await ilkSay(y, 2);
      await kapat(await t.olur(gonder(y, c, 1)), yol);
      await ver(y, d, 4);
      assert.deepEqual([await lotunHami(y), await adetler(y)], [[1, 2], [1, 4]]);
    });
  }
  for (const yol of ['iptal-et', 'reddet'] as const) {
    test(`parçası sayılmış lota eklenen malzemenin teslimi (${yol}) kapanınca dönen kısım yeniden gönderilir ve kendi kartını alır`, async () => {
      const x = await kur(), a = await alis(x.hm);
      await ilkSay(x);
      await ver(x, a, 1);
      await kapat(await t.olur(gonder(x, a, 5)), yol);
      const k = await tekKart(x);
      assert.deepEqual(await lotunHami(x), [5, 0]);
      const parti = (await t.sql<{ p: number }>('SELECT id::int AS p FROM stok_parti WHERE refakat_partisi_id = $1', [k.id]))[0]!.p;
      await ver(x, parti, 5);
      const [ana, donen] = await kartlar(x);
      assert.deepEqual([donen!.no, donen!.adet], [`${ana!.no!}-A`, 5]);
      assert.deepEqual([(await kartlar(x)).length, await durus(x), await ayrilan(x)], [2, { ham: 3, işlenmiş: 3 }, 3]);
      await t.kartlaSay(x.u, donen!.id, 3);
      for (const op of [20, 30]) { await t.kartlaSay(x.u, ana!.id, 1, op); await t.kartlaSay(x.u, donen!.id, 5, op); }
      assert.deepEqual([await durus(x), await ayrilan(x)], [{ ürün: 6 }, 0]);
    });
  }
  test('adedi yazılmış lota sonradan açılan eksi için malzeme eklenmez', async () => {
    const x = await kur(), a = await alis(x.hm);
    await ilkSay(x, 2);
    await ver(x, a, 3);
    await t.say(x.u, 3);
    await ver(x, a, 3);
    assert.deepEqual([await adetler(x), await durus(x)], [[3, 3], { ham: 1, işlenmiş: 5 }]);
    const y = await kur(), b = await alis(y.hm);
    await ilkSay(y, 1);
    const c = await t.olur(gonder(y, b, 3));
    await t.say(y.u, 4);
    await al(c, 3);
    await ver(y, b, 3);
    assert.deepEqual([await adetler(y), await durus(y)], [[3, 3], { ham: 1, işlenmiş: 5 }]);
  });
  test('lot yoldayken gönderilen malzeme yeni numara alınca ilk kartın adedi de yazılır', async () => {
    const x = await kur(), a = await alis(x.hm);
    await ilkSay(x, 5);
    const [bir, iki] = [await t.olur(gonder(x, a, 3)), await t.olur(gonder(x, a, 3))];
    assert.deepEqual(await adetler(x), [3, 3]);
    await al(bir, 3);
    await al(iki, 3);
    assert.deepEqual([await adetler(x), await durus(x)], [[3, 3], { ham: 1, işlenmiş: 5 }]);
  });
  test('eksi sayım azaltılarak kapanınca, azaltılmış sayımın malzemesi gelince ve iş bitince kart adedi yazılır', async () => {
    const x = await kur(), a = await alis(x.hm);
    await ilkSay(x);
    await ver(x, a, 2);
    assert.deepEqual(await adetler(x), [null]);
    await t.say(x.u, -1);
    assert.deepEqual([await adetler(x), await durus(x)], [[2], { işlenmiş: 2 }]);
    const y = await kur(), b = await alis(y.hm);
    await ilkSay(y, 5);
    const c = await t.olur(gonder(y, b, 3));
    await t.say(y.u, -2);
    assert.deepEqual(await adetler(y), [null]);
    await al(c, 3);
    assert.deepEqual([await adetler(y), await durus(y)], [[3], { işlenmiş: 3 }]);
    const z = await kur(), d = await alis(z.hm);
    await ilkSay(z);
    await ver(z, d, 2);
    await t.tx((db) => emirBittiYansit(db, { uretimEmriId: z.u.is.id, kisiId: 1 }));
    assert.deepEqual(await adetler(z), [2]);
  });
  test('adedi yazılmış lot yoldayken sayılan parça o lotundur; malzemesi bitmiş lota yeni sayım yazılmaz', async () => {
    const sayimlar = async (x: Is): Promise<(number | null)[]> =>
      (await t.sql<{ r: number | null }>('SELECT refakat_partisi_id::int AS r FROM uretim_sayimi WHERE emir_id = $1 ORDER BY id', [x.u.is.id])).map((y) => y.r);
    const x = await kur(), a = await alis(x.hm);
    await ilkSay(x, 1);
    const c = await t.olur(gonder(x, a, 3));
    await t.say(x.u, 2);
    const { id } = await tekKart(x);
    assert.deepEqual(await sayimlar(x), [id, id]);
    await al(c, 3);
    for (const op of [20, 30]) await t.kartlaSay(x.u, id, 3, op);
    const [urun] = await t.sql<{ p: number }>('SELECT parti_id::int AS p FROM stok_bakiye WHERE malzeme_id = $1 AND miktar > 0', [x.u.mamul]);
    await t.yolla(x.u.mamul, urun!.p, x.u.yer.konum, t.yer.depo.konum, 3, null);
    await t.say(x.u, 1);
    await t.say(x.u, 1);
    assert.deepEqual([(await sayimlar(x)).slice(-2), await durus(x)], [[null, null], { 'ham lotsuz': -2, 'işlenmiş lotsuz': 2, ürün: 3 }]);
  });
  test('eksi hurda sayımı azaltılarak kapanınca da kart adedi yazılır', async () => {
    const x = await kur(), a = await alis(x.hm);
    await ilkSay(x, 2);
    await hurdaSay(x, 1);
    await ver(x, a, 2);
    assert.deepEqual(await adetler(x), [null]);
    await hurdaSay(x, -1);
    assert.deepEqual(await adetler(x), [2]);
  });
  // Miktarın gerçeği lot akışına bağlı değildir: aynı dizi akış açıkken de kapalıyken de depoda ve istasyonda aynı stoğu bırakır.
  test('rastgele say, geri say, ver, teslimi iptal et ya da reddet: yer yer stok akış kapalıyken çıkanla aynıdır', async () => {
    const dizi = async (tohum: number, acik: boolean): Promise<string[]> => {
      let z = tohum * 7919, sayilan = 0, verilen = 0;
      const sec = (n: number): number => { z = (z * 48271) % 2147483647; return z % n; };
      const x = await kur({ acik }), alislar = [await alis(x.hm, 30), await alis(x.hm, 30)], iz: string[] = [];
      const say = async (n: number): Promise<void> => {
        const acikKartlar = (await kartlar(x)).filter((k) => k.durum === 'acik');
        for (const yaz of [() => t.say(x.u, n), ...acikKartlar.map((k) => () => t.kartlaSay(x.u, k.id, n))]) {
          try { await yaz(); sayilan += n; return; } catch { /* birden çok lot varsa sayım kart ister: sıradaki kart denenir */ }
        }
        iz.push('sayılamadı');
      };
      await t.basla(x.u);
      for (let i = 0; i < 8; i += 1) {
        const o = i === 0 ? 0 : sec(6), n = 1 + sec(3);
        if ((o === 0 || o === 5) && sayilan + n <= 6) await say(n);
        else if (o === 1 && sayilan >= n) await say(-n);
        else if ((o === 2 || o === 3) && verilen + n <= 6) {
          const c = await t.olur(gonder(x, alislar[sec(2)]!, n));
          if (o === 2) { await al(c, n); verilen += n; } else await kapat(c, sec(2) === 0 ? 'reddet' : 'iptal-et');
        } else continue;
        await t.defter();
        const stok = await t.sql<{ s: string }>(
          `SELECT concat(statu_id IS NULL, ' ', konum_id = $2, ' ', kalite_durumu, ' ', sum(miktar)::float8) AS s FROM stok_bakiye WHERE malzeme_id = $1
            GROUP BY statu_id IS NULL, konum_id = $2, kalite_durumu HAVING sum(miktar) <> 0 ORDER BY 1`, [x.hm, x.u.yer.konum]);
        iz.push(`${String(o)}:${String(n)} ${stok.map((y) => y.s).join(' | ')} ayrılan ${String(await ayrilan(x))}`);
      }
      return iz;
    };
    for (let tohum = 1; tohum <= 12; tohum += 1) assert.deepEqual(await dizi(tohum, true), await dizi(tohum, false), `tohum ${String(tohum)}`);
  });
});
