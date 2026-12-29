import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { MrpIhtiyaciCevabi } from '#paylasilan/sozlesme/plan.ts';
import type { MalzemeIhtiyaciCevabi } from '#paylasilan/sozlesme/recete-rota.ts';
import { fasonOrtami } from './elle-payi-fason-ortak.test.ts';

// 5020: fasona giden parçanın elle verilen hammaddeden üretilen kısmı firmaya gerçek stok olarak girer; dönen adet eksilmez, iş kapanır.
// 9 parça, 5 kg/parça. K, A ve H numaraları kabul maddeleridir. Veriler uydurmadır.
describe('stok: elle verilen malzemeyle üretilip fasona giden iş (gerçek PostgreSQL)', () => {
  const t = fasonOrtami('stok_elle_fason');
  const { o, istek, verildi, say, sayimYaz, bitir, isKur, gidis, eskiGidis, donus, donusYazildi, tamamla, firmada, stokOzeti, elleKalan, sarf, sonaErdir } = t;

  for (const kanal of ['ret', 'terminal'] as const) describe(`sayım kanalı: ${kanal}`, () => {
    t.kanaliAyarla(kanal);
    // A1: malzemenin tamamı elle verilmiş iş. K3: tam adet tutmayan elle miktar.
    for (const elle of ['45', '10', '7', '3', '0.5']) test(`K1, K3, A1: elle ${elle} kg; gidiş 9, dönüş 9 tek seferde, fason tamamlanır, artık kalmaz`, async () => {
      const x = await isKur();
      await verildi(x.k, elle);
      const once = await sarf(x);
      await say(x.k.id, 9);
      assert.equal(await gidis(x, 9), 0, 'taşınamayan parça yok');
      assert.deepEqual(await firmada(x), [[10, 45]]);
      // Çevrilen kadar elle verilen azalır; planlamanın gördüğü ihtiyaç değişmez.
      assert.equal(await elleKalan(x), 0);
      assert.equal((await sarf(x)).ihtiyac, once.ihtiyac);
      await donusYazildi(x, 9);
      assert.deepEqual(await firmada(x), []);
      assert.equal(await tamamla(x), 200);
      await sonaErdir(x, 9);
    });

    for (const elle of ['45', '10']) for (const ilk of [0, 7]) test(`K2: düzeltmeden önce yazılmış gidiş, elle ${elle} kg, ${ilk === 0 ? 'dönüş 9 tek seferde' : 'dönüş 7 yazılmış, kalan 2'}`, async () => {
      if (elle === '45' && ilk !== 0) return;
      const x = await isKur();
      await verildi(x.k, elle);
      await say(x.k.id, 9);
      assert.equal(await eskiGidis(x, 9), elle === '45' ? 9 : 2);
      assert.deepEqual(await firmada(x), elle === '45' ? [] : [[10, 35]]);
      if (ilk > 0) await donusYazildi(x, ilk);
      await donusYazildi(x, 9 - ilk);
      assert.deepEqual(await firmada(x), []);
      assert.equal(await tamamla(x), 200);
      await sonaErdir(x, 9);
    });

    test('K4: gidiş 4 ve 5, dönüş 3 ve 6; her adımda firmadaki = giden eksi dönen', async () => {
      const x = await isKur();
      await verildi(x.k, '10');
      await say(x.k.id, 9);
      assert.equal(await gidis(x, 4), 0);
      assert.deepEqual(await firmada(x), [[10, 20]]);
      await donusYazildi(x, 3);
      assert.deepEqual(await firmada(x), [[10, 5]]);
      assert.equal(await gidis(x, 5), 0);
      assert.deepEqual(await firmada(x), [[10, 30]]);
      await donusYazildi(x, 6);
      assert.deepEqual(await firmada(x), []);
      assert.equal(await tamamla(x), 200);
      await sonaErdir(x, 9);
    });

    test('K5: elle verilen eksiğe yetmez; yalnız tam adet kadar çevrilir, kalanı işte durur, stokta görünmeyen iki adet dönüşte sorulur (4827)', async () => {
      const x = await isKur();
      const h = await verildi(x.k, '10');
      await say(x.k.id, 9);
      await t.geriAlinmisGibi(h);
      await verildi(x.k, '3');
      assert.equal(await gidis(x, 9), 2);
      assert.deepEqual([await firmada(x), await elleKalan(x)], [[[10, 35]], 3]);
      const soru = await donus(x, 9);
      assert.equal(soru.durum, 409);
      assert.match(JSON.stringify(soru.govde), /"islenecek":7,"fazla":0,"tasinmamis":2/);
      const c = await donus(x, 9, { fasonIsi: { isEmriId: x.isEmriId, tasinmamisOnayi: 2 } });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      assert.deepEqual([await firmada(x), await elleKalan(x), await t.donen(x)], [[], 3, 7], 'onaylanan dönüş yediye iner');
      const kalan = await donus(x, 2);
      assert.equal(kalan.durum, 400);
      assert.match(kalan.govde.mesaj ?? '', /Üretime sarf/);
      // Eksik malzeme işe verilince aynı dönüş geçer.
      await verildi(x.k, '7');
      await donusYazildi(x, 2);
      assert.equal(await tamamla(x), 200);
      await sonaErdir(x, 9);
    });

    test('A2: önceki adım sayılmadan gönderim; sonradan sayılınca elle verilenden karşılanan kısım istasyondaki eksiyi kapatır', async () => {
      const x = await isKur();
      await verildi(x.k, '10');
      assert.equal(await gidis(x, 9, { engelOnayi: true }), 0);
      assert.deepEqual([await firmada(x), await t.istasyonda(x)], [[[10, 45]], [[10, -45], [null, 35]]]);
      await say(x.k.id, 9);
      await donusYazildi(x, 9);
      assert.deepEqual(await firmada(x), []);
      assert.equal(await tamamla(x), 200);
      await sonaErdir(x, 9);
    });
    test('A2: beşi önce, dördü gönderimden sonra sayılır', async () => {
      const x = await isKur();
      await verildi(x.k, '10');
      await t.basla(x.k.id);
      await sayimYaz(x.k.id, 4);
      await gidis(x, 9, { engelOnayi: true });
      await sayimYaz(x.k.id, 4);
      await bitir(x.k.id);
      await donusYazildi(x, 9);
      assert.deepEqual(await firmada(x), []);
      assert.equal(await tamamla(x), 200);
      await sonaErdir(x, 9);
    });
  });

  test('K6: elle verilen yoksa ya da başka malzemeyse hiçbir ek hareket yazılmaz', async () => {
    const [a, b] = [await isKur(), await isKur({ ikinciOp: 10 })];
    await verildi(b.k, '4', b.k.id, b.k.ikinci);
    const izler: string[] = [];
    for (const x of [a, b]) {
      await say(x.k.id, 9);
      assert.equal(await gidis(x, 9), 0);
      await donusYazildi(x, 9);
      assert.equal(await tamamla(x), 200);
      izler.push(JSON.stringify((await o().sahip.sorgu<{ tur: string; miktar: number }>(
        'SELECT tur, miktar::float8 AS miktar FROM stok_hareketi WHERE malzeme_id = $1 ORDER BY id', [x.k.ham])).map((h) => [h.tur, h.miktar])));
    }
    assert.deepEqual(izler, Array(2).fill('[["transfer",5],["transfer",5],["transfer",40],["transfer",45],["transfer",45],["transfer",45]]'));
    assert.equal(await elleKalan(b, b.k.ikinci), 4);
  });

  test('K8: karantinalı dönüşte dokuz parça karar bekler; sekiz kabul, bir red yazılır', async () => {
    await t.karantinaAc();
    const x = await isKur({ kontrol: 'karantina' });
    await verildi(x.k, '10');
    await say(x.k.id, 9);
    await gidis(x, 9);
    await donusYazildi(x, 9);
    assert.deepEqual((await stokOzeti(x)).map((s) => s.slice(1)), [[20, 'karar_bekliyor', 45]]);
    await t.fasonKarari(x, { serbest: 8, red: 1 });
    assert.deepEqual((await stokOzeti(x)).map((s) => s.slice(1)).sort(), [[20, 'red', 5], [20, 'serbest', 40]]);
  });
  for (const eski of [false, true]) test(`K9: kaynağında muayeneli dönüşte hasar bir; firmada artık kalmaz (${eski ? 'düzeltmeden önceki' : 'yeni'} gidiş)`, async () => {
    const x = await isKur({ kontrol: 'eski', fasonEk: { kontrolTuru: 'kaynakta', muayeneSuresiSaat: 1 } });
    await verildi(x.k, '10');
    await say(x.k.id, 9);
    await (eski ? eskiGidis : gidis)(x, 9);
    await t.muayeneOnayla(x, 8, 1);
    await donusYazildi(x, 8, { fasonIsi: { isEmriId: x.isEmriId, hasarAdet: 1 } });
    assert.deepEqual([await firmada(x), (await stokOzeti(x)).map((s) => s.slice(1))], [[], [[20, 'serbest', 40]]]);
    assert.equal(await tamamla(x), 200);
  });
  for (const eski of [false, true]) test(`K10: firmadan firmaya aktarımda dokuz parça geçer (${eski ? 'düzeltmeden önceki' : 'yeni'} gidiş)`, async () => {
    const sonFason = await t.firmaAc();
    const x = await isKur({ kontrol: 'eski', fasonEk: { kontrolTuru: 'kaynakta', muayeneSuresiSaat: 1 }, sonFason });
    await verildi(x.k, '10');
    await say(x.k.id, 9);
    await (eski ? eskiGidis : gidis)(x, 9);
    const c = await istek('yonetici', 'POST', '/stok/fason-aktarimi', { isEmriId: x.isEmriId, saglamAdet: 8, hurdaAdet: 1 });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual([await firmada(x), await firmada({ ...x, firma: sonFason })], [[], [[10, 40]]]);
  });

  test('K10: firmadan firmaya doğrudan sevkte dokuz parça ikinci firmaya geçer', async () => {
    const sonFason = await t.firmaAc();
    const x = await isKur({ sonFason });
    await verildi(x.k, '10');
    await say(x.k.id, 9);
    assert.equal(await gidis(x, 9), 0);
    await donusYazildi(x, 9, { fasonIsi: { isEmriId: x.isEmriId, dogrudanSevk: true } });
    assert.deepEqual([await firmada(x), await firmada({ ...x, firma: sonFason })], [[], [[20, 45]]]);
  });

  test('H7: MRP ihtiyacı çevirmeden önce ve sonra aynıdır', async () => {
    const x = await isKur();
    await verildi(x.k, '10');
    const mrp = async () => {
      const c = await istek<MrpIhtiyaciCevabi>('yonetici', 'GET', '/plan/mrp-ihtiyaci');
      assert.equal(c.durum, 200);
      return c.govde.satirlar.filter((s) => s.malzeme.id === x.k.ham).map((s) => s.brut);
    };
    assert.deepEqual(await mrp(), [35]);
    await say(x.k.id, 9);
    assert.deepEqual(await mrp(), []);
    await gidis(x, 9);
    assert.deepEqual([await elleKalan(x), await mrp()], [0, []]);
  });

  // 4889 ile kesişim: elle verilip fasona giden malzeme ya verilmiştir ya dışarıdadır. İki kez sayılsaydı ikinci işin 45 kg'lık alımı eksik çıkardı.
  for (const elle of ['10', '45']) test(`4889: elle ${elle} kg verilip fasona giden malzeme ihtiyaçtan bir kez düşer`, async () => {
    const x = await isKur(), y = await isKur({ stok: '0' });
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri_bileseni SET malzeme_no = $1 WHERE malzeme_no = $2', [x.k.ham, y.k.ham]);
    const alim = async (): Promise<unknown[]> => {
      const mrp = await istek<MrpIhtiyaciCevabi>('yonetici', 'GET', '/plan/mrp-ihtiyaci');
      const emir = await istek<MalzemeIhtiyaciCevabi>('yonetici', 'GET', '/recete-rota/malzeme-ihtiyaci');
      assert.deepEqual([mrp.durum, emir.durum], [200, 200]);
      const satir = mrp.govde.satirlar.find((s) => s.malzeme.id === x.k.ham);
      return [
        // Stok kaydı hiç kalmayan kartta net boştur, eksik brütün kendisidir.
        satir?.net ?? satir?.brut,
        emir.govde.emirler.flatMap((e) => e.hammadde).filter((h) => h.malzemeNo === x.k.ham).reduce((n, h) => n + Number(h.alinacak), 0),
      ];
    };
    assert.deepEqual(await alim(), [45, 45]);
    await verildi(x.k, elle);
    assert.deepEqual(await alim(), [45, 45]);
    await say(x.k.id, 9);
    for (const adet of [4, 5]) {
      assert.equal(await gidis(x, adet), 0);
      assert.deepEqual(await alim(), [45, 45], `${adet} parça gittikten sonra`);
    }
    await donusYazildi(x, 9);
    assert.deepEqual(await alim(), [45, 45], 'dönüşten sonra');
  });

  test('K11: gidiş dokuzdan yediye düzeltilir, iki parça istasyona gerçek stok olarak döner; dokuza çıkınca yeniden gider', async () => {
    const x = await isKur();
    await verildi(x.k, '10');
    await say(x.k.id, 9);
    await gidis(x, 9);
    assert.equal((await t.gidisDuzelt(x, 7)).durum, 200);
    assert.deepEqual([await firmada(x), await t.istasyonda(x)], [[[10, 35]], [[10, 10]]]);
    assert.equal(await gidis(x, 2), 0);
    assert.deepEqual([await firmada(x), await t.istasyonda(x)], [[[10, 45]], []]);
    await donusYazildi(x, 9);
    assert.equal(await tamamla(x), 200);
    await sonaErdir(x, 9);
  });

  test('A3: eski gidişin dönüşünde çevrilen parça o gidişin numarasıyla yazılır; gidiş sekize inince istasyona fazladan parça dönmez', async () => {
    const x = await isKur();
    await verildi(x.k, '10');
    await say(x.k.id, 9);
    await eskiGidis(x, 9);
    await donusYazildi(x, 8);
    assert.deepEqual(await firmada(x), []);
    const c = await t.gidisDuzelt(x, 8);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual([await firmada(x), await t.istasyonda(x)], [[], []]);
  });
  test('A3: iki eski gidiş; her birine en çok kendi adedi yazılır', async () => {
    const x = await isKur();
    await verildi(x.k, '45');
    await say(x.k.id, 9);
    await eskiGidis(x, 4);
    await eskiGidis(x, 5);
    await donusYazildi(x, 9);
    assert.deepEqual((await t.gidisHareketleri(x)).map((h) => h.miktar), [20, 25]);
    assert.equal(new Set((await t.gidisHareketleri(x)).map((h) => h.gidis)).size, 2);
    assert.equal(await tamamla(x), 200);
    await sonaErdir(x, 9);
  });

  // Son adım fason: 'eski' modelde arkasında kontrol adımı vardır, parça adımın hâliyle döner; ötekilerde işin ürünü girer.
  for (const kontrol of ['rota', 'karantina', 'eski'] as const) for (const eski of [false, true]) test(`K7: son adım fason (${kontrol}), ${eski ? 'düzeltmeden önceki' : 'yeni'} gidiş; dokuz döner`, async () => {
    await t.karantinaAc();
    const x = await isKur({ kontrol, fasonOp: 30 });
    await verildi(x.k, '10');
    await say(x.k.id, 9); await say(x.k.id, 9);
    assert.equal(await (eski ? eskiGidis : gidis)(x, 9), eski ? 2 : 0);
    const malzemeId = kontrol === 'eski' ? x.k.ham : (await o().sahip.tek<{ m: number }>('SELECT malzeme_no AS m FROM uretim_emri WHERE id = $1', [x.k.id]))!.m;
    await donusYazildi(x, 9, { malzemeId });
    assert.deepEqual([await firmada(x), await elleKalan(x)], [[], 0]);
    assert.deepEqual((await stokOzeti(x)).map((s) => s.slice(2)), kontrol === 'eski' ? [['karar_bekliyor', 45]] : []);
  });
  test('K7: ilk adımı fason işte elle verilen gönderimle firmaya geçer (5464); başka kartla dönüş reddedilir, ileti elle vermeyi önermez', async () => {
    const x = await isKur({ fasonOp: 10 });
    await verildi(x.k, '10');
    await gidis(x, 9);
    const malzemeId = (await o().sahip.tek<{ m: number }>('SELECT malzeme_no AS m FROM uretim_emri WHERE id = $1', [x.k.id]))!.m;
    const c = await donus(x, 9, { malzemeId });
    assert.equal(c.durum, 400);
    assert.doesNotMatch(c.govde.mesaj ?? '', /Üretime sarf/);
    assert.deepEqual([await elleKalan(x), await t.istasyonda(x), await firmada(x)], [0, [], [[null, 45]]]);
  });

  test('K12: sevkiyat teslimi ve geri alınması dokuz parçayı taşır', async () => {
    const x = await isKur();
    await verildi(x.k, '10');
    await say(x.k.id, 9);
    await gidis(x, 9);
    const isId = (await o().sahip.tek<{ id: number }>("SELECT is_id AS id FROM sevkiyat_bekleyen WHERE kaynak = 'fason' AND uretim_emri_id = $1", [x.k.id]))?.id;
    assert.ok(isId != null, 'gidiş sevkiyata düşer');
    const durum = async (d: string) => {
      const c = await istek<{ mesaj?: string }>('yonetici', 'POST', `/sevkiyat/isler/${isId}/durum`, { durum: d, tarih: (await o().sahip.tek<{ g: string }>("SELECT to_char(current_date, 'YYYY-MM-DD') AS g"))!.g, not: null });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return (await stokOzeti(x)).map((s) => [s[0].slice(0, 3), s[3]]);
    };
    assert.deepEqual(await durum('tamamlandi'), [['FSN', 45]]);
    assert.deepEqual(await durum('havuzda'), [['YLD', 45]]);
    assert.deepEqual(await durum('tamamlandi'), [['FSN', 45]]);
    await donusYazildi(x, 9);
    assert.equal(await tamamla(x), 200);
    await sonaErdir(x, 9);
  });

  test('H6: elle verilenin geldiği göz pasifse de çevrilir, gözün miktarı aynı kalır', async () => {
    const x = await isKur({ stok: '35' });
    const goz = (await o().sahip.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'EP-RAF-1', 'oda' FROM stok_depo ORDER BY id LIMIT 1 RETURNING id"))!.id;
    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, 'serbest', 10, now())", [x.k.ham, goz]);
    const c = await istek('yonetici', 'POST', '/stok/cikis', { malzemeId: x.k.ham, konumId: goz, miktar: '10', cikisNedeni: 'uretime_sarf', uretimEmriId: x.k.id });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    await say(x.k.id, 9);
    await o().sahip.sorgu('DELETE FROM stok_bakiye WHERE konum_id = $1 AND miktar = 0', [goz]);
    await o().sahip.sorgu('UPDATE stok_konum SET aktif = false WHERE id = $1', [goz]);
    assert.equal(await gidis(x, 9), 0);
    assert.deepEqual((await stokOzeti(x)).map((s) => s.slice(1)).sort(), [[10, 'serbest', 45]]);
  });

  test('Kesirli birim (0,3333 kg/parça): dokuz parça gider, dokuz döner, artık kalmaz', async () => {
    for (const elle of [null, '1']) {
      const x = await isKur({ birAdet: '0.3333', stok: '3' });
      if (elle !== null) await verildi(x.k, elle);
      await say(x.k.id, 9);
      assert.equal(await gidis(x, 9), 0);
      await donusYazildi(x, 9);
      assert.deepEqual(await firmada(x), []);
      assert.equal(await tamamla(x), 200);
      await sonaErdir(x, 9);
    }
  });

  test('K15: iki lot elle verilmiş; firmadaki stok verilen lotları taşır, kısmi geri almada artan aynı lot ve yerden yeniden yazılır', async () => {
    const x = await isKur({ stok: '0' });
    const [a, b, c] = [await t.lotKoy(x, '6'), await t.lotKoy(x, '5'), await t.lotKoy(x, '34')];
    await t.lottanVer(x, a, '6');
    await t.lottanVer(x, b, '5');
    await say(x.k.id, 9);
    assert.equal(await gidis(x, 8), 0);
    // 34 stoktan; sekiz parçaya 6 kg eksik: önce son verilen b (5), sonra a'nın 1'i. a'dan 5 kg işte elle verilen kalır.
    assert.deepEqual(await t.firmadakiLotlar(x), [[a, 1], [b, 5], [c, 34]]);
    assert.deepEqual(await t.elleSatirlari(x), [[a, 5, x.k.konum]]);
    assert.equal(await gidis(x, 1), 0);
    assert.deepEqual(await t.firmadakiLotlar(x), [[a, 6], [b, 5], [c, 34]]);
    await donusYazildi(x, 9);
    assert.equal(await tamamla(x), 200);
    await sonaErdir(x, 9);
  });

  test('K15 (Risk 6): üretim lotuna sayılmış iş; elle verilen de lotun partisine geçer, firmada tek lot durur', async () => {
    const x = await isKur({ stok: '0' });
    const ham = await t.lotKoy(x, '10');
    const lot = await t.uretimLotuKoy(x, '35', 9);
    await t.lottanVer(x, ham, '10');
    await t.lotaSay(x, lot.id, 9);
    assert.equal(await gidis(x, 9), 0);
    assert.deepEqual(await t.firmadakiLotlar(x), [[lot.partiId, 45]]);
    // Ham maddenin lotu lotun partisine devirle bağlıdır.
    assert.deepEqual(await o().sahip.sorgu(
      'SELECT miktar::float8 AS m FROM stok_hareketi WHERE malzeme_id = $1 AND parti_id = $2 AND hedef_parti_id = $3', [x.k.ham, ham, lot.partiId]), [{ m: 10 }]);
    await donusYazildi(x, 9);
    assert.equal(await tamamla(x), 200);
  });

  test('K16: çevrilen elle hareket ikinci kez geri alınamaz', async () => {
    const x = await isKur();
    const h = await verildi(x.k, '10');
    await say(x.k.id, 9);
    await gidis(x, 9);
    const c = await istek<{ mesaj?: string }>('yonetici', 'POST', `/stok/hareketler/${h}/geri-al`, {});
    assert.equal(c.durum, 409, JSON.stringify(c.govde));
    await donusYazildi(x, 9);
    assert.equal(await tamamla(x), 200);
    await sonaErdir(x, 9);
  });

  test('H3: elle verileni geri alınmış iş; ileti malzemeyi yeniden vermeyi söyler, verilince dönüş yazılır', async () => {
    const x = await isKur();
    const h = await verildi(x.k, '45');
    await say(x.k.id, 9);
    await eskiGidis(x, 9);
    await t.geriAlinmisGibi(h);
    const ret = await donus(x, 9);
    assert.equal(ret.durum, 400);
    assert.match(ret.govde.mesaj ?? '', /Üretime sarf/);
    assert.doesNotMatch(ret.govde.mesaj ?? '', /Statü değiştir/);
    await verildi(x.k, '45');
    await donusYazildi(x, 9);
    assert.equal(await tamamla(x), 200);
  });

  test('Risk 7: elle malzeme onaylı eksiden verilmişse ham maddedeki eksi büyümez, onay işareti düşmez', async () => {
    const x = await isKur({ stok: '35' });
    await o().sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('stok.eksi-bakiye-politikasi', '\"onayla\"', $1) ON CONFLICT DO NOTHING", [t.yonetici()]);
    const c = await istek<{ mesaj?: string }>('yonetici', 'POST', '/stok/cikis', { malzemeId: x.k.ham, konumId: x.k.konum, miktar: '45', cikisNedeni: 'uretime_sarf', uretimEmriId: x.k.id, eksiOnay: true });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    await say(x.k.id, 9);
    assert.equal(await gidis(x, 9), 0);
    assert.deepEqual([await firmada(x), await t.istasyonda(x)], [[[10, 45]], [[null, -10]]]);
    await donusYazildi(x, 9);
    assert.equal(await tamamla(x), 200);
  });

  test('H4: fason dönüşü olan mal kabul düzeltilemez, dönüş yerinde kalır (bugünkü)', async () => {
    const x = await isKur();
    await verildi(x.k, '10');
    await say(x.k.id, 9);
    await gidis(x, 9);
    await donusYazildi(x, 9);
    const kabul = (await o().sahip.tek<{ id: number }>('SELECT id FROM stok_mal_kabul ORDER BY id DESC LIMIT 1'))!.id;
    const once = await stokOzeti(x);
    const c = await istek<{ mesaj?: string }>('yonetici', 'POST', `/stok/mal-kabuller/${kabul}/duzelt`, { satirlar: [] });
    assert.equal(c.durum, 409, JSON.stringify(c.govde));
    assert.match(c.govde.mesaj ?? '', /fason işinden dönen parça var/);
    assert.deepEqual([await stokOzeti(x), await t.donen(x)], [once, 9]);
    assert.equal(await tamamla(x), 200);
  });

  // Yalnız sayılan kadarı çevrilir: masa başı girişte önceki adım sayılmadan yazılan gidişin sayılmamış kalanı istasyonda eksi durur.
  for (const [elle, ara] of [['10', [[[10, -20], [null, 10]], 10]], ['45', [[[10, -20]], 20]], ['3', [[[10, -20], [null, 17]], 3]]] as const) test(
    `A2, masa başı giriş: sayılmadan gönderim, sonra 5 ve 4 yazılır, elle ${elle} kg; yalnız sayılan kadarı çevrilir`, async () => {
      const x = await isKur();
      await verildi(x.k, elle);
      await gidis(x, 9, { engelOnayi: true });
      await t.makineVer(x.k.id);
      const op10 = await t.adimi(x.k.id, 10);
      const makineId = (await o().sahip.tek<{ m: number }>('SELECT makine_id AS m FROM uretim_emirleri_is_emri WHERE id = $1', [op10]))!.m;
      const yaz = async (saglam: number): Promise<void> => {
        const c = await istek('yonetici', 'POST', `/adimli-emirler/${x.k.id}/elle-hareket`, {
          isEmriId: op10, baslangic: null, bitis: null, saglam, hurda: 0, hurdaNedeniId: null, operatorId: t.kim('operator').id, makineId, not: null, engelOnayi: true });
        assert.equal(c.durum, 200, JSON.stringify(c.govde));
      };
      await yaz(5);
      assert.deepEqual([await t.istasyonda(x), await elleKalan(x)], ara);
      await yaz(4);
      assert.deepEqual([await firmada(x), await t.istasyonda(x), await elleKalan(x)], [[[10, 45]], [], 0]);
      await donusYazildi(x, 9);
      assert.equal(await tamamla(x), 200);
      await sonaErdir(x, 9);
    });
});
