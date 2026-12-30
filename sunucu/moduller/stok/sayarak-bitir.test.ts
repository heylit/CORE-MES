import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { DUZ, ONCULLU } from './gec-karar-ortak.test.ts';
import { sayarakBitirOrtami } from './sayarak-bitir-ortak.test.ts';

for (const lotlu of [true, false]) describe(`5479: eksik adedi sayıp bitirme, lot akışı ${lotlu ? 'açık' : 'kapalı'}`, { timeout: 280_000 }, () => {
  const t = sayarakBitirOrtami(`stok_sayarak_${lotlu ? 'lotlu' : 'lotsuz'}`, lotlu);

  for (const r of [DUZ, ONCULLU]) for (const sayilan of [0, 6]) test(`${r.ad} rota, OP 10'da ${String(sayilan)}: "Evet" eksiği sayar, işin sonunda yalnız ürün kalır`, async () => {
    const x = await t.isAc(r);
    await t.baslaSay(x.id, 10, sayilan);
    assert.equal(await t.eksik(x.id, 10), null, 'sonraki başlamadan soru yok');
    await t.baslaSay(x.id, 20, 9);
    assert.deepEqual(await t.eksik(x.id, 10), { adet: 9 - sayilan, opNo: 20, sonrakinde: 9, burada: sayilan });
    await t.evet(x.id, 10, 9 - sayilan);
    assert.deepEqual(await t.hal(x.id, 10), { durum: 'tamam', saglam: 9 });
    assert.equal(await t.bitir(x.id, 20), null);
    for (const op of [30, 40]) { await t.baslaSay(x.id, op, 9); await t.bitir(x.id, op); }
    assert.deepEqual(await t.parcalar(x), { 'ürün serbest': 9 });
    assert.equal(await t.eksiler(x), 0);
  });

  test('hurda, hatalı ayrılan ve sağlam birlikte alınmış sayılır; hurda bir kez', async () => {
    const x = await t.isAc(DUZ);
    await t.baslaSay(x.id, 10, 4);
    await t.baslaSay(x.id, 20, 4);
    await t.say(x.id, 20, 1, 'hurda');
    assert.equal((await t.eksik(x.id, 10))?.adet, 1);
    const h = await t.istek<object>('operator', 'POST', `/uretim-emirleri/${String(x.id)}/hatali`, { hurdaNedeniKodu: 'EP-H', adet: 2, isEmriId: await t.adimId(x.id, 20), sayilmayanNedeni: 'ORN deneme nedeni' });
    assert.equal(h.durum, 200, JSON.stringify(h.govde));
    assert.equal((await t.eksik(x.id, 10))?.adet, 3);
    await t.evet(x.id, 10, 3);
    assert.deepEqual(await t.hal(x.id, 10), { durum: 'tamam', saglam: 7 });
  });

  test('görülen adet eskidiyse, kayıt yinelenirse ve bitiş reddedilirse fazladan sayım yazılmaz', async () => {
    const x = await t.isAc(DUZ);
    await t.baslaSay(x.id, 10, 5);
    await t.baslaSay(x.id, 20, 6);
    const eski = await t.kayitlar(x.id, 10, 1);
    await t.say(x.id, 20, 1);
    const c = await t.yolla(eski);
    assert.deepEqual(c.govde, { sonuc: 'degisti', eksik: { adet: 2, opNo: 20, sonrakinde: 7, burada: 5 } });
    assert.deepEqual(await t.hal(x.id, 10), { durum: 'calisiyor', saglam: 5 });
    const g = await t.kayitlar(x.id, 10, 2);
    const iki = await Promise.all([t.yolla(g), t.yolla(g)]);
    assert.deepEqual(iki.map((i) => i.govde.sonuc), ['yazildi', 'yazildi'], JSON.stringify(iki));
    assert.deepEqual(await t.hal(x.id, 10), { durum: 'tamam', saglam: 7 });
    // OP 20 sürerken OP 30 bitemez.
    await t.baslaSay(x.id, 30, 8);
    await t.baslaSay(x.id, 40, 9);
    const ret = await t.sayarakBitir(x.id, 30, 1);
    assert.equal(ret.durum, 409, JSON.stringify(ret.govde));
    assert.deepEqual(await t.hal(x.id, 30), { durum: 'calisiyor', saglam: 8 }, 'bitiş reddedilince sayım da yazılmaz');
  });

  test('ayrılıp geri dönen parça bu operasyondan çıkmış sayılır', async () => {
    for (const k of ['kabul', 'rework', 'hurda'] as const) {
      const x = await t.isAc(DUZ);
      await t.baslaSay(x.id, 10, 9);
      await t.bitir(x.id, 10);
      const [h] = [await (async () => { await t.baslaSay(x.id, 20, 7); return t.hatali(x.id, 2); })()];
      await t.karar(h, k);
      if (h.kolAcildi && k === 'rework') await t.kalaniSay(h.kol, 2);
      const kalan = k === 'hurda' ? 7 : 9;
      await t.baslaSay(x.id, 30, kalan);
      assert.equal(await t.eksik(x.id, 20), null, k);
      await t.say(x.id, 30, 1);
      assert.equal((await t.eksik(x.id, 20))?.adet, 1, k);
    }
  });

  test('yetkisiz kişi soruyu okuyamaz, sayarak bitiremez; işte çalışmayan kişi de bitiremez', async () => {
    const x = await t.isAc(DUZ);
    await t.baslaSay(x.id, 10, 5);
    await t.baslaSay(x.id, 20, 7);
    const ad = `sayfasiz-${lotlu ? 'lotlu' : 'lotsuz'}`, g = await t.kayitlar(x.id, 10, 2);
    await t.kisiEkle(ad, 'satin_alma');
    assert.equal((await t.istek(ad, 'GET', `/arkon/bitis-eksigi?paket=${await t.paket(x.id, 10)}`)).durum, 403);
    assert.equal((await t.istek(ad, 'POST', '/arkon/sayarak-bitir', g)).durum, 403);
    // İşte başkası çalışıyor: bugün de bitiremez; ret, bitiş kaydından söylenir.
    assert.deepEqual((await t.istek('planlama', 'POST', '/arkon/sayarak-bitir', g)).govde, { sonuc: 'degisti', eksik: null });
    assert.deepEqual(await t.hal(x.id, 10), { durum: 'calisiyor', saglam: 5 });
  });
});
