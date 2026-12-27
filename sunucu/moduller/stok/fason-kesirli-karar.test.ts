import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { FasonIsi } from './elle-payi-fason-ortak.test.ts';
import { kapanisFasonDurumlari } from './disari.ts';
import { kesirliFasonOrtami } from './fason-kesirli-ortak.test.ts';
import { fasonGkkOzeti } from './servis/fason-gkk.ts';

describe('stok: kesirli birimde parça parça fason (gerçek PostgreSQL)', () => {
  const { t, KESIR, hazir, kapat, sonAdim } = kesirliFasonOrtami('stok_fason_kesirli_karar');
  const { o, istek, isKur, say, gidis, donus, donusYazildi, donen, firmada, stokOzeti } = t;

  test('K6: dokuz parça GKK\'da dokuz bekler; karar sırası ne olursa olsun kabul edilenin hepsi sonraki adımda sayılır', async () => {
    await t.karantinaAc();
    for (const kararlar of [[{ serbest: 9 }], [{ serbest: 4 }, { red: 5 }], [{ red: 5 }, { serbest: 4 }], [{ red: 2 }, { serbest: 1 }, { red: 1 }, { serbest: 1 }, { serbest: 4 }], Array.from({ length: 9 }, () => ({ serbest: 1 }))] as { serbest?: number; red?: number }[][]) {
      const x = await hazir({ kontrol: 'karantina' });
      await gidis(x, 9);
      await donusYazildi(x, 9);
      let bekleyen = 9;
      const kabul = kararlar.reduce((n, k) => n + (k.serbest ?? 0), 0);
      for (const k of kararlar) {
        assert.equal(await gkkBekleyen(x), bekleyen);
        await t.fasonKarari(x, k);
        bekleyen -= (k.serbest ?? 0) + (k.red ?? 0);
      }
      assert.equal(await gkkBekleyen(x), 0);
      await sonAdim(x, kabul, 0.002);
    }
  });
  test('K6: dört döner dördü red, beş döner beşi kabul; yuvarlama küsuratı tek başına karar beklemez', async () => {
    await t.karantinaAc();
    const x = await hazir({ kontrol: 'karantina' });
    await gidis(x, 9);
    await donusYazildi(x, 4);
    await t.fasonKarari(x, { red: 4 });
    assert.equal(await gkkBekleyen(x), 0);
    await donusYazildi(x, 5);
    assert.equal(await gkkBekleyen(x), 5);
    await t.fasonKarari(x, { serbest: 5 });
    await sonAdim(x, 5, 0.001);
  });
  test('K6: dört döner ikisi red ikisi kabul, beş döner beşi kabul; yedisi sayılır', async () => {
    await t.karantinaAc();
    const x = await hazir({ kontrol: 'karantina' });
    await gidis(x, 9);
    await donusYazildi(x, 4);
    await t.fasonKarari(x, { serbest: 2 });
    await t.fasonKarari(x, { red: 2 });
    await donusYazildi(x, 5);
    await t.fasonKarari(x, { serbest: 5 });
    await sonAdim(x, 7, 0.001);
  });
  for (const [ilk, adet] of [[[{ red: 4 }], 5], [[{ serbest: 2 }, { red: 2 }], 7], [[{ red: 2 }, { serbest: 2 }], 7]] as [{ serbest?: number; red?: number }[], number][]) {
    test(`K6: kalan beş parça firmaya karardan sonra gider (${JSON.stringify(ilk)}); kabul edilen ${String(adet)} parça sayılır`, async () => {
      await t.karantinaAc();
      const x = await hazir({ kontrol: 'karantina' });
      await gidis(x, 4);
      await donusYazildi(x, 4);
      for (const k of ilk) await t.fasonKarari(x, k);
      assert.equal(await gkkBekleyen(x), 0);
      assert.equal(await gidis(x, 5), 0);
      await donusYazildi(x, 5);
      await t.fasonKarari(x, { serbest: 5 });
      await sonAdim(x, adet, 0.001);
    });
  }
  test('K6: 0,0127 kg parçada tek tek red; red ve bekleyen her karardan sonra doğru, kalanı sayılır', async () => {
    await t.karantinaAc();
    const x = await hazir({ kontrol: 'karantina', birAdet: '0.0127', stok: '0.115' });
    await gidis(x, 9);
    await donusYazildi(x, 9);
    for (let i = 1; i <= 5; i += 1) {
      await t.fasonKarari(x, { red: 1 });
      const oz = await t.tx((db) => fasonGkkOzeti(db, x.isEmriId));
      assert.deepEqual([oz.red, oz.bekleyenAdet], [i, 9 - i]);
    }
    await t.fasonKarari(x, { serbest: 4 });
    await sonAdim(x, 4, 0.001);
  });
  test('K6: yirmi parçanın on dokuzu tek tek red; biri bekler', async () => {
    await t.karantinaAc();
    const x = await isKur({ kontrol: 'karantina', birAdet: '0.0127', stok: '0.254', adet: 20 });
    await say(x.k.id, 20);
    await gidis(x, 20);
    for (const n of [10, 10]) await donusYazildi(x, n);
    for (let i = 1; i <= 19; i += 1) await t.fasonKarari(x, { red: 1 });
    assert.equal(await gkkBekleyen(x), 1);
  });
  for (const [birAdet, stok] of [['0.6667', '6.001'], ['0.0127', '0.115']] as const) for (const hurda of [0, 1]) test(
    `K6: ${birAdet} kg parçada son karar red${hurda === 0 ? '' : ', önceki adımda bir hurda'}; karantinada küsurat kalmaz, kapanış engellenmez`, async () => {
      await t.karantinaAc();
      const x = await isKur({ kontrol: 'karantina', birAdet, stok });
      await say(x.k.id, 9 - hurda, hurda);
      await gidis(x, 9 - hurda);
      await donusYazildi(x, 9 - hurda);
      for (const k of [{ red: 1 }, { serbest: 4 }, { red: 4 - hurda }]) await t.fasonKarari(x, k);
      assert.deepEqual((await stokOzeti(x)).filter((s) => s[2] === 'karar_bekliyor'), []);
      assert.equal((await t.tx((db) => kapanisFasonDurumlari(db, [x.k.id]))).get(x.k.id)?.durum, 'tamam');
      await sonAdim(x, 4, 0.001);
    });
  test('K6: red yazılırken önceki adım sürüyordu, sonra hurdayla bitti; dönecek parça kalmayınca artan küsurat kapanışı durdurmaz', async () => {
    await t.karantinaAc();
    const x = await isKur({ kontrol: 'karantina', birAdet: '0.6667', stok: '6.001' });
    await t.basla(x.k.id); await t.sayimYaz(x.k.id, 3);
    await gidis(x, 4);
    await donusYazildi(x, 4);
    await t.fasonKarari(x, { red: 4 });
    const durum = async () => (await t.tx((db) => kapanisFasonDurumlari(db, [x.k.id]))).get(x.k.id)?.durum;
    assert.deepEqual((await stokOzeti(x)).filter((s) => s[2] === 'karar_bekliyor').map((s) => s[3]), [0.001], 'küsurat sonraki dönüşü bekler');
    await t.sayimYaz(x.k.id, 5, 'hurda'); await t.bitir(x.k.id);
    assert.equal(await durum(), 'tamam');
  });
  const gkkBekleyen = async (x: FasonIsi): Promise<number> => {
    const c = await istek<{ fason: { fasonIsEmriId: number; bekleyenAdet: number | null }[] }>('yonetici', 'GET', '/kalite-merkezi/giris/bekleyenler');
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde.fason.find((s) => s.fasonIsEmriId === x.isEmriId)?.bekleyenAdet ?? 0;
  };

  for (const elle of ['3', '1']) test(`K10: ${elle} kg elle verilmiş, gidiş 4+5, dönüş 4+5; elle verilenden fazlası çekilmez`, async () => {
    const x = await isKur(KESIR);
    await t.verildi(x.k, elle);
    await say(x.k.id, 9);
    assert.equal(await gidis(x, 4), 0);
    assert.equal(await gidis(x, 5), 0);
    assert.deepEqual([await firmada(x), await t.elleKalan(x)], [[[10, 3]], 0]);
    const hareket = (await t.gidisHareketleri(x)).map((h) => h.miktar);
    await donusYazildi(x, 4);
    await donusYazildi(x, 5);
    assert.deepEqual((await t.gidisHareketleri(x)).map((h) => h.miktar), hareket, 'dönüşte elle verilenden küsurat çevrilmez');
    await kapat(x, 9);
  });
  test('K10: düzeltmeden önce yazılmış iki gidiş, hepsi elle verilmiş; dönüş 4+5', async () => {
    const x = await isKur(KESIR);
    await t.verildi(x.k, '3');
    await say(x.k.id, 9);
    await t.eskiGidis(x, 4);
    await t.eskiGidis(x, 5);
    await donusYazildi(x, 4);
    await donusYazildi(x, 5);
    assert.equal(await t.elleKalan(x), 0);
    await kapat(x, 9);
  });

  // Eski kod her dönüşü ayrı yukarı yuvarlıyordu: tek tek sekiz dönüş 2,672 kg götürmüş, firmada 0,328 kg kalmıştır.
  test('K11: eski kodla takılmış iş; son parça döner, iş kapanır', async () => {
    const x = await hazir();
    await gidis(x, 9);
    for (let i = 0; i < 8; i += 1) await donusYazildi(x, 1);
    await o().sahip.sorgu(`UPDATE stok_bakiye b SET miktar = CASE WHEN k.firma_id IS NULL THEN 2.672 ELSE 0.328 END FROM stok_konum k WHERE k.id = b.konum_id AND b.malzeme_id = $1 AND b.miktar <> 0`, [x.k.ham]);
    await o().sahip.sorgu('UPDATE stok_rezerve SET miktar = CASE WHEN miktar < 1 THEN 0.328 ELSE 2.672 END WHERE malzeme_id = $1', [x.k.ham]);
    await donusYazildi(x, 1);
    await kapat(x, 9);
  });
  test('K12: firmada gerçekten sekiz parçalık stok varken dokuz yazılırsa sorulur (4827); onaylanınca sekiz döner, dokuzuncu reddedilir', async () => {
    const x = await hazir();
    await gidis(x, 9);
    await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = 2.667 WHERE malzeme_id = $1 AND miktar = 3', [x.k.ham]);
    const soru = await donus(x, 9);
    assert.equal(soru.durum, 409);
    assert.match(JSON.stringify(soru.govde), /"islenecek":8,"fazla":0,"tasinmamis":1/);
    assert.equal(await donen(x), 0, 'onaysız hiçbir şey yazılmaz');
    assert.equal((await donus(x, 9, { fasonIsi: { isEmriId: x.isEmriId, tasinmamisOnayi: 1 } })).durum, 200);
    assert.equal(await donen(x), 8);
    assert.equal((await donus(x, 1)).durum, 400);
  });

  for (const [birAdet, stok] of [['0.0333', '0.3'], ['2.3456', '21.111'], ['0.0127', '0.115']] as const) test(`K14: ${birAdet} kg/parça; gidiş 5+4, dönüş tek tek`, async () => {
    const x = await hazir({ birAdet, stok });
    for (const n of [5, 4]) assert.equal(await gidis(x, n), 0);
    for (let i = 0; i < 9; i += 1) await donusYazildi(x, 1);
    await kapat(x, 9);
  });
});
