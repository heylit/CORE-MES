import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { kilitteBekleyenler } from '../../test-ortak.ts';
import { fasonOrtami, type FasonIsi } from './elle-payi-fason-ortak.test.ts';

// 5020: elle verilen malzemeyle üretilip fasona giden parça; bölünmüş iş, düzeltme, iptal ve aynı anda iki kişi. K, A ve H numaraları kabul
// maddeleridir. Veriler uydurmadır.
describe('stok: elle verilen malzemeyle fasona giden bölünmüş iş, geri alma ve kilitler (gerçek PostgreSQL)', () => {
  const t = fasonOrtami('stok_elle_fason_bol');
  const { o, istek, verildi, say, dagit, kolAyir, isKur, adimi, gidis, eskiGidis, donus, donusYazildi, donen, tamamla, firmada, elleKalan, denkMi } = t;
  const kolIsi = async (x: FasonIsi, emir: number): Promise<FasonIsi> => ({ ...x, isEmriId: await adimi(emir, 20) });
  const kolEmri = async (x: FasonIsi): Promise<number> => (await o().sahip.tek<{ e: number }>('SELECT uretim_emri_id AS e FROM uretim_emirleri_is_emri WHERE id = $1', [x.isEmriId]))!.e;
  // Bu emrin hareketi ve ayrılanı olarak parçanın hâli (hâl: çıktığı adım).
  const hareketler = (x: FasonIsi) => o().sahip.sorgu<{ e: number; m: number }>(
    `SELECT h.uretim_emri_id AS e, sum(h.miktar)::float8 AS m FROM stok_hareketi h JOIN recete_rota_statu s ON s.id = h.hedef_statu_id AND s.kaynak_adim LIKE '%-o10'
      WHERE h.malzeme_id = $1 AND h.kaynak_statu_id IS NULL AND h.tur = 'transfer' GROUP BY 1 ORDER BY 1`, [x.k.ham]).then((r) => r.map((h) => [h.e, h.m]));
  const ayrilan = (x: FasonIsi) => o().sahip.sorgu<{ e: number; m: number }>(
    'SELECT uretim_emri_id AS e, sum(miktar)::float8 AS m FROM stok_rezerve WHERE malzeme_id = $1 GROUP BY 1 HAVING sum(miktar) <> 0 ORDER BY 1', [x.k.ham]).then((r) => r.map((h) => [h.e, h.m]));

  for (const kanal of ['ret', 'terminal'] as const) describe(`sayım kanalı: ${kanal}`, () => {
    t.kanaliAyarla(kanal);
    for (const elle of ['10', '45']) for (const once of [true, false]) for (const eski of [false, true]) test(
      `K13: elle ${elle} kg üst işe verilmiş, OP10'dan ${once ? 'önce' : 'sonra'} 5+4 bölünmüş, ${eski ? 'düzeltmeden önceki' : 'yeni'} gidiş; iki parti de tam döner`, async () => {
        const x = await isKur();
        await verildi(x.k, elle);
        if (!once) await say(x.k.id, 9);
        const [a, b] = await dagit(x.k.id, [5, 4]) as [number, number];
        if (once) { await say(a, 5); await say(b, 4); }
        const [xa, xb] = [await kolIsi(x, a), await kolIsi(x, b)];
        const eksik = await (eski ? eskiGidis : gidis)(xa, 5);
        if (!eski) {
          assert.equal(eksik, 0);
          assert.deepEqual(await firmada(x), [[10, 25]]);
          assert.ok((await ayrilan(x)).some(([e, m]) => e === a && m === 25), JSON.stringify(await ayrilan(x)));
          // Hâl değişimi o adımı sayan emrin hareketidir: bölünmeden önce sayıldıysa üst iş, sonra sayıldıysa parti.
          if (elle === '45') assert.deepEqual(await hareketler(x), [[once ? a : x.k.id, 25]]);
        }
        await (eski ? eskiGidis : gidis)(xb, 4);
        await donusYazildi(xa, 5);
        await donusYazildi(xb, 4);
        assert.deepEqual([await tamamla(xa), await tamamla(xb), await firmada(x), await elleKalan(x)], [200, 200, [], 0]);
        await t.istasyonaAl(x);
        await say(a, 5); await say(b, 4);
        await denkMi(x.k);
      });

    test('K13: kardeşin payı değişmez; biri fasona gider, öteki elle verilenden saymaya devam eder', async () => {
      const x = await isKur();
      await verildi(x.k, '45');
      const [a, b] = await dagit(x.k.id, [5, 4]) as [number, number];
      const once = await t.pay(b, x.k.ham);
      await say(a, 5);
      const xa = await kolIsi(x, a);
      assert.equal(await gidis(xa, 5), 0);
      assert.equal(await t.pay(b, x.k.ham), once);
      await say(b, 4);
      const xb = await kolIsi(x, b);
      assert.equal(await gidis(xb, 4), 0);
      await donusYazildi(xa, 5); await donusYazildi(xb, 4);
      assert.deepEqual([await tamamla(xa), await tamamla(xb)], [200, 200]);
      await t.istasyonaAl(x);
      await say(a, 5); await say(b, 4);
      await denkMi(x.k);
    });

    test('K14: kol fasona gider, ana işe katılır; ana işin sayımı stoktaki parçayla kapanır', async () => {
      const x = await isKur();
      await verildi(x.k, '10');
      await say(x.k.id, 9);
      const c = await kolAyir(x.k.id, 2, 4);
      const xc = await kolIsi(x, c);
      assert.equal(await gidis(xc, 4), 0);
      assert.equal(await gidis(x, 5), 0);
      assert.deepEqual(await firmada(x), [[10, 45]]);
      await donusYazildi(xc, 4); await donusYazildi(x, 5);
      assert.deepEqual([await tamamla(xc), await tamamla(x)], [200, 200]);
      await t.istasyonaAl(x);
      await say(x.k.id, 9);
      await denkMi(x.k);
    });

    test('Risk 2: üst iş kapanmışsa onun elle verileni geri alınmaz; bugünkü uyarı ve ret kalır', async () => {
      const x = await isKur();
      const h = await verildi(x.k, '45');
      await say(x.k.id, 9);
      const [a] = await dagit(x.k.id, [5, 4]) as [number, number];
      const xa = await kolIsi(x, a);
      await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'bitti', baslama = COALESCE(baslama, now()), bitis = now(), saglam_adet = 9 WHERE id = $1", [x.k.id]);
      assert.equal(await gidis(xa, 5), 5);
      assert.equal((await donus(xa, 5)).durum, 400);
      assert.equal((await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_hareketi WHERE geri_alinan_id = $1', [h]))!.n, 0);
      assert.equal(await elleKalan(x), 45);
    });
  });

  test('K17, H5: gidiş sıfıra düzeltilir, OP10 en aza indirilir; malzeme gerçek stoğa döner, eksi ve ayrılan kalmaz', async () => {
    const x = await isKur();
    const h = await verildi(x.k, '10');
    await t.basla(x.k.id); await t.sayimYaz(x.k.id, 8);
    assert.equal(await gidis(x, 9), 0);
    assert.equal((await t.gidisDuzelt(x, 0)).durum, 200);
    assert.deepEqual([await firmada(x), await t.istasyonda(x)], [[], [[10, 45]]]);
    await t.sayimYaz(x.k.id, -8);
    assert.deepEqual(await t.istasyonda(x), [[10, 5], [null, 40]]);
    assert.equal((await istek('yonetici', 'POST', `/stok/hareketler/${h}/geri-al`, {})).durum, 409);
    assert.deepEqual([await t.toplam(x.k.ham), await elleKalan(x)], [45, 0]);
  });

  test('K18: aynı anda iki dönüş; biri bekler, toplam dokuzu aşmaz', async () => {
    const x = await isKur();
    await verildi(x.k, '45');
    await say(x.k.id, 9);
    await eskiGidis(x, 9);
    const siparisler = [await t.hizmetSiparisi(x.firma), await t.hizmetSiparisi(x.firma)];
    const l = await Promise.all(siparisler.map((siparisSatirId) => donus(x, 9, { siparisSatirId })));
    assert.deepEqual(l.map((c) => c.durum).sort(), [200, 400], JSON.stringify(l));
    assert.deepEqual([await donen(x), await firmada(x), await t.toplam(x.k.ham)], [9, [], 45]);
  });
  test('K18: dönüş ile elle verilenin geri alınması; kilitlenme yok, miktar iki kez kullanılmaz', async () => {
    for (const once of ['donus', 'geri'] as const) {
      const x = await isKur();
      const h = await verildi(x.k, '45');
      await say(x.k.id, 9);
      await eskiGidis(x, 9);
      const bekle = (ms: number) => new Promise((r) => { setTimeout(r, ms); });
      const [d, g] = await Promise.all([
        bekle(once === 'donus' ? 0 : 15).then(() => donus(x, 9)),
        bekle(once === 'donus' ? 15 : 0).then(() => istek('yonetici', 'POST', `/stok/hareketler/${h}/geri-al`, {}))]);
      assert.deepEqual([d.durum, g.durum].sort(), d.durum === 200 ? [200, 409] : [200, 400], JSON.stringify([d, g]));
      assert.equal(await t.toplam(x.k.ham), 45);
      assert.equal(await elleKalan(x), 0);
    }
  });
  test('Risk 5: iki işin dönüşü tek mal kabulde, iki kişi ters sırada; emirler baştan aynı sırada kilitlenir', async () => {
    const [x, y] = [await isKur(), await isKur()];
    for (const z of [x, y]) { await verildi(z.k, '45'); await say(z.k.id, 9); await eskiGidis(z, 9); }
    const satir = async (z: FasonIsi, adet: number) => ({ malzemeId: z.k.ham, miktar: String(adet), siparisSatirId: await t.hizmetSiparisi(z.firma), fasonIsi: { isEmriId: z.isEmriId } });
    const yaz = (satirlar: object[]) => istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'satin_alma', satirlar });
    const [duz, ters] = [[await satir(x, 5), await satir(y, 5)], [await satir(y, 4), await satir(x, 4)]];
    // Küçük kimlikli emir dışarıdan tutulurken iki kabul de yalnız onu bekler: ötekinin emrini tutan yoktur.
    let iki: Promise<{ durum: number }[]> | undefined;
    await o().vt.tx(async (db) => {
      await db.sorgu('SELECT 1 FROM uretim_emri WHERE id = $1 FOR UPDATE', [x.k.id]);
      iki = Promise.all([yaz(ters), yaz(duz)]);
      await kilitteBekleyenler(o().sahip, (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid, 1);
      await o().sahip.sorgu('SELECT 1 FROM uretim_emri WHERE id = $1 FOR UPDATE NOWAIT', [y.k.id]);
    });
    assert.deepEqual((await iki!).map((c) => c.durum), [200, 200], JSON.stringify(await iki));
    for (const z of [x, y]) assert.deepEqual([await donen(z), await firmada(z), await tamamla(z)], [9, [], 200]);
  });
  test('Risk 5: iki kabul ters sırada, biri kolun dönüşünü taşıyor; kolun üstü sıraya kendi kimliğiyle girer', async () => {
    const [x, y] = [await isKur(), await isKur()];
    for (const z of [x, y]) await verildi(z.k, '45');
    const kol = await kolIsi(x, await kolAyir(x.k.id, 1, 4));
    const isler = [[x, 5], [kol, 4], [y, 9]] as const;
    for (const [z, n] of isler) { await say(z === kol ? await kolEmri(kol) : z.k.id, n); await eskiGidis(z, n); }
    const satir = async (z: FasonIsi, adet: number) => ({ malzemeId: z.k.ham, miktar: String(adet), siparisSatirId: await t.hizmetSiparisi(z.firma), fasonIsi: { isEmriId: z.isEmriId } });
    const yaz = (satirlar: object[]) => istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'satin_alma', satirlar });
    const [kolla, ustle] = [[await satir(kol, 4), await satir(y, 5)], [await satir(x, 5), await satir(y, 4)]];
    // En küçük kimlikli emir (kolun üstü) dışarıdan tutulurken iki kabul de yalnız onu bekler: ötekinin emrini tutan yoktur.
    let iki: Promise<{ durum: number }[]> | undefined;
    await o().vt.tx(async (db) => {
      await db.sorgu('SELECT 1 FROM uretim_emri WHERE id = $1 FOR UPDATE', [x.k.id]);
      iki = Promise.all([yaz(kolla), yaz(ustle)]);
      await kilitteBekleyenler(o().sahip, (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid, 1);
      await o().sahip.sorgu('SELECT 1 FROM uretim_emri WHERE id = $1 FOR UPDATE NOWAIT', [y.k.id]);
    });
    assert.deepEqual((await iki!).map((c) => c.durum), [200, 200], JSON.stringify(await iki));
    for (const [z, n] of isler) assert.deepEqual([await donen(z), await firmada(z)], [n, []]);
  });
});
