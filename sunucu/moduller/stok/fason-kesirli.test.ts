import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { FasonIsi } from './elle-payi-fason-ortak.test.ts';
import { kesirliFasonOrtami } from './fason-kesirli-ortak.test.ts';

// GKK kararı, elle verilen malzeme ve takılmış iş fason-kesirli-karar.test.ts'tedir: tek dosyada on bir dakika sürüyordu.
describe('stok: kesirli birimde parça parça fason (gerçek PostgreSQL)', () => {
  const { t, KESIR, MUAYENELI, hazir, kg, toplam, kapat, sonAdim, duzelt } = kesirliFasonOrtami('stok_fason_kesirli');
  const { o, istek, isKur, say, gidis, donus, donusYazildi, donen, firmada, stokOzeti } = t;

  for (const kanal of ['ret', 'terminal'] as const) describe(`sayım kanalı: ${kanal}`, () => {
    t.kanaliAyarla(kanal);
    for (const donusler of [[9], [4, 5], [3, 1, 5], Array<number>(9).fill(1)]) test(`K1: dönüş ${donusler.join('+')}`, async () => {
      const x = await hazir();
      assert.equal(await gidis(x, 9), 0);
      // Firmada kalan her dönüşten sonra dönmeyen adedindir; ayrı ayrı yuvarlanan dönüş firmadakini eksiltir.
      let kalan = 9;
      for (const n of donusler) { await donusYazildi(x, n); kalan -= n; assert.deepEqual(await firmada(x), kalan === 0 ? [] : [[10, kg(3 - Math.ceil((9 - kalan) * 333.3) / 1000)]]); }
      await kapat(x, 9);
    });
    for (const gidisler of [[3, 3, 3], [4, 5], Array<number>(9).fill(1)]) test(`K2: gidiş ${gidisler.join('+')}; taşınmayan parça yok, firmada 3 kg`, async () => {
      const x = await hazir();
      for (const n of gidisler) assert.equal(await gidis(x, n), 0);
      assert.deepEqual(await firmada(x), [[10, 3]]);
      await donusYazildi(x, 4);
      await donusYazildi(x, 5);
      await kapat(x, 9);
    });
    test('K3: gidiş ve dönüş iç içe', async () => {
      const x = await hazir();
      assert.equal(await gidis(x, 5), 0);
      await donusYazildi(x, 2);
      assert.equal(await gidis(x, 4), 0);
      await donusYazildi(x, 7);
      await kapat(x, 9);
    });
  });

  for (const [hasarlar, donusler] of [[[1], [8]], [[0, 1, 0], [4, 4]], [[0, 1], [4, 4]], [[1, 1], [3, 4]]] as const) test(`K4: hasar ${hasarlar.join('+')}, sağlam ${donusler.join('+')}`, async () => {
    const x = await hazir(MUAYENELI);
    await gidis(x, 9);
    const hasar = hasarlar.reduce<number>((n, h) => n + h, 0);
    await t.muayeneOnayla(x, 9 - hasar, hasar);
    for (const [i, n] of donusler.entries()) await donusYazildi(x, n, { fasonIsi: { isEmriId: x.isEmriId, hasarAdet: hasarlar[i] ?? 0 } });
    await kapat(x, 9 - hasar, 0.001);
  });

  test('K7: firmadan firmaya aktarım 4+5; ikinci firmaya dokuz parça geçer', async () => {
    const sonFason = await t.firmaAc();
    const x = await hazir({ ...MUAYENELI, sonFason });
    await gidis(x, 9);
    for (const n of [4, 5]) {
      const c = await istek('yonetici', 'POST', '/stok/fason-aktarimi', { isEmriId: x.isEmriId, saglamAdet: n, hurdaAdet: 0 });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
    }
    assert.deepEqual([await firmada(x), await firmada({ ...x, firma: sonFason })], [[], [[10, 3]]]);
  });
  test('K7: aktarımda bir hurda; sekiz parça ikinci firmaya eksiksiz geçer', async () => {
    const sonFason = await t.firmaAc();
    const x = await hazir({ ...MUAYENELI, sonFason });
    await gidis(x, 9);
    for (const [saglamAdet, hurdaAdet] of [[4, 1], [4, 0]]) {
      const c = await istek('yonetici', 'POST', '/stok/fason-aktarimi', { isEmriId: x.isEmriId, saglamAdet, hurdaAdet });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
    }
    assert.deepEqual([await firmada(x), await firmada({ ...x, firma: sonFason })], [[], [[10, 2.667]]]);
  });
  test('K7: doğrudan sevk 4+5; ikinci firmaya dokuz parça geçer', async () => {
    const sonFason = await t.firmaAc();
    const x = await hazir({ sonFason });
    await gidis(x, 9);
    for (const n of [4, 5]) await donusYazildi(x, n, { fasonIsi: { isEmriId: x.isEmriId, dogrudanSevk: true } });
    assert.deepEqual([await firmada(x), await firmada({ ...x, firma: sonFason })], [[], [[20, 3]]]);
  });

  test('K8: parçalı gidişlerin sevkiyat teslimi ve geri alınması', async () => {
    const x = await hazir();
    for (const n of [4, 5]) await gidis(x, n);
    const isler = (await o().sahip.sorgu<{ id: number }>("SELECT is_id AS id FROM sevkiyat_bekleyen WHERE kaynak = 'fason' AND uretim_emri_id = $1 ORDER BY 1", [x.k.id])).map((s) => s.id);
    const durum = async (id: number, d: string) => {
      const c = await istek<{ mesaj?: string }>('yonetici', 'POST', `/sevkiyat/isler/${id}/durum`, { durum: d, tarih: (await o().sahip.tek<{ g: string }>("SELECT to_char(current_date, 'YYYY-MM-DD') AS g"))!.g, not: null });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
    };
    const yerler = async () => (await stokOzeti(x)).map((s) => [s[0].slice(0, 3), s[3]]);
    for (const id of [...new Set(isler)].reverse()) await durum(id, 'tamamlandi');
    assert.deepEqual(await yerler(), [['FSN', 3]]);
    for (const id of new Set(isler)) await durum(id, 'havuzda');
    assert.deepEqual(await yerler(), [['YLD', 3]]);
    for (const id of new Set(isler)) await durum(id, 'tamamlandi');
    await donusYazildi(x, 4);
    await donusYazildi(x, 5);
    await kapat(x, 9);
  });

  test('K9: gidiş dokuzdan yediye, sonra sıfıra düzeltilir; firmada küsurat kalmaz', async () => {
    const x = await hazir();
    await gidis(x, 9);
    await duzelt(x, 0, 7);
    assert.deepEqual([await firmada(x), await t.istasyonda(x)], [[[10, 2.334]], [[10, 0.666]]]);
    await duzelt(x, 0, 0);
    assert.deepEqual([await firmada(x), await t.istasyonda(x)], [[], [[10, 3]]]);
    assert.equal(await gidis(x, 9), 0);
    await donusYazildi(x, 9);
    await kapat(x, 9);
  });
  test('K9: gidiş 5+4, ilki üçe düzeltilir, yedisi döner; sonra dört gider', async () => {
    const x = await hazir();
    for (const n of [5, 4]) await gidis(x, n);
    await duzelt(x, 0, 3);
    assert.deepEqual(await firmada(x), [[10, 2.334]]);
    await donusYazildi(x, 7);
    assert.deepEqual(await firmada(x), []);
    assert.equal(await gidis(x, 2), 0);
    await donusYazildi(x, 2);
    await kapat(x, 9);
  });
  test('K9: gidiş 5+4, ilki üçe ikincisi sıfıra', async () => {
    const x = await hazir();
    for (const n of [5, 4]) await gidis(x, n);
    await duzelt(x, 0, 3);
    await duzelt(x, 1, 0);
    assert.equal(await toplam(x.k.ham), 3);
    assert.ok(kg((await firmada(x))[0]![1]! - 1) <= 0.001, JSON.stringify(await firmada(x)));
    await donusYazildi(x, 3);
    assert.equal(await gidis(x, 6), 0);
    await donusYazildi(x, 6);
    await kapat(x, 9);
  });

  test('Fason adımında kesirli ikinci malzeme: dönüş 4+5, sarf 3 kg', async () => {
    const x = await isKur({ ...KESIR, ikinciOp: 20 });
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri_bileseni SET miktar = 0.3333 WHERE malzeme_no = $1', [x.k.ikinci]);
    await say(x.k.id, 9);
    await gidis(x, 9);
    await o().sahip.sorgu("UPDATE stok_bakiye SET konum_id = (SELECT id FROM stok_konum WHERE kod LIKE '%KABUL' LIMIT 1) WHERE malzeme_id = $1", [x.k.ikinci]);
    const once = await toplam(x.k.ikinci);
    await donusYazildi(x, 4);
    await donusYazildi(x, 5);
    assert.equal(kg(once - await toplam(x.k.ikinci)), 3);
  });

  test('Sipariş 3 kg: dönüş 4+5 siparişi tam kapatır, fazla teslim sayılmaz', async () => {
    const x = await hazir();
    await gidis(x, 9);
    const siparisSatirId = await t.hizmetSiparisi(x.firma);
    await o().sahip.sorgu("UPDATE satin_alma_siparis_satiri SET miktar = 3, birim = 'kg' WHERE id = $1", [siparisSatirId]);
    for (const n of [4, 5]) await donusYazildi(x, n, { siparisSatirId });
    const gelen = await o().sahip.sorgu<{ m: number }>('SELECT sayilan_miktar::float8 AS m FROM stok_mal_kabul_satiri WHERE siparis_satir_id = $1 ORDER BY id', [siparisSatirId]);
    assert.deepEqual(gelen.map((s) => s.m), [1.334, 1.666]);
    await kapat(x, 9);
  });

  test('Üretim girişi tablosu: siparişi 3 kg olan işte dönüş 4+5 sipariş aşımına takılmaz', async () => {
    const x = await hazir();
    await gidis(x, 9);
    const satirId = await t.hizmetSiparisi(x.firma);
    await o().sahip.sorgu("UPDATE satin_alma_siparis_satiri SET miktar = 3, birim = 'kg', is_emri_id = $2 WHERE id = $1", [satirId, x.isEmriId]);
    for (const [eski, yeni] of [[0, 4], [4, 9]]) {
      const c = await istek<{ uyarilar: string[] }>('yonetici', 'POST', '/stok/uretim-girisi-tablosu/kaydet', {
        onaylanan: [], operasyonlar: [{ isEmriId: x.isEmriId, saglam: { eski, yeni } }], operatorId: null, tarih: null, neden: null, hurdaNedeniId: null });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
    }
    const gelen = await o().sahip.sorgu<{ m: number }>('SELECT sayilan_miktar::float8 AS m FROM stok_mal_kabul_satiri WHERE siparis_satir_id = $1 ORDER BY id', [satirId]);
    assert.deepEqual(gelen.map((s) => s.m), [1.334, 1.666]);
    // Tablo hepsi dönünce adımı kendisi kapatır.
    assert.equal((await o().sahip.tek<{ d: string }>('SELECT durum AS d FROM uretim_emirleri_is_emri WHERE id = $1', [x.isEmriId]))!.d, 'tamam');
    assert.deepEqual(await firmada(x), []);
    await sonAdim(x, 9);
  });

  test('K5: firmada üç parça red olmuş; dönüş 4+5, altısı sağlam üçü red girer, altısı sayılır', async () => {
    await t.karantinaAc();
    for (const donusler of [[4, 5], [7, 2], [1, 8]]) {
      const x = await hazir();
      await gidis(x, 9);
      await o().sahip.sorgu("UPDATE stok_bakiye SET miktar = 2 WHERE malzeme_id = $1 AND miktar = 3", [x.k.ham]);
      await o().sahip.sorgu(`INSERT INTO stok_bakiye (malzeme_id, konum_id, statu_id, kalite_durumu, miktar, ilk_giris)
        SELECT malzeme_id, konum_id, statu_id, 'red', 1, now() FROM stok_bakiye WHERE malzeme_id = $1 AND miktar = 2`, [x.k.ham]);
      for (const n of donusler) await donusYazildi(x, n);
      assert.deepEqual((await stokOzeti(x)).filter((s) => s[2] === 'red').map((s) => s[3]).reduce((n, m) => kg(n + m), 0) <= 1, true);
      await kapat(x, 6, 0.001);
    }
  });

  test('Aynı firmada ana iş ve kolu: her işin son dönüşü yalnız kendi parçasını alır', async () => {
    const x = await hazir({ kontrol: 'rota' });
    const kol = await t.kolAyir(x.k.id, 2, 4);
    const y: FasonIsi = { ...x, isEmriId: await t.adimi(kol, 20) };
    assert.equal(await gidis(x, 5), 0);
    assert.equal(await gidis(y, 4), 0);
    const once = (await firmada(x))[0]![1]!;
    await donusYazildi(x, 2);
    await donusYazildi(x, 3);
    assert.ok(kg((await firmada(x))[0]![1]!) >= 1.333, JSON.stringify([once, await firmada(x)]));
    await donusYazildi(y, 1);
    await donusYazildi(y, 3);
    assert.deepEqual(await firmada(x), []);
  });

  test('Aynı anda iki dönüş (4 ve 5): ikisi de yazılır, toplam 3 kg', async () => {
    const x = await hazir();
    await gidis(x, 9);
    const siparisler = [await t.hizmetSiparisi(x.firma), await t.hizmetSiparisi(x.firma)];
    const c = await Promise.all([4, 5].map((n, i) => donus(x, n, { siparisSatirId: siparisler[i]! })));
    assert.deepEqual(c.map((y) => y.durum), [200, 200], JSON.stringify(c));
    assert.equal(await donen(x), 9);
    await kapat(x, 9);
  });
});
