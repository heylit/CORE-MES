import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { FasonIsi } from './elle-payi-fason-ortak.test.ts';
import { malzemesizOrtami } from './fason-malzemesiz-ortak.test.ts';
import { emirTamamlamaKilidi } from './sorgular.ts';
import { malzemesizParcayiAc } from './servis/malzemesiz-fason.ts';

// 5480: işin ürünü stoğa başka yoldan girmişse dönüş onu ikinci kez açmaz, yerini söyler.
describe('malzemesi yazılmamış fason işinde ürün iki kez açılmaz', () => {
  const t = malzemesizOrtami('stok_fason_malzemesiz_tavan');
  const giden = async (adet = 9, g: Parameters<typeof t.kur>[0] = {}): Promise<FasonIsi> => {
    const x = await t.kur(g);
    await t.sayOp(x, 10);
    await t.gidis(x, adet);
    return x;
  };
  const yoldasi = async (x: FasonIsi): Promise<{ id: number; kod: string }> => (await t.o().sahip.tek<{ id: number; kod: string }>("SELECT id, kod FROM stok_konum WHERE firma_id = $1 AND tur = 'yolda'", [x.firma]))!;
  const tasi = async (x: FasonIsi, kaynak: number, hedef: number, miktar: number) => {
    const partiId = (await t.o().sahip.tek<{ p: number }>('SELECT parti_id::int AS p FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND miktar > 0', [await t.urunNo(x), kaynak]))!.p;
    const c = await t.istek<{ mesaj?: string }>('yonetici', 'POST', '/stok/tasima', { malzemeId: await t.urunNo(x), kaynakKonumId: kaynak, partiId, hedefKonumId: hedef, miktar: String(miktar) });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
  };

  for (const n of [9, 5]) test(`önlem uygulanmış: ürünün ${String(n)}'i firmanın Yolda konumuna girilmiş`, async () => {
    const x = await giden();
    await t.gir(x, (await yoldasi(x)).id, n);
    for (const m of [4, 5]) await t.don(x, m);
    assert.equal(await t.urunAdedi(x), 9);
  });
  test('gidişten sonra ürün istasyona girilmiş: dönüş yazılmaz, yeri söylenir; taşınınca yazılır', async () => {
    const x = await giden();
    const yolda = await yoldasi(x);
    await t.gir(x, x.k.konum, 9);
    const once = await t.urunler(x);
    const c = await t.donusDene(x, 9);
    assert.equal(c.durum, 400, JSON.stringify(c.govde));
    assert.ok(c.govde.mesaj?.includes(`${once[0]![0]} (9 adet)`) === true && c.govde.mesaj.includes(yolda.kod), c.govde.mesaj);
    assert.deepEqual([await t.urunler(x), await t.donen(x)], [once, 0]);
    await tasi(x, x.k.konum, yolda.id, 9);
    await t.don(x, 9);
    assert.equal(await t.urunAdedi(x), 9);
  });
  test('gidişten önce 5 ürün istasyona girilmiş: onlar gider, dönüşte 4 açılır', async () => {
    const x = await t.kur();
    await t.sayOp(x, 10);
    await t.gir(x, x.k.konum, 5);
    assert.equal(await t.gidis(x, 9), 4);
    await t.don(x, 9);
    assert.equal(await t.urunAdedi(x), 9);
  });
  for (const [ad, cikis] of [['sevk edilmiş gibi stoktan çıkmış', true], ['stokta', false]] as const) test(`ilk dönen 3 ${ad}: kalan 6 yazılır`, async () => {
    const x = await giden();
    await t.don(x, 3);
    if (cikis) await t.o().sahip.sorgu('DELETE FROM stok_bakiye WHERE malzeme_id = $1', [await t.urunNo(x)]);
    await t.don(x, 6);
    assert.equal(await t.urunAdedi(x), cikis ? 6 : 9);
  });
  test('dönen 5 sonraki fasona gitmişken yeri söylenmez: kalan 4 kendi firmasında açılır', async () => {
    const x = await t.ikiFason(false);
    await t.sayOp(x, 10);
    await t.gidis(x, 9);
    await t.don(x, 5);
    const y = await t.adimda(x, 30, x.sonFirma);
    await t.gidis(y, 5);
    await t.don(x, 4);
    await t.don(y, 5);
    assert.equal(await t.urunAdedi(x), 9);
  });
  for (const istasyonda of [false, true]) test(`kısmi fason kolu dönmüş, parçası ${istasyonda ? 'istasyona alınmış' : 'kabulde'}; sonraki operasyon bütün işle başka firmaya gider`, async () => {
    const x = await t.kur({ fasonOp: 30 });
    await t.sayOp(x, 10);
    const firma = await t.fasonFirmasi();
    const k = await t.istek('yonetici', 'POST', `/adimli-emirler/${String(x.k.id)}/is-emirleri/${String(await t.adimi(x.k.id, 20))}/kismi-fason`, { adet: 4, firmaId: firma, surum: await t.surum(x.k.id) });
    assert.equal(k.durum, 200, JSON.stringify(k.govde));
    const kol = (await t.o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emri WHERE ust_emir_id = $1', [x.k.id]))!.id;
    const kx = { ...x, firma, isEmriId: await t.adimi(kol, 20), k: { ...x.k, id: kol } };
    await t.gidis(kx, 4);
    await t.don(kx, 4);
    assert.equal(await t.tamamla(kx), 200);
    const kabul = await t.konumNo('KABUL');
    if (istasyonda) await tasi(x, kabul, x.k.konum, 4);
    await t.sayOp(x, 20, 5);
    assert.equal(await t.gidis(x, 9), istasyonda ? 5 : 9);
    if (!istasyonda) {
      const c = await t.donusDene(x, 9);
      const { id, kod } = await yoldasi(x);
      assert.ok(c.durum === 400 && c.govde.mesaj?.includes(`KABUL (4 adet). 4 adedini Stok Merkezi'nden ${kod} konumuna`) === true, JSON.stringify(c.govde));
      await tasi(x, kabul, id, 4);
    }
    await t.don(x, 9);
    assert.equal(await t.urunAdedi(x), 9);
  });
  test('aynı anda iki dönüş ve dönüşle aynı anda üretim girişi: ürün 9\'u aşmaz', async () => {
    const x = await giden();
    await t.siparisi(x);
    const iki = await Promise.all([t.donusDene(x, 9), t.donusDene(x, 9)]);
    assert.deepEqual(iki.map((c) => c.durum === 200).sort(), [false, true]);
    assert.equal(await t.urunAdedi(x), 9);
    const y = await giden();
    await t.siparisi(y);
    await Promise.all([t.donusDene(y, 9), t.girisDene(y, y.k.konum, 9)]);
    assert.equal(await t.urunAdedi(y), 9);
  });
  // Üretim girişi ve tamamlama stok kilidini emirden önce alır. Dönüş o kilidi beklerken emri tutsaydı ikisi birbirini beklerdi.
  for (const tablodan of [false, true]) test(`dönüş (${tablodan ? 'üretim girişi tablosundan' : 'mal kabulden'}) stok kilidini beklerken emri tutmaz`, async () => {
    const x = await giden();
    await t.siparisi(x);
    let donus: Promise<{ durum: number }> | undefined;
    await t.o().sahip.tx(async (db) => {
      await emirTamamlamaKilidi(db, x.k.id);
      donus = tablodan
        ? t.istek('yonetici', 'POST', '/stok/uretim-girisi-tablosu/kaydet', { operasyonlar: [{ isEmriId: x.isEmriId, saglam: { eski: 0, yeni: 9 } }], operatorId: null, tarih: null, neden: null, hurdaNedeniId: null, onaylanan: [] })
        : t.donusDene(x, 9);
      const ben = (await db.tek<{ p: number }>('SELECT pg_backend_pid() AS p'))!.p;
      for (let i = 0; (await t.o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))', [ben]))!.n === 0; i += 1) {
        assert.ok(i < 400, 'dönüş stok kilidini beklemedi');
        await new Promise((c) => setTimeout(c, 25));
      }
      await db.sorgu('SELECT id FROM uretim_emri WHERE id = $1 FOR UPDATE NOWAIT', [x.k.id]);
    });
    assert.equal((await donus!).durum, 200);
    assert.equal(await t.urunAdedi(x), 9);
  });
  test('dallı işte dönüş yazılmaz; iletinin yolu uygulanınca iş 9 ürünle biter', async () => {
    const x = await giden(9, { adimlar: [{ op: 10, dal: 'A', oncul: [] }, { op: 20, dal: 'A', oncul: [10] }, { op: 30, dal: 'B', oncul: [] }, { op: 40, oncul: [20, 30] }] });
    const yolda = await yoldasi(x);
    const c = await t.donusDene(x, 9);
    assert.equal(c.durum, 400, JSON.stringify(c.govde));
    assert.ok(c.govde.mesaj?.includes(`9 adet ürünü bu iş için ${yolda.kod} konumuna`) === true && c.govde.mesaj.includes('Üretime sarf'), c.govde.mesaj);
    await t.gir(x, yolda.id, 9);
    await t.don(x, 9);
    const b = (await t.o().sahip.tek<{ konumId: number; partiId: number }>('SELECT konum_id AS "konumId", parti_id::int AS "partiId" FROM stok_bakiye WHERE malzeme_id = $1 AND miktar > 0', [await t.urunNo(x)]))!;
    const sarf = await t.istek('yonetici', 'POST', '/stok/cikis', { ...b, malzemeId: await t.urunNo(x), miktar: '9', cikisNedeni: 'uretime_sarf', uretimEmriId: x.k.id });
    assert.equal(sarf.durum, 200, JSON.stringify(sarf.govde));
    await t.tamamla(x);
    for (const op of [30, 40]) await t.sayOp(x, op);
    assert.deepEqual([await t.urunAdedi(x), await t.durumu(x)], [9, 'bitti']);
  });
  test('Üretim girişi tablosundan kısmi dönüş; ürün istasyondaysa tablo da yerini söyler', async () => {
    const tablo = async (x: FasonIsi, eski: number, yeni: number) => await t.istek<{ mesaj?: string }>('yonetici', 'POST', '/stok/uretim-girisi-tablosu/kaydet', {
      operasyonlar: [{ isEmriId: x.isEmriId, saglam: { eski, yeni } }], operatorId: null, tarih: null, neden: null, hurdaNedeniId: null, onaylanan: [],
    });
    const x = await giden();
    for (const [eski, yeni] of [[0, 4], [4, 9]] as const) assert.equal((await tablo(x, eski, yeni)).durum, 200);
    assert.equal(await t.urunAdedi(x), 9);
    const y = await giden();
    await t.gir(y, y.k.konum, 9);
    const c = await tablo(y, 0, 9);
    assert.ok(c.durum === 400 && c.govde.mesaj?.includes((await yoldasi(y)).kod) === true, JSON.stringify(c.govde));
    assert.equal(await t.urunAdedi(y), 9);
  });
  test('ürünü açan dönüş kapanmadan yazılan üretim girişi onu bekler ve reddedilir', async () => {
    const x = await giden();
    const { id } = await yoldasi(x);
    let giris: Promise<{ durum: number }> | null = null, bitti = false;
    await t.tx(async (db) => {
      await malzemesizParcayiAc(db, t.yonetici(), { uretimEmriId: x.k.id, isEmriId: x.isEmriId, malzemeId: await t.urunNo(x), konumlar: [id], yolda: () => Promise.resolve(id), ilkSatir: true, emirNo: 'ORN', opNo: 20, istenen: 9000n, alan: 'adet' });
      const benim = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid;
      giris = t.girisDene(x, x.k.konum, 9).finally(() => { bitti = true; });
      const bekleyen = async (): Promise<boolean> => (await t.o().sahip.tek<{ v: boolean }>('SELECT EXISTS (SELECT 1 FROM pg_locks WHERE NOT granted AND $1 = ANY(pg_blocking_pids(pid))) AS v', [benim]))!.v;
      while (!bitti && !await bekleyen()) await new Promise((r) => { setTimeout(r, 20); });
    });
    await giris;
    assert.equal(await t.urunAdedi(x), 9);
  });
  test('emrin adedinden fazlası sayılıp gönderilmişse hepsi döner', async () => {
    const x = await t.kur();
    await t.sayOp(x, 10, 10);
    await t.gidis(x, 10);
    await t.don(x, 10);
    assert.equal(await t.urunAdedi(x), 10);
  });
  test("5 döndü, 5 adet ayrıldı: ana işin kalan 4 dönüşü yazılır", async () => {
    const x = await giden();
    await t.don(x, 5);
    const b = await t.istek('yonetici', 'POST', `/adimli-emirler/${String(x.k.id)}/bol`, { adimSira: 2, adet: 5, birlesmeOpNo: 30, surum: await t.surum(x.k.id) });
    assert.equal(b.durum, 200, JSON.stringify(b.govde));
    await t.don(x, 4);
    assert.equal(await t.urunAdedi(x), 9);
  });
  test('taşınamayan kırmızı parçanın yeri söylenmez', async () => {
    const x = await giden();
    await t.gir(x, x.k.konum, 9);
    await t.o().sahip.sorgu("UPDATE stok_bakiye SET kalite_durumu = 'red' WHERE malzeme_id = $1", [await t.urunNo(x)]);
    const c = await t.donusDene(x, 9);
    assert.equal(c.durum, 400, JSON.stringify(c.govde));
    assert.equal(c.govde.mesaj?.includes((await t.urunler(x))[0]![0]), false, c.govde.mesaj);
  });
});
