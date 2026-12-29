import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import type { Dizi } from './elle-payi-ortak.test.ts';
import { hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';
import { ARAYA, AYNI, SONA, SURE, rotaUygulaOrtami } from './rota-uygula-ortak.test.ts';

// 5540: üretimi başlamış emre yürürlükteki rota uygulanınca sayılmış parça eski revizyonun hâlinde kalır; adım o revizyonu taşır, sonraki
// adım parçayı orada bulur. Ölçü her dizide aynı: iş biter, eksi satır, ayrılan ve uyarı kalmaz. K numaraları kabul maddeleridir.
for (const lot of [false, true]) describe(`5540: rota uygulanan emirde parça (lot akışı ${lot ? 'açık' : 'kapalı'}, gerçek PostgreSQL)`, { timeout: 600_000 }, () => {
  const t = rotaUygulaOrtami(hataliElleOrtami(lot ? 'rotauygulalot' : 'rotauygula'));
  const { adimRevizyonlari, basla, bitir, dagit, denkMi, emirDurumu, guncelle, haller, hataliylaBitir, istek, kalaniSay, kanalSec, karar, kolAyir, kur, makineVer, o, say, sayimYaz, surum, urunStogu, uygula, yeniRota } = t;
  before(async () => { if (lot) await t.lotAkisiAc(t.yonetici()); });
  const bitti = async (k: Dizi, urun = 9): Promise<void> => {
    await denkMi(k);
    assert.equal(await emirDurumu(k.id), 'bitti');
    assert.equal(await urunStogu(k.id), urun);
  };
  // Parçayı bir hâlden ötekine geçiren satırların lotsuz olanı. Rota uygulanmamış aynı dizidekinden çok olmamalıdır.
  const lotsuz = async (k: Dizi): Promise<number> => (await o().sahip.tek<{ n: number }>(
    'SELECT count(*)::int AS n FROM stok_hareketi WHERE malzeme_id = $1 AND kaynak_statu_id IS NOT NULL AND parti_id IS NULL', [k.ham]))!.n;

  for (const kanal of ['ret', 'terminal'] as const) test(`K1: ilk adım bitmiş, yalnız süre değişmiş (${kanal === 'ret' ? 'ofis' : 'terminal'})`, async () => {
    kanalSec(kanal);
    const k = await kur();
    await say(k.id, 9);
    await guncelle(k);
    assert.deepEqual(await adimRevizyonlari(k.id), { 10: 'A', 20: null, 30: null });
    await say(k.id, 9);
    assert.deepEqual(await haller(k.ham), { 'Adım 20/B': 45 }, 'parça ikinci adımın yeni hâlinde, eskisinden düştü');
    await say(k.id, 9);
    await bitti(k);
    kanalSec('ret');
  });

  test('K2: ilk adım sürerken araya adım girer; parça iki hâle bölünmez', async () => {
    const k = await kur();
    await basla(k.id);
    await sayimYaz(k.id, 2);
    await guncelle(k, ARAYA);
    await sayimYaz(k.id, 6);
    await bitir(k.id);
    assert.deepEqual(await haller(k.ham), { 'Adım 10/A': 45 });
    await kalaniSay(k.id, 9);
    await bitti(k);
  });

  test('K3: iki kez uygulanır, arada gelen adım bitmiştir; her adım kendi revizyonunda kalır', async () => {
    const k = await kur();
    await say(k.id, 9);
    await guncelle(k, ARAYA);
    await say(k.id, 9);
    await guncelle(k, ARAYA.map((a) => (a.ad === 'Adım 30' ? { ...a, sure: 3 } : a)));
    assert.deepEqual(await adimRevizyonlari(k.id), { 10: 'A', 20: null, 30: null, 40: 'B' });
    await kalaniSay(k.id, 9);
    await bitti(k);
  });

  test('K4: uygulanan emirden kol ayrılır; kol da ana emir de parçayı eski hâlinde bulur', async () => {
    const k = await kur();
    await say(k.id, 9);
    await guncelle(k);
    const kol = await kolAyir(k.id, 2, 3);
    await say(kol, 3);
    assert.deepEqual(await haller(k.ham), { 'Adım 10/A': 30, 'Adım 20/B': 15 });
    await say(k.id, 6);
    await kalaniSay(k.id, 9);
    await bitti(k);
  });

  // Kol OP 20'yi sayıp OP 30'da katılmıştır; ana emrin OP 20'si daha bekler ya da o da bitmiştir.
  const kolKatildi = async (anaSaydi = false): Promise<Dizi> => {
    const k = await kur();
    await say(k.id, 9);
    await say(await kolAyir(k.id, 2, 3), 3);
    if (anaSaydi) await say(k.id, 6);
    return k;
  };
  for (const [ad, rota, onceki] of [['süre değişir', SURE, 0], ['OP 20 önüne adım girer', ARAYA, 1], ['sona adım eklenir', SONA, 0]] as const) {
    for (const kanal of ['ret', 'terminal'] as const) test(`kolu katılmış, adımı bekleyen emir: ${ad} (${kanal === 'ret' ? 'ofis' : 'terminal'}); kolun parçası eski hâlinde bulunur`, async () => {
      kanalSec(kanal);
      const k = await kolKatildi();
      await guncelle(k, rota);
      assert.equal((await adimRevizyonlari(k.id))[20], 'A');
      for (let i = 0; i <= onceki; i += 1) await say(k.id, 6);
      assert.deepEqual(await haller(k.ham), { 'Adım 20/A': 45 });
      await kalaniSay(k.id, 9);
      await bitti(k);
      kanalSec('ret');
    });
  }
  test('kolu katılmış emirde kolun parçasının beklediği sıra değişirse güncelleme reddedilir, hiçbir şey yazılmaz', async () => {
    const ARADA = [AYNI[0]!, AYNI[1]!, { ad: 'Yeni' }, AYNI[2]!];
    const SIRA = [AYNI[0]!, AYNI[2]!, AYNI[1]!];
    for (const [rota, anaSaydi] of [[[AYNI[0]!, AYNI[2]!], false], [[AYNI[0]!, AYNI[1]!], false], [SIRA, false], [ARADA, false], [ARADA, true]] as const) {
      const k = await kolKatildi(anaSaydi);
      await yeniRota(k, rota);
      const adimlar = () => o().sahip.sorgu('SELECT to_jsonb(i) AS i FROM uretim_emirleri_is_emri i WHERE uretim_emri_id = $1 ORDER BY sira', [k.id]);
      const once = await adimlar(), c = await uygula(k.id);
      assert.equal(c.durum, 409, JSON.stringify(c.govde));
      assert.match(c.govde.mesaj!, /^OP 20: katılmış kolun 3 parçası sonraki adımı \(OP 30\) bekliyor/);
      assert.deepEqual(await adimlar(), once);
      if (!anaSaydi) await say(k.id, 6);
      await kalaniSay(k.id, 9);
      await bitti(k);
    }
  });

  if (lot) test('K5: rota uygulanmış emrin geçiş ve sarf satırları lotu uygulanmamış emirdeki kadar taşır', async () => {
    const say9 = async (rota: boolean, kollu: boolean): Promise<number> => {
      const k = await kur();
      await t.verildi(k, '45');
      await say(k.id, 9);
      if (rota) await guncelle(k);
      if (kollu) { await kalaniSay(await kolAyir(k.id, 2, 3), 3); await say(k.id, 6); }
      await kalaniSay(k.id, 9);
      await bitti(k);
      return lotsuz(k);
    };
    assert.equal(await say9(true, false), 0, 'işe verilen malzemenin lotu iş bitene kadar sürer');
    for (const kollu of [false, true]) assert.equal(await say9(true, kollu), await say9(false, kollu), kollu ? 'kollu' : 'kolsuz');
  });

  test('K4: uygulanan emir partilere dağıtılır; kopya adım eski revizyonu taşır', async () => {
    const k = await kur();
    await say(k.id, 9);
    await guncelle(k);
    const partiler = await dagit(k.id, [5, 4]);
    for (const [i, e] of partiler.entries()) await kalaniSay(e, i === 0 ? 5 : 4);
    await denkMi(k);
    assert.equal(await urunStogu(k.id), 9);
  });

  test('K4: ilk adımı sürerken uygulanan emirden ayrılan kol, sayılan adımın revizyonunu taşır; iki iş aynı hâle yazar', async () => {
    const k = await kur();
    await basla(k.id);
    await sayimYaz(k.id, 2);
    await guncelle(k);
    const kol = await kolAyir(k.id, 1, 4);
    assert.equal((await adimRevizyonlari(kol))[10], 'A');
    // Süresi de o revizyondandır; sonraki güncelleme onu emirde değiştirilmiş sanmaz (5541).
    assert.equal((await o().sahip.tek<{ h: string | null }>(
      'SELECT r.harf AS h FROM uretim_emirleri_is_emri i LEFT JOIN rota_revizyonu r ON r.id = i.deger_revizyonu_id WHERE i.uretim_emri_id = $1 AND i.op_no = 10', [kol]))!.h, 'A');
    await say(kol, 4);
    assert.deepEqual(await haller(k.ham), { 'Adım 10/A': 35, ham: 10 });
    await say(kol, 4);
    await sayimYaz(k.id, 2);
    await bitir(k.id);
    await say(k.id, 5);
    await kalaniSay(k.id, 9);
    await bitti(k);
  });

  test('K6: uygulamadan sonra hatalı parçanın kararı parçanın durduğu hâlde yazılır', async () => {
    for (const kr of ['kabul', 'rework', 'hurda'] as const) {
      const k = await kur();
      await say(k.id, 9);
      await guncelle(k);
      const [h] = await hataliylaBitir(k.id, 8, 1);
      assert.deepEqual(await haller(k.ham), { 'Adım 10/A': 5, 'Adım 20/B': 40 }, kr);
      await karar(h!, kr);
      if (kr === 'rework') await kalaniSay(h!.kol, 1);
      assert.deepEqual(await haller(k.ham), { 'Adım 20/B': kr === 'hurda' ? 40 : 45 }, kr);
      await kalaniSay(k.id, kr === 'hurda' ? 8 : 9);
      await bitti(k, kr === 'hurda' ? 8 : 9);
    }
  });

  test('K6: uygulamadan önce bitmiş adımın sayımı azaltılır; azalan parça eski hâlinden çıkar', async () => {
    const k = await kur();
    await say(k.id, 9);
    await guncelle(k);
    const s = (await o().sahip.tek<{ id: number }>("SELECT max(id) AS id FROM uretim_sayimi WHERE emir_id = $1 AND tur = 'saglam' AND adet > 1", [k.id]))!.id;
    const c = await istek('yonetici', 'POST', `/adimli-emirler/${k.id}/elle-duzeltme`, { sayimId: s, adet: 6, hurdaNedeniId: null, neden: 'ORN düzeltme' });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual(await haller(k.ham), { 'Adım 10/A': 35, ham: 10 });
    await kalaniSay(k.id, 7);
    await denkMi(k, 10);
  });

  test('K11: hiç başlamamış emir ve hiç uygulanmamış emir revizyon taşımaz', async () => {
    const k = await kur();
    await guncelle(k, ARAYA);
    assert.deepEqual(await adimRevizyonlari(k.id), { 10: null, 20: null, 30: null, 40: null });
    await kalaniSay(k.id, 9);
    await bitti(k);
    const m = await kur();
    await kalaniSay(m.id, 9);
    assert.deepEqual(await adimRevizyonlari(m.id), { 10: null, 20: null, 30: null });
    await bitti(m);
  });

  test('D1: sayımı sıfırlanan adım yeni revizyona döner; yeni rotada olmayan başlamış adım eskisinde kalır', async () => {
    const k = await kur();
    await basla(k.id);
    await sayimYaz(k.id, 2);
    await guncelle(k);
    assert.equal((await adimRevizyonlari(k.id))[10], 'A');
    await sayimYaz(k.id, -3);
    await guncelle(k, ARAYA);
    assert.equal((await adimRevizyonlari(k.id))[10], null);
    await sayimYaz(k.id, 9);
    await bitir(k.id);
    assert.deepEqual(await haller(k.ham), { 'Adım 10/C': 45 });
    await kalaniSay(k.id, 9);
    await bitti(k);

    const m = await kur();
    await say(m.id, 9);
    await basla(m.id);
    await sayimYaz(m.id, -1);
    await guncelle(m, [AYNI[0]!, AYNI[2]!]);
    assert.deepEqual(await adimRevizyonlari(m.id), { 10: 'A', 20: 'A', 30: null });
    await sayimYaz(m.id, 9);
    await bitir(m.id);
    assert.deepEqual(await haller(m.ham), { 'Adım 20/A': 45 });
    await kalaniSay(m.id, 9);
    await bitti(m);
  });

  // Böl penceresinden kolun başına konan adım rotada yoktur, üst emirde de; parça ayrıldığı adımdan önceki rota adımının hâlindedir.
  const ekAdimliKol = async (k: Dizi, adet: number, opNo = 15): Promise<number> => {
    const tip = (await o().sahip.tek<{ id: number }>("SELECT id FROM istasyonlar_operasyon_tipi WHERE kod = 'EP-T'"))!.id;
    const c = await istek<{ altEmirId: number }>('planlama', 'POST', `/adimli-emirler/${k.id}/bol`, {
      adimSira: 2, adet, birlesmeOpNo: 30, surum: await surum(k.id),
      ekAdimlar: [{ oncekiOpNo: null, opNo, tur: 'ek', ad: 'ORN ek', operasyonTipiId: tip, kaynak: null, ayarSuresiDk: null, birimSureDk: null, terminGun: null, aciklama: null }],
    });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    await makineVer(c.govde.altEmirId);
    return c.govde.altEmirId;
  };
  for (const uygulanir of [false, true]) test(`K14, K19 (5545): kolun başındaki ek adımda parça ham maddeye dönmez (${uygulanir ? 'rota uygulanmış' : 'uygulanmamış'})`, async () => {
    const k = await kur();
    await say(k.id, 9);
    if (uygulanir) await guncelle(k);
    const kol = await ekAdimliKol(k, 3);
    await say(kol, 3);
    assert.equal((await haller(k.ham))['Adım 10/A'], 45);
    await kalaniSay(kol, 3);
    await say(k.id, 6);
    await kalaniSay(k.id, 9);
    await bitti(k);
  });

  test('K13, K14: adımın çıktı kartı da adımın revizyonundan okunur; aynı kartı bekleyen iki emirden biri uygulanır, ikisi de temiz biter', async () => {
    const k = await kur({ stok: '90' });
    await o().sahip.sorgu(`INSERT INTO recete_rota_adim_bagi (rota_revizyonu_id, malzeme_id, op_no, cikti_malzeme_id, guncelleyen_kisi_id)
      SELECT kaynak_rota_revizyonu_id, malzeme_no, 10, $2, $3 FROM uretim_emri WHERE id = $1`, [k.id, k.ikinci, t.yonetici()]);
    const m = await t.ikinciEmir(k);
    for (const e of [k, m]) await say(e.id, 9);
    const kartta = async (): Promise<unknown> => haller(k.ikinci);
    assert.deepEqual(await kartta(), { ham: 18 });
    await guncelle(k);
    await o().sahip.sorgu('DELETE FROM recete_rota_adim_bagi WHERE rota_revizyonu_id = (SELECT kaynak_rota_revizyonu_id FROM uretim_emri WHERE id = $1)', [k.id]);
    await say(k.id, 9);
    assert.deepEqual([await kartta(), await haller(k.ham)], [{ 'Adım 20/B': 9, ham: 9 }, {}], 'uygulanan emir kartını eski revizyondan bulur');
    for (const e of [k, m]) await kalaniSay(e.id, 9);
    assert.deepEqual(await kartta(), {});
    await bitti(m, 18);
  });

  test('K8: aynı üründen iki emirden biri uygulanır; ötekinin parçası ve ayrılanı değişmez', async () => {
    const k = await kur({ stok: '90' });
    const m = await t.ikinciEmir(k);
    await say(k.id, 9);
    await say(m.id, 9);
    const ayrilan = () => o().sahip.sorgu('SELECT statu_id AS s, sum(miktar)::float8 AS m FROM stok_rezerve WHERE uretim_emri_id = $1 GROUP BY 1', [m.id]);
    const once = await ayrilan();
    await guncelle(k, SURE);
    await kalaniSay(k.id, 9);
    assert.deepEqual(await ayrilan(), once);
    assert.deepEqual(await haller(k.ham), { 'Adım 10/A': 45 });
    await kalaniSay(m.id, 9);
    await bitti(k, 18);
  });
});
