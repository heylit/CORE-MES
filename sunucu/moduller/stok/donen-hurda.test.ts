import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { hurdaSayimiYansitUyarili } from './disari.ts';
import { donenParcaOrtami } from './donen-parca-ortak.test.ts';
import type { Yer } from './sartli-fason-ortak.test.ts';

const HER_YER = {} as Yer;
// 5235: girdisiz rotada fasondan dönen parça hurda sayılınca stoktan düşer. Veriler uydurmadır (ORN-).
describe('stok: hurda sayılan dönen parça stoktan düşer (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { surum, gonder, kabul, teslimEt, rafa, tekFason, parti, bolunmus, donmus, sonIstasyon, istasyona, ayriTezgah, baslat, say, kapat, sayKapat, stokta, toplam, kabulKonumu, yolla, hurda, fire, eskiHurda, hazir, o, ekle, istek, kisi, olur, yerde, denge, oda } = donenParcaOrtami('stok_donen_hurda');

  for (const model of ['rota', 'karantina'] as const) for (const teslimli of [false, true]) for (const once of [true, false]) {
    test(`1 (${model}): 1 hurda 9 sağlam, parça ${teslimli ? 'istasyonda' : 'kabulde'}, hurda ${once ? 'önce' : 'sonra'}`, async () => {
      const e = await tekFason(model);
      await donmus(e, 10, model);
      if (teslimli) await istasyona(e, 10);
      await baslat(e);
      if (once) { assert.equal(await hurda(e, 1), null); assert.equal(await toplam(e), 9); }
      await say(e, 9);
      if (!once) assert.equal(await hurda(e, 1), null);
      assert.deepEqual(await stokta(e), { istasyon: 9 });
      await denge();
      await kapat(e);
      assert.deepEqual(await stokta(e), { istasyon: 9 });
    });
  }

  for (const once of [true, false]) for (const teslimli of [false, true]) test(`2: fasondan ${once ? 'önce' : 'sonra'} bölünen 6 ve 4'ün 1'i hurda, parça ${teslimli ? 'istasyonda' : 'kabulde'}`, async () => {
    const e = await tekFason('rota');
    if (!once) await donmus(e, 10, 'rota');
    const [a, b] = await bolunmus(e, [6, 4]);
    for (const k of [a!, b!]) { if (once) await donmus(k, k.adet, 'rota'); if (teslimli) await istasyona(k, k.adet); }
    await baslat(b!);
    await say(b!, 3);
    assert.equal(await hurda(b!, 1), null);
    assert.equal(await toplam(e), 9);
    await kapat(b!);
    await sayKapat(a!, 6);
    assert.deepEqual(await stokta(e), { istasyon: 9 });
    await denge();
  });

  for (const yer of ['raf', 'başka istasyon']) test(`3: parça ${yer === 'raf' ? 'rafta' : 'başka istasyonda'}yken hurda sayılır, geri alınınca oraya döner`, async () => {
    const e = await hazir();
    if (yer === 'raf') await rafa(e, await oda(), 10); else await teslimEt(e, { istasyonId: e.ist.id }, 10);
    await baslat(e);
    const ilk = await stokta(e);
    assert.equal(await hurda(e, 1), null);
    assert.equal(await toplam(e), 9);
    await hurda(e, -1);
    assert.deepEqual(await stokta(e), ilk);
    await hurda(e, 1);
    await say(e, 9);
    assert.deepEqual(await stokta(e), { istasyon: 9 });
    await denge();
  });

  for (const teslimli of [false, true]) test(`4: hurda geri alınıp sağlam sayılır; sağlam azaltılıp hurda yazılır (${teslimli ? 'istasyonda' : 'kabulde'})`, async () => {
    const e = await hazir(teslimli);
    await baslat(e);
    await hurda(e, 2);
    assert.equal(await toplam(e), 8);
    await hurda(e, -1);
    assert.equal(await toplam(e), 9);
    await hurda(e, -1);
    await say(e, 10);
    assert.deepEqual(await stokta(e), { istasyon: 10 });
    await say(e, -1);
    await hurda(e, 1);
    assert.equal(await toplam(e), 9);
    await say(e, -1);
    await hurda(e, 1);
    assert.equal(await toplam(e), 8);
    await denge();
  });

  for (const teslimli of [false, true]) test(`4: bütün parçalar sayıldıktan sonra önce hurda, sonra sağlamın düzeltmesi girilir (${teslimli ? 'istasyonda' : 'kabulde'})`, async () => {
    const e = await hazir(teslimli);
    await baslat(e);
    await say(e, 10);
    await hurda(e, 1);
    assert.equal(await toplam(e), 10);
    await say(e, -1);
    assert.equal(await toplam(e), 9);
    await say(e, -1);
    assert.equal(await toplam(e), 9);
    await say(e, 1);
    assert.deepEqual(await stokta(e), { istasyon: 9 });
    await denge();
  });

  test('4: 10 sağlamdan sonra iki hurda; sağlam birer birer azaldıkça hurdalar birer birer düşer', async () => {
    const e = await hazir();
    await baslat(e);
    await say(e, 10);
    await hurda(e, 2);
    for (const beklenen of [9, 8, 8]) {
      await say(e, -1);
      assert.equal(await toplam(e), beklenen);
    }
    await denge();
  });

  for (const teslimli of [false, true]) test(`6: fasondan sonra iki iç adım (${teslimli ? 'ilk istasyonda' : 'kabulde'})`, async () => {
    const op = teslimli ? await tekFason('rota', true) : await hazir(false, true);
    if (teslimli) { await donmus(op, 10, 'rota'); await istasyona(op, 10); }
    await baslat(op);
    await say(op, 9);
    await hurda(op, 1);
    assert.equal(await toplam(op), 9);
    await kapat(op);
    await baslat(op);
    await say(op, 8);
    await hurda(op, 1);
    assert.equal(await toplam(op), 8);
    await kapat(op);
    assert.equal(await toplam(op), 8);
    await denge();
  });
  test('6: ilk iç adımda bütün parçalar sayıldıktan sonraki fazla hurda parça düşürmez', async () => {
    const e = await hazir(false, true);
    await baslat(e);
    await say(e, 10);
    await hurda(e, 1);
    assert.equal(await toplam(e), 10);
    await kapat(e);
    await sayKapat(e, 10);
    assert.deepEqual(await stokta(e), { istasyon: 10 });
    await denge();
  });
  test('6: ilk iç adımda önce hurda, sonra sağlamın düzeltmesi: son adım 9 sayar, stok 9', async () => {
    const e = await hazir(false, true);
    await baslat(e);
    await say(e, 10);
    await hurda(e, 1);
    await say(e, -1);
    assert.equal(await toplam(e), 9);
    await kapat(e);
    await sayKapat(e, 9);
    assert.deepEqual(await stokta(e), { istasyon: 9 });
    await denge();
  });

  test('4: hurdanın yerine fazladan sağlam sayılmışken hurda geri alınır: fazladan yazılan ürün kalkar', async () => {
    const e = await hazir();
    await baslat(e);
    await hurda(e, 2);
    await say(e, 10);
    assert.deepEqual(await stokta(e), { istasyon: 10 });
    await hurda(e, -2);
    assert.deepEqual(await stokta(e), { istasyon: 10 });
    await say(e, -10);
    assert.deepEqual(await stokta(e), { kabul: 10 });
    await denge();
  });

  test('7: hepsi hurda olunca stokta parça kalmaz, geri alınınca hepsi döner', async () => {
    const e = await hazir();
    await baslat(e);
    await hurda(e, 10);
    assert.deepEqual(await stokta(e), {});
    await hurda(e, -10);
    assert.deepEqual(await stokta(e), { kabul: 10 });
    await denge();
  });
  for (const teslimli of [false, true]) test(`8: bütün parçalar sağlam sayıldıktan sonraki hurda on birinci parçadır (${teslimli ? 'istasyonda' : 'kabulde'})`, async () => {
    const e = await hazir(teslimli);
    await baslat(e);
    await say(e, 10);
    assert.equal(await hurda(e, 1), null);
    assert.deepEqual(await stokta(e), { istasyon: 10 });
    await hurda(e, -1);
    assert.deepEqual(await stokta(e), { istasyon: 10 });
    await denge();
  });
  test('8: biten 6 rafa kalkmışken hurda sayılan, sayılmamış parçadan düşer', async () => {
    const e = await hazir();
    const raf = await oda();
    await baslat(e);
    await say(e, 6);
    await (await yolla(e, (await sonIstasyon(e)).konum, { konumId: raf }, 6))();
    await rafa(e, raf, 4);
    await hurda(e, 1);
    await say(e, 3);
    assert.deepEqual(await stokta(e), { istasyon: 3, oda: 6 });
    assert.equal(await hurda(e, 1), null);
    assert.equal(await toplam(e), 9);
    await denge();
  });

  test('8: biten 6 rafta, sayılmamış 4 yoldayken hurda rafa kalkmış bitmişten düşmez, uyarır', async () => {
    const e = await hazir();
    await baslat(e);
    await say(e, 6);
    await (await yolla(e, (await sonIstasyon(e)).konum, { konumId: await oda() }, 6))();
    const al = await yolla(e, await kabulKonumu(), { istasyonId: (await sonIstasyon(e)).istasyon }, 4);
    assert.match(await hurda(e, 1) ?? '', /1 parça yolda/);
    await al();
    assert.deepEqual(await stokta(e), { oda: 6, istasyon: 4 });
    await hurda(e, -1);
    await hurda(e, 1);
    assert.deepEqual(await stokta(e), { oda: 6, istasyon: 3 });
    await denge();
  });

  for (let tur = 1; tur <= 5; tur += 1) {
    test(`9: iki kol aynı anda, biri sağlam biri hurda (${String(tur)})`, async () => {
      const e = await hazir();
      const [a, b] = await bolunmus(e, [6, 4]);
      for (const k of [a!, b!]) { await ayriTezgah(k); await baslat(k); }
      await say(b!, 3);
      await Promise.all([say(a!, 6), hurda(b!, 1)]);
      assert.deepEqual(await stokta(e), { istasyon: 9 });
      await denge();
    });
  }

  test('4 yolda: 6 kabuldeyken hurda kabuldekinden düşer; hepsi yoldayken uyarır, teslimden sonra geri alınıp yeniden girilince düşer', async () => {
    const e = await hazir();
    await baslat(e);
    const { istasyon } = await sonIstasyon(e);
    const al4 = await yolla(e, await kabulKonumu(), { istasyonId: istasyon }, 4);
    assert.equal(await hurda(e, 1), null);
    assert.equal(await toplam(e), 9);
    const al5 = await yolla(e, await kabulKonumu(), { istasyonId: istasyon }, 5);
    assert.match(await hurda(e, 1) ?? '', /1 parça yolda/);
    assert.equal(await toplam(e), 9);
    await al4();
    await al5();
    assert.deepEqual(await stokta(e), { istasyon: 9 });
    await hurda(e, -1);
    assert.equal(await toplam(e), 9, 'düşmemiş hurda geri alınınca parça yazılmaz');
    await hurda(e, 1);
    await say(e, 8);
    assert.deepEqual(await stokta(e), { istasyon: 8 });
    await denge();
  });
  test('4 yolda: iki hurdanın biri bulunur, uyarı biri söyler; geri almada yalnız düşen döner', async () => {
    const e = await hazir();
    await baslat(e);
    const al = await yolla(e, await kabulKonumu(), { istasyonId: (await sonIstasyon(e)).istasyon }, 9);
    assert.match(await hurda(e, 2) ?? '', /1 parça yolda/);
    assert.equal(await toplam(e), 9);
    await hurda(e, -2);
    assert.equal(await toplam(e), 10);
    await hurda(e, 2);
    await al();
    await hurda(e, 1);
    assert.equal(await toplam(e), 8, 'yalnız kendi parçası düşer');
    await denge();
  });

  for (const model of ['hurda önce', 'hurda sayılmadan'] as const) test(`10: elle fire, ${model}`, async () => {
    const e = await hazir();
    await baslat(e);
    if (model === 'hurda önce') await eskiHurda(e, 1);
    const f = await fire(e, await kabulKonumu(), 1);
    await say(e, 8);
    if (model === 'hurda önce') {
      await hurda(e, -1);
      assert.equal(await toplam(e), 9);
      await hurda(e, 1);
      assert.equal(await toplam(e), 9, 'elle düşülen parça bir daha düşmez');
      await hurda(e, -1);
      await say(e, 2);
      assert.equal(await toplam(e), 10, 'onuncu sağlam yeni üründür');
    } else {
      await say(e, 1);
      assert.equal(await toplam(e), 9);
      await hurda(e, 1);
      assert.equal(await toplam(e), 9);
      await olur(istek('yonetici', 'POST', `/stok/hareketler/${String(f)}/geri-al`, {}));
      assert.equal(await toplam(e), 10);
    }
    await denge();
  });
  test('10: iş numarasız elle fire eksi doğurmaz', async () => {
    const e = await hazir();
    await baslat(e);
    await eskiHurda(e, 1);
    await fire(e, await kabulKonumu(), 1, false);
    await hurda(e, -1);
    await hurda(e, 1);
    await say(e, 8);
    assert.equal(await toplam(e), 8);
    await denge();
  });
  test('10: kurulumdan önce sayılmış hurda: yenisi yalnız kendi parçasını düşer, eskisi geri alınınca parça yazılmaz', async () => {
    const e = await hazir();
    await baslat(e);
    await eskiHurda(e, 1);
    await say(e, 5);
    await hurda(e, 1);
    assert.equal(await toplam(e), 9);
    await hurda(e, -1);
    assert.equal(await toplam(e), 9, 'önce düşmemiş olan geri alınır');
    await hurda(e, -1);
    assert.equal(await toplam(e), 10);
    await denge();
  });

  for (const giris of [true, false]) test(`11: fasona gitmemiş işte hurda bugünkü gibi stoğa dokunmaz (${giris ? 'elle girişli' : 'elle girişsiz'})`, async () => {
    const e = await tekFason('rota');
    if (!giris) await olur(istek('yonetici', 'POST', `/stok/hareketler/${String(await ekle("SELECT id::int AS id FROM stok_hareketi WHERE malzeme_id = $1 AND uretim_emri_id = $2 AND tur = 'giris'", [e.malzeme, e.id]))}/geri-al`, {}));
    const son = (await o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 30', [e.id]))!.id;
    const kisiId = (await kisi('operator')).id;
    const hurdaNedeniId = await ekle("SELECT id FROM hurda_nedeni WHERE kod = 'ORN-HN'");
    const { istasyon } = await sonIstasyon(e);
    const ilk = await stokta(e);
    for (const fark of [1, -1]) {
      await eskiHurda(e, fark);
      const y = await o().vt.tx((db) => hurdaSayimiYansitUyarili(db, { uretimEmriId: e.id, isEmriId: son, istasyonId: istasyon, kisiId, hurdaNedeniId, fark: String(fark) }));
      assert.equal(y.uyari, null);
      assert.deepEqual(await stokta(e), ilk);
    }
    await denge();
  });

  test('12: 7 serbest, 2 şartlı, 1 red dönüşte hurda önce serbestten, sonra şartlıdan düşer; reddedilene dokunmaz, geri almada kalite aynı', async () => {
    const e = await tekFason('karantina');
    await gonder(e.id, e.op20, 10);
    await olur(kabul(e, e.op20, 10));
    await olur(istek('kalite', 'POST', `/kalite-merkezi/giris/fason/${String(e.op20)}/karar`, { serbest: 7, sartli: 2, red: 1 }));
    await baslat(e);
    const ilk = await yerde(e, HER_YER, e.parti);
    await hurda(e, 8);
    assert.deepEqual(await yerde(e, HER_YER, e.parti), { sartli: 1, red: 1 });
    await hurda(e, -8);
    assert.deepEqual(await yerde(e, HER_YER, e.parti), ilk);
    await hurda(e, 1);
    await say(e, 8);
    assert.deepEqual(await yerde(e, HER_YER, e.parti), { serbest: 6, sartli: 2, red: 1 });
    await denge();
  });

  test('üste katılan kolun parçası üst işin son adımında hurda sayılır', async () => {
    const e = await tekFason('rota');
    const b = await istek<{ altEmirId: number }>('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/bol`, { adimSira: 2, adet: 4, birlesmeOpNo: 30, surum: await surum(e.id) });
    assert.equal(b.durum, 200, JSON.stringify(b.govde));
    for (const k of [await parti(e, b.govde.altEmirId, 4), { ...e, adet: 6 }]) await donmus(k, k.adet, 'rota');
    await baslat(e);
    await hurda(e, 7);
    assert.equal(await toplam(e), 3);
    await hurda(e, -6);
    await say(e, 9);
    assert.deepEqual(await stokta(e), { istasyon: 9 });
    await denge();
  });
  test('kolun kolunda hurda: parça üst işin lotundan düşer, lotsuz satır doğmaz', async () => {
    const e = await hazir();
    const [a, b] = await bolunmus(e, [6, 4]);
    const [c, d] = await bolunmus(a!, [4, 2]);
    await baslat(d!);
    await hurda(d!, 1);
    await say(d!, 1);
    await kapat(d!);
    assert.equal(await toplam(e), 9);
    await sayKapat(b!, 4);
    await sayKapat(c!, 4);
    assert.deepEqual(await stokta(e), { istasyon: 9 });
    assert.equal((await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_bakiye WHERE malzeme_id = $1 AND parti_id IS NULL', [e.malzeme]))!.n, 0);
    await denge();
  });

  // Yalnız son adımı olan işte toplam, girişlerin sırasından bağımsızdır: elde 10 parça, S sağlam ve H hurda sayılmışsa stok max(S, 10 - H).
  for (const tohum of [1, 2, 3, 4, 5, 6]) test(`rastgele sıra ${String(tohum)}: sağlam, hurda ve geri almalar hangi sırayla girilirse girilsin toplam aynıdır`, async () => {
    let x = tohum * 7919;
    const rast = (n: number): number => { x = (x * 48271) % 2147483647; return x % n; };
    const e = await hazir(tohum % 3 === 0);
    if (tohum % 3 === 1) await istasyona(e, 5);
    await baslat(e);
    let saglam = 0, hurdalar = 0;
    const sira: string[] = [];
    for (let i = 0; i < 14; i += 1) {
      const saglamMi = rast(3) > 0;
      const simdiki = saglamMi ? saglam : hurdalar;
      const fark = rast(3) === 0 && simdiki > 0 ? -(1 + rast(simdiki)) : 1 + rast(saglamMi ? 5 : 2);
      await say(e, fark, saglamMi ? 'saglam' : 'hurda');
      if (saglamMi) saglam += fark; else hurdalar += fark;
      sira.push(`${saglamMi ? 'S' : 'H'}${String(fark)}`);
      assert.equal(await toplam(e), Math.max(saglam, 10 - hurdalar), sira.join(' '));
    }
    await denge();
  });
});
