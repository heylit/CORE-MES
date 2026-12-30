import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { ilkAdimOrtami } from './fason-ilk-adim-ortak.test.ts';

// 5464: ham madde ana işin üretim lotuyla verildikten sonra bölünen işin fasona giden adedi. Veriler uydurmadır.
describe('ilk operasyonu fason iş: malzemesi ana işin üretim lotunda duran kol', () => {
  const t = ilkAdimOrtami('stok_fason_ilk_ana_lot');
  const { istek, o } = t;
  type Is = Awaited<ReturnType<typeof t.isKur>>;
  type Cevap = { mesaj?: string; uyari?: string };
  // [emir, firmada mı, kalite, miktar]; emir null: lotsuz.
  const lotlar = (x: Is) => o().sahip.sorgu<{ e: number | null; f: boolean; q: string; m: number }>(
    `SELECT p.uretim_emri_id AS e, k.firma_yeri AS f, b.kalite_durumu AS q, sum(b.miktar)::float8 AS m FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id LEFT JOIN stok_parti p ON p.id = b.parti_id
      WHERE b.malzeme_id = $1 AND b.statu_id IS NULL AND b.miktar <> 0 GROUP BY 1, 2, 3 ORDER BY 1, 2, 3`, [x.k.ham]).then((l) => l.map((r) => [r.e, r.f, r.q, r.m]));
  const kolIsi = async (x: Is, id: number): Promise<Is> => ({ ...x, isEmriId: await t.adimi(id, 10), k: { ...x.k, id } });
  const kismiFason = async (x: Is, adet: number): Promise<Is> => {
    const surum = (await o().sahip.tek<{ s: number }>('SELECT surum AS s FROM uretim_emri WHERE id = $1', [x.k.id]))!.s;
    const c = await istek<Cevap>('yonetici', 'POST', `/adimli-emirler/${String(x.k.id)}/is-emirleri/${String(await t.adimi(x.k.id, 10))}/kismi-fason`, { adet, firmaId: x.firma, surum });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return kolIsi(x, (await o().sahip.tek<{ id: number }>('SELECT max(id) AS id FROM uretim_emri WHERE ust_emir_id = $1', [x.k.id]))!.id);
  };
  const gonder = async (x: Is, adet: number): Promise<{ durum: number; govde: Cevap }> => await t.gidisYaz(x, adet) as { durum: number; govde: Cevap };
  const gitti = async (x: Is, adet: number): Promise<string | undefined> => {
    const c = await gonder(x, adet);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde.uyari;
  };
  const kur = async (miktar = '45', g: Parameters<typeof t.isKur>[0] = { fasonOp: 30 }): Promise<Is> => {
    const x = await t.isKur({ ...g, stok: '0' });
    if (miktar !== '0') await t.uretimLotuKoy(x, miktar, 9);
    return x;
  };

  test('kısmi fason: kolun 4 adedinin malzemesi ana işin lotundan gider, dönüşte sorulmadan düşer; lotta içeride kalan 5 adedin malzemesi durur', async () => {
    const x = await kur();
    const kol = await kismiFason(x, 4);
    assert.equal(await gitti(kol, 4), undefined);
    assert.deepEqual(await lotlar(x), [[x.k.id, false, 'serbest', 25], [x.k.id, true, 'serbest', 20]]);
    assert.deepEqual(await t.don(kol, 4), []);
    assert.equal(await t.tamamla(kol), 200);
    assert.deepEqual([await lotlar(x), await t.dusulmemis(kol)], [[[x.k.id, false, 'serbest', 25]], 0]);
  });
  test('malzemesiz yazılmış eski gidişin dönüşünde ana işin lotu sorulur ve oradan düşer', async () => {
    const x = await kur();
    const kol = await kismiFason(x, 4);
    await t.gidis(kol, 4);
    assert.deepEqual(t.kisaca(await t.sorulur(kol, 4)).map(([gereken, eksik, l]) => [gereken, eksik, l.map(([, q, m]) => [q, m])]), [['20', '0', [['serbest', '20']]]]);
    assert.deepEqual(await t.don(kol, 4, 'dussun'), []);
    assert.deepEqual(await lotlar(x), [[x.k.id, false, 'serbest', 25]]);
  });
  test('lot verildikten sonra partilere dağıtılan iş: her parti kendi adedinin malzemesini ana işin lotundan gönderir', async () => {
    const x = await kur('45', { fasonOp: 10 });
    const kalan: unknown[] = [];
    for (const [i, id] of (await t.dagit(x.k.id, [5, 4])).entries()) {
      const p = await kolIsi(x, id), adet = [5, 4][i]!;
      assert.equal(await gitti(p, adet), undefined);
      assert.deepEqual(await t.don(p, adet), []);
      kalan.push(await lotlar(x));
    }
    assert.deepEqual(kalan, [[[x.k.id, false, 'serbest', 20]], []]);
  });
  test('kolun kendi lotu önce gider, eksiği ana işinkinden; gidiş sıfırlanınca malzeme alındığı lotlara döner', async () => {
    const x = await kur();
    const kol = await kismiFason(x, 4);
    await t.uretimLotuKoy(kol, '15', 4);
    assert.equal(await gitti(kol, 4), undefined);
    assert.deepEqual(await lotlar(x), [[x.k.id, false, 'serbest', 40], [x.k.id, true, 'serbest', 5], [kol.k.id, true, 'serbest', 15]]);
    const c = await t.gidisDuzelt(kol, 0);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual(await lotlar(x), [[x.k.id, false, 'serbest', 45], [kol.k.id, false, 'serbest', 15]]);
  });
  // Lot ana işin içeride kalan 5 adedine yeter: kol ondan almaz, ana iş 5 adedi sayabilir.
  for (const [ad, once] of [['bölünmeden önce', true], ['bölündükten sonra', false]] as const) for (const raf of [true, false]) {
    test(`ana işin lotunda yalnız içeride kalanın malzemesi var (lot ${ad} verildi, rafta ${raf ? '100 kg' : 'yok'}): kol ${raf ? 'raftakini alır' : 'eksiğini söyler'}, ana iş sayılır`, async () => {
      const x = await kur('0');
      if (raf) await t.koy(x.k.ham, await t.konumAc(`ANA-RAF-${once ? '1' : '2'}`, 'raf_gozu'), '100');
      const lotVer = () => t.uretimLotuKoy(x, '25', 5);
      let lot = once ? await lotVer() : null;
      const kol = await kismiFason(x, 4);
      lot ??= await lotVer();
      const uyari = await gitti(kol, 4);
      if (raf) assert.equal(uyari, undefined); else assert.match(uyari ?? '', /20 kg/);
      const rafta = raf ? [[null, false, 'serbest', 80], [null, true, 'serbest', 20]] : [];
      assert.deepEqual(await lotlar(x), [...[[x.k.id, false, 'serbest', 25]], ...rafta]);
      await t.lotaSay(x, lot.id, 5);
      assert.deepEqual(await lotlar(x), rafta);
    });
  }
  test('ana iş bir kısmını saymışsa kalan ihtiyacı o kadar azdır: kol lotta artanı alır', async () => {
    const x = await kur('0');
    const kol = await kismiFason(x, 4);
    const lot = await t.uretimLotuKoy(x, '45', 9);
    await t.lotaSay(x, lot.id, 5);
    assert.equal(await gitti(kol, 4), undefined);
    assert.deepEqual(await lotlar(x), [[x.k.id, true, 'serbest', 20]]);
  });
  test('iki kol art arda gider: ikisi yalnız ana işin ihtiyacından fazlasını paylaşır', async () => {
    const x = await kur('40');
    const [a, b] = [await kismiFason(x, 2), await kismiFason(x, 2)];
    assert.equal(await gitti(a, 2), undefined);
    assert.match(await gitti(b, 2) ?? '', /1 adedin malzemesi.*5 kg/);
    assert.deepEqual(await lotlar(x), [[x.k.id, false, 'serbest', 25], [x.k.id, true, 'serbest', 15]]);
  });
  test('kardeş partinin lotu alınmaz: malzeme bulunamadığı söylenir', async () => {
    const x = await kur('0', { fasonOp: 10 });
    const [a, b] = await t.dagit(x.k.id, [5, 4]);
    await t.uretimLotuKoy(await kolIsi(x, a!), '25', 5);
    assert.match(await gitti(await kolIsi(x, b!), 4) ?? '', /20 kg/);
    assert.deepEqual(await lotlar(x), [[a, false, 'serbest', 25]]);
  });
  test('ana işin sevkiyat alanında bekleyen lotu onun gönderimidir, kol almaz', async () => {
    const x = await kur();
    await o().sahip.sorgu('UPDATE stok_bakiye SET konum_id = $2 WHERE malzeme_id = $1', [x.k.ham, await t.konumAc('ANA-SVK', 'sevkiyat')]);
    assert.match(await gitti(await kismiFason(x, 4), 4) ?? '', /20 kg/);
    assert.deepEqual(await lotlar(x), [[x.k.id, false, 'serbest', 45]]);
  });
  test('ana işin lotu kırmızıysa kolun gönderimi nedeniyle reddedilir', async () => {
    const x = await kur();
    const kol = await kismiFason(x, 4);
    await o().sahip.sorgu("UPDATE stok_bakiye SET kalite_durumu = 'red' WHERE malzeme_id = $1", [x.k.ham]);
    const c = await gonder(kol, 4);
    assert.equal(c.durum, 409, JSON.stringify(c.govde));
    assert.match(c.govde.mesaj ?? '', /4 adetlik malzeme kırmızı/);
    assert.deepEqual(await lotlar(x), [[x.k.id, false, 'red', 45]]);
  });
  test('kırmızı lot yalnız ana işin içeride kalanına yetiyorsa kolun nedeni değildir: malzemesi olmadığı söylenir', async () => {
    const x = await kur('25');
    const kol = await kismiFason(x, 4);
    await o().sahip.sorgu("UPDATE stok_bakiye SET kalite_durumu = 'red' WHERE malzeme_id = $1", [x.k.ham]);
    assert.match(await gitti(kol, 4) ?? '', /20 kg/);
    assert.deepEqual(await lotlar(x), [[x.k.id, false, 'red', 25]]);
  });
  // 5459: hem bizim hem müşterinin malı olabilen kart. Ana işin lotu müşterinin gönderdiğinden, rafta bizimki de var.
  for (const kimin of ['kendi', 'başka'] as const) test(`ana işin lotu müşterinin malı, kolun işi ${kimin === 'kendi' ? 'o müşterinin: kol lottan gönderir, sahibi değişmez' : 'başka müşterinin: gönderim reddedilir, iz kalmaz'}`, async () => {
    const { sahip } = o();
    const x = await kur();
    const firma = async (ad: string): Promise<number> => (await sahip.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ($1, 'musteri', $2) RETURNING id", [`ORN ${ad} ana lot ${kimin}`, t.yonetici()]))!.id;
    const [a, b] = [await firma('Müşteri A'), await firma('Müşteri B')];
    const p = (await sahip.tek<{ id: number }>('INSERT INTO projeler_proje (kod, ad, firma_id, olusturan_id) VALUES ($1, $1, $2, $3) RETURNING id', [`ORN.AL${String(x.k.id)}`, kimin === 'kendi' ? a : b, t.yonetici()]))!.id;
    await sahip.sorgu('UPDATE uretim_emri SET proje_id = $2, siparis_satiri_id = NULL WHERE id = $1', [x.k.id, p]);
    await sahip.sorgu(`UPDATE malzeme_katalog_karti SET kayit = jsonb_set(kayit, '{g}', COALESCE(kayit -> 'g', '{}'::jsonb) || '{"tedarik": ["Satın alma", "Müşteri malzemesi"]}'::jsonb) WHERE no = $1`, [x.k.ham]);
    await sahip.sorgu('INSERT INTO stok_parti_sahibi (parti_id, sahip_firma_id, kisi_id) SELECT id, $2, $3 FROM stok_parti WHERE malzeme_id = $1', [x.k.ham, a, t.yonetici()]);
    await t.koy(x.k.ham, await t.konumAc(`ANA-MUS-${kimin === 'kendi' ? '1' : '2'}`, 'raf_gozu'), '100');
    const kol = await kismiFason(x, 4), once = await lotlar(x);
    const c = await gonder(kol, 4);
    if (kimin === 'başka') {
      assert.equal(c.durum, 409, JSON.stringify(c.govde));
      assert.doesNotMatch(c.govde.mesaj ?? '', /ORN Müşteri/);
      assert.deepEqual(await lotlar(x), once);
      return;
    }
    assert.deepEqual([c.durum, c.govde.uyari], [200, undefined], JSON.stringify(c.govde));
    assert.deepEqual(await lotlar(x), [[x.k.id, false, 'serbest', 25], [x.k.id, true, 'serbest', 20], [null, false, 'serbest', 100]]);
    assert.deepEqual(await sahip.sorgu(`SELECT DISTINCT s.sahip_firma_id AS f FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id AND k.firma_yeri LEFT JOIN stok_parti_sahibi s ON s.parti_id = b.parti_id
      WHERE b.malzeme_id = $1 AND b.miktar > 0`, [x.k.ham]), [{ f: a }]);
    assert.deepEqual(await t.don(kol, 4), []);
  });
});
