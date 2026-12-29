import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { ilkAdimOrtami } from './fason-ilk-adim-ortak.test.ts';

// 5517: fasondaki ikinci operasyonun kendi malzemesi. Parça başına 2 kg, 9 adet. Veriler uydurmadır.
describe('fasondaki sonraki operasyonun kendi malzemesi', () => {
  const t = ilkAdimOrtami('stok_fason_kendi_malzeme');
  type Is = Awaited<ReturnType<typeof t.isKur>>;
  let sira = 0;
  // İkinci malzeme rafta durur; istasyonda değildir. fasonOp 0: rotada fason yok.
  const kur = async (rafta = '18', g: Parameters<typeof t.isKur>[0] = {}): Promise<Is> => {
    const x = g.fasonOp === undefined || g.fasonOp > 0 ? await t.isKur({ ikinciOp: 20, ...g }) : { k: await t.kur({ ikinciOp: 20 }), firma: await t.fasonFirmasi(), isEmriId: 0 };
    await t.o().sahip.sorgu('DELETE FROM stok_bakiye WHERE malzeme_id = $1', [x.k.ikinci]);
    sira += 1;
    if (rafta !== '0') await t.koy(x.k.ikinci, await t.konumAc(`KM-RAF-${sira}`, 'raf_gozu'), rafta);
    await t.say(x.k.id, 9, 0, 10);
    return x;
  };
  const kalan = (x: Is) => t.toplam(x.k.ikinci);

  test('dönüşte hangi raftan düşeceği sorulur; kısmi dönüşlerin toplamında bir kez düşer, iş biter', async () => {
    const x = await kur();
    await t.gidis(x, 9);
    assert.deepEqual(t.kisaca(await t.sorulur(x, 4)).map(([g, e, l]) => [g, e, l.map(([, q, m]) => [q, m])]), [['8', '0', [['serbest', '8']]]]);
    assert.deepEqual(await t.don(x, 4, 'dussun'), []);
    assert.equal(await kalan(x), 10);
    assert.deepEqual(await t.don(x, 5, 'dussun'), []);
    assert.equal(await kalan(x), 0);
    assert.equal(await t.tamamla(x), 200);
    await t.bitirKalani(x, 9, [30]);
    await t.denkMi(x.k);
    await t.denkMi(x.k, 0, x.k.ikinci);
  });
  test('malzemenin hepsi elle verilmişse sorulmaz ve ikinci kez düşmez', async () => {
    const x = await kur('0');
    await t.koy(x.k.ikinci, x.k.konum, '30');
    await t.verildi(x.k, '18', x.k.id, x.k.ikinci);
    await t.gidis(x, 9);
    for (const n of [4, 5]) { assert.deepEqual(await t.don(x, n), []); assert.equal(await kalan(x), 12); }
    assert.equal(await t.tamamla(x), 200);
    await t.bitirKalani(x, 9, [30]);
    await t.denkMi(x.k);
  });
  test('bir kısmı elle verilmişse iki dönüşte toplam yalnız kalanı stoktan düşer', async () => {
    const x = await kur('0');
    await t.koy(x.k.ikinci, x.k.konum, '30');
    await t.verildi(x.k, '8', x.k.id, x.k.ikinci);
    await t.gidis(x, 9);
    for (const n of [4, 5]) assert.deepEqual(await t.don(x, n, 'dussun'), []);
    assert.equal(await kalan(x), 12);
  });
  test('stokta hiç yoksa dönüş yazılır, malzeme düşülmemiş diye işin kaydında kalır', async () => {
    const x = await kur('0');
    await t.gidis(x, 9);
    assert.match((await t.don(x, 9)).join(), /malzemesi stoktan düşülmedi .*18 kg/);
    assert.equal(await t.dusulmemis(x), 18);
    assert.equal(await kalan(x), 0);
  });
  test('kişi "düşüldü" derse stoktan bir şey düşmez', async () => {
    const x = await kur();
    await t.gidis(x, 9);
    await t.don(x, 9, 'dusuldu');
    assert.equal(await kalan(x), 18);
  });
  test('son operasyon fasonda: malzemesi sorulur, ürün adedi kadar girer', async () => {
    const x = await kur('18', { fasonOp: 30, ikinciOp: 30 });
    await t.say(x.k.id, 9, 0, 20);
    await t.gidis(x, 9);
    const malzemeId = (await t.o().sahip.tek<{ m: number }>('SELECT malzeme_no AS m FROM uretim_emri WHERE id = $1', [x.k.id]))!.m;
    await t.don(x, 9, 'dussun', { malzemeId });
    assert.deepEqual([await kalan(x), await t.urunAdedi(x)], [0, 9]);
    await t.denkMi(x.k);
  });
  test('malzeme işin ana ham maddesiyle aynı kart: dönen parça ile raftaki ham madde karışmaz', async () => {
    const x = await t.isKur({ stok: '45', adimlar: [{ op: 10, ham: '5' }, { op: 20, ham: '2' }, { op: 30 }] });
    await t.say(x.k.id, 9, 0, 10);
    await t.koy(x.k.ham, await t.konumAc('KM-RAF-AYNI', 'raf_gozu'), '30');
    await t.gidis(x, 9);
    await t.don(x, 9, 'dussun');
    assert.deepEqual((await t.stokOzeti(x)).map(([, op, , m]) => [op, m]).sort((a, b) => Number(a[0]) - Number(b[0])), [[null, 12], [20, 45]]);
    assert.equal(await t.tamamla(x), 200);
    await t.bitirKalani(x, 9, [30]);
    await t.denkMi(x.k, 12);
  });
  test('kontrolden geçen dönüşte malzeme dönen adedin hepsi için düşer; reddedilen parça kırmızı kalır', async () => {
    await t.karantinaAc();
    const x = await kur('18', { kontrol: 'karantina' });
    await t.gidis(x, 9);
    await t.don(x, 9, 'dussun');
    await t.fasonKarari(x, { serbest: 7, red: 2 });
    assert.equal(await kalan(x), 0);
    assert.deepEqual((await t.stokOzeti(x)).map(([, op, q, m]) => [op, q, m]), [[20, 'red', 10], [20, 'serbest', 35]]);
  });
  test('firmada hasarlanan adedin malzemesi düşmez', async () => {
    const x = await kur();
    await t.gidis(x, 9);
    const l = await t.sorulur(x, 7, { hasarAdet: 2 });
    assert.equal(l[0]?.gereken, '14');
  });
  test('kısmi fason kolu: malzemesi raftan sorulur, içeride kalan adedinki yerinde kalır', async () => {
    const x = await kur('18', { fasonOp: 0 });
    const c = await t.istek('yonetici', 'POST', `/adimli-emirler/${String(x.k.id)}/is-emirleri/${String(await t.adimi(x.k.id, 20))}/kismi-fason`, { adet: 4, firmaId: x.firma, surum: await t.surum(x.k.id) });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const kol = { ...x, isEmriId: await t.adimi((await t.o().sahip.tek<{ id: number }>('SELECT max(id) AS id FROM uretim_emri WHERE ust_emir_id = $1', [x.k.id]))!.id, 20) };
    await t.gidis(kol, 4);
    await t.don(kol, 4, 'dussun');
    assert.equal(await kalan(x), 10);
  });
  test('firmaya elle taşınmış malzeme sorulmadan oradan düşer, raftaki durur', async () => {
    const x = await kur('18');
    await t.gidis(x, 9);
    const yolda = (await t.o().sahip.tek<{ id: number }>("SELECT id FROM stok_konum WHERE firma_id = $1 AND tur = 'yolda'", [x.firma]))!.id;
    await t.koy(x.k.ikinci, yolda, '18');
    for (const n of [4, 5]) assert.deepEqual(await t.don(x, n), []);
    assert.deepEqual((await t.ozetle(x, x.k.ikinci)).map((r) => r[2]), [18]);
  });
  test('rafta yalnız kırmızı malzeme varsa önerilmez: dönüş yazılır, düşülmediği söylenir', async () => {
    const x = await kur();
    await t.o().sahip.sorgu("UPDATE stok_bakiye SET kalite_durumu = 'red' WHERE malzeme_id = $1", [x.k.ikinci]);
    await t.gidis(x, 9);
    assert.match((await t.don(x, 9)).join(), /18 kg/);
    assert.equal(await kalan(x), 18);
  });
  test('kısım kısım dönüşte elle verilen bir kez sayılır, kesirli miktar ayrı ayrı yukarı yuvarlanmaz', async () => {
    const x = await kur('30');
    await t.koy(x.k.ikinci, x.k.konum, '4');
    await t.verildi(x.k, '4', x.k.id, x.k.ikinci);
    await t.gidis(x, 9);
    for (const n of [5, 4]) await t.don(x, n, 'dussun');
    assert.equal(await kalan(x), 16);
    const y = await t.isKur({ adimlar: [{ op: 10, ham: '5' }, { op: 20, ikinci: '0.3333' }, { op: 30 }] });
    await t.say(y.k.id, 9, 0, 10);
    await t.gidis(y, 9);
    for (const n of [1, 1, 7]) await t.don(y, n, 'dussun');
    assert.equal(await kalan(y), 15);
  });
  test('gönderilenden fazla dönüşün onayı ile malzeme sorusu birlikte cevaplanır', async () => {
    const x = await kur();
    await t.gidis(x, 5);
    assert.match((await t.donusDene(x, 7)).govde.mesaj ?? '', /2 adet fazla/);
    await t.don(x, 7, 'dussun', { fazlaBildirimi: 2 });
    assert.equal(await kalan(x), 8);
  });
  test('malzeme ana işe elle verilmişken bölünen kol: iki işin toplamı bir kez düşer', async () => {
    const x = await kur('0', { fasonOp: 0 });
    await t.koy(x.k.ikinci, x.k.konum, '30');
    await t.verildi(x.k, '18', x.k.id, x.k.ikinci);
    const c = await t.istek('yonetici', 'POST', `/adimli-emirler/${String(x.k.id)}/is-emirleri/${String(await t.adimi(x.k.id, 20))}/kismi-fason`, { adet: 4, firmaId: x.firma, surum: await t.surum(x.k.id) });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const kol = { ...x, isEmriId: await t.adimi((await t.o().sahip.tek<{ id: number }>('SELECT max(id) AS id FROM uretim_emri WHERE ust_emir_id = $1', [x.k.id]))!.id, 20) };
    await t.gidis(kol, 4);
    assert.deepEqual(await t.don(kol, 4), []);
    await t.say(x.k.id, 5, 0, 20);
    assert.equal(await kalan(x), 12);
  });
  test('operasyonun iki malzemesinden biri elle verilmiş, öteki rafta: yalnız raftaki sorulur', async () => {
    const x = await t.isKur({ stok: '45', adimlar: [{ op: 10, ham: '5' }, { op: 20, ham: '1', ikinci: '2' }, { op: 30 }] });
    await t.say(x.k.id, 9, 0, 10);
    await t.koy(x.k.ham, x.k.konum, '9');
    await t.verildi(x.k, '9');
    await t.gidis(x, 9);
    assert.deepEqual((await t.sorulur(x, 9)).map((m) => [m.malzemeId, m.gereken]), [[x.k.ikinci, '18']]);
    await t.don(x, 9, 'dussun');
    assert.deepEqual([await kalan(x), (await t.stokOzeti(x)).map(([, op, , m]) => [op, m])], [0, [[20, 45]]]);
  });
  test('aynı iş içeride sayılınca ve fasondan dönünce stok, ayrılan ve ihtiyaç aynıdır', async () => {
    const sonuc: unknown[] = [];
    for (const fasonOp of [0, 20]) {
      const x = await kur('30', { fasonOp });
      if (fasonOp === 0) {
        await t.o().sahip.sorgu('UPDATE stok_bakiye SET konum_id = $2 WHERE malzeme_id = $1', [x.k.ikinci, x.k.konum]);
        await t.say(x.k.id, 9, 0, 20);
      } else {
        await t.gidis(x, 9);
        for (const n of [4, 5]) await t.don(x, n, 'dussun');
      }
      const mrp = await t.istek<{ satirlar: { malzeme: { id: number }; brut: string }[] }>('yonetici', 'GET', '/plan/mrp-ihtiyaci');
      assert.equal(mrp.durum, 200);
      const ihtiyac = mrp.govde.satirlar.filter((m) => m.malzeme.id === x.k.ikinci).map((m) => m.brut);
      sonuc.push([await kalan(x), await t.ayrilan(x, x.k.ikinci), ihtiyac, (await t.stokOzeti(x)).map(([, op, q, m]) => [op, q, m])]);
    }
    assert.deepEqual(sonuc[1], sonuc[0]);
  });
  test('doğrudan sevkte malzeme sorulur, parça ikinci firmaya geçer ve oradan döner', async () => {
    const sonFason = await t.fasonFirmasi();
    const x = await kur('18', { sonFason });
    const x2 = { ...x, firma: sonFason, isEmriId: await t.adimi(x.k.id, 30) };
    await t.gidis(x, 9);
    const fasonIsi = { isEmriId: x.isEmriId, dogrudanSevk: true };
    const c = await t.donus(x, 9, { fasonIsi }) as Awaited<ReturnType<typeof t.donusDene>>;
    assert.equal(c.durum, 409, JSON.stringify(c.govde));
    const d = await t.donus(x, 9, { fasonIsi: { ...fasonIsi, malzemeler: t.cevapla(c.govde.ayrinti!.fasonMalzemesi![0]!.malzemeler, 'dussun') } });
    assert.equal(d.durum, 200, JSON.stringify(d.govde));
    assert.deepEqual([await kalan(x), await t.stokOzeti(x)], [0, [[`YLD-${String(sonFason)}`, 20, 'serbest', 45]]]);
    const malzemeId = (await t.o().sahip.tek<{ m: number }>('SELECT malzeme_no AS m FROM uretim_emri WHERE id = $1', [x.k.id]))!.m;
    assert.deepEqual(await t.don(x2, 9, undefined, { malzemeId }), []);
    assert.deepEqual([await t.urunAdedi(x), await t.stokOzeti(x)], [9, []]);
  });
  test('art arda iki fason operasyon aynı firmada, malzemeleri aynı kart: sonrakinin dönüşü ilkinin firmada bekleyenini almaz', async () => {
    const x = await t.isKur({ fasonOp: 10, stok: '63', adimlar: [{ op: 10, ham: '5' }, { op: 20, ham: '2' }, { op: 30 }] });
    const x2 = { ...x, isEmriId: await t.adimi(x.k.id, 20) };
    await t.o().sahip.sorgu(
      'UPDATE uretim_emirleri_is_emri SET fason_firma_id = $2, makine_id = NULL, istasyon_id = NULL, ayar_suresi_dk = NULL, birim_sure_dk = NULL, termin_gun = 5 WHERE id = $1', [x2.isEmriId, x.firma]);
    const gonder = async (y: Is, adet: number): Promise<void> => {
      const c = await t.gidisYaz(y, adet);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
    };
    // Aynı firmaya iki operasyon: her dönüş kendi hizmet siparişine yazılır.
    const don = async (y: Is, adet: number, karar?: 'dussun') => await t.don(y, adet, karar, { siparisSatirId: await t.hizmetSiparisi(y.firma) });
    await gonder(x, 9);
    await don(x, 4);
    await gonder(x2, 4);
    await don(x2, 4, 'dussun');
    await don(x, 5);
    await gonder(x2, 5);
    await don(x2, 5, 'dussun');
    assert.deepEqual((await t.stokOzeti(x)).map(([, op, , m]) => [op, m]), [[20, 45]]);
    assert.deepEqual([await t.dusulmemis(x), await t.ayrilan(x)], [0, 0]);
  });
});
