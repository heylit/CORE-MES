import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { partiKaliteDurumuYap } from './servis/hareket.ts';
import { LOT_REDDI_NCR } from './servis/lot-reddi.ts';
import { lotReddiOrtami } from './lot-reddi-ortak.test.ts';

// 4823: üretim lotu akışı kapalıyken parça satın alma lotundadır (partinin emri yok); emrin payı hareketlerindendir. Veriler uydurmadır (ORN-).
describe('stok: kalite istasyonunun lot reddi ve hatalı ayrılan parça (gerçek PostgreSQL)', { timeout: 180_000 }, () => {
  const { hm, acikNcr, basla, bitir, depo, ekle, emir, gider, gonder, hatali, karar, kisiler, o, ret, reworkBitir, reworkSay, satirlar, say, yeniHm } = lotReddiOrtami('stok_lot_reddi_rework');

  test('rework: parça reddi kalkarak döner, yeniden sayılınca ürün serbesttir', async () => {
    for (const son of [undefined, true] as const) {
      await yeniHm();
      const e = await emir(10, son ? { son } : {});
      await basla(e);
      assert.equal(await ret(e, 10), '10');
      const kol = { ...e, id: (await karar(await hatali(e, 4), 'rework')).kayit.hedefEmir.id };
      assert.equal(await satirlar(e.kal), 'hm/10/red=6 hm/10/serbest=4');
      await say(e, 6);
      await bitir(e);
      await reworkBitir(e, kol.id, 4);
      assert.equal(await satirlar(e.kal), son ? 'urun/-/red=6 urun/-/serbest=4' : 'hm/20/red=6 hm/20/serbest=4');
    }
  });

  test('hatalı ayrılmış parçaya lot kararı dokunmaz: karar beklerken ve reworkte; başka emir gönderir, rework sağlam biter', async () => {
    for (const reworkte of [true, false]) for (const adet of [10, 6]) {
      await yeniHm();
      const x = await emir(10);
      const z = await emir(3);
      await basla(x);
      const kayit = await hatali(x, 4);
      let kol = reworkte ? (await karar(kayit, 'rework')).kayit.hedefEmir.id : 0;
      assert.equal(await ret(x, adet), '6', `reworkte ${String(reworkte)}, ret ${String(adet)}`);
      assert.equal(await satirlar(x.kal), 'hm/10/red=6 hm/10/serbest=4');
      assert.equal((await gonder(z, 4, x.kal, depo, { partiId: x.parti })).durum, 400, 'kolun 4 parçası başkasına açılmaz');
      await gider(z, 3);
      if (!reworkte) kol = (await karar(kayit, 'rework')).kayit.hedefEmir.id;
      await say(x, 6);
      await bitir(x);
      await reworkBitir(x, kol, 4);
      assert.equal(await satirlar(x.kal), 'hm/20/red=6 hm/20/serbest=4');
    }
  });

  test('bölünmüş işte iki lot: rework payı ayrı durur, öteki lotun parçası red olmaz; kolun aldığı parça ikinci kez ayrılmaz', async () => {
    // Birinci lot 10 (4'ü reworkte, kalanı 6), ikinci lot 10. Çağıran birinci lot için 6 verir.
    await yeniHm();
    const x = await emir(20);
    await basla(x);
    await karar(await hatali(x, 4), 'rework');
    assert.equal(await ret(x, 6), '6');
    assert.equal(await satirlar(x.kal), 'hm/10/red=6 hm/10/serbest=14');
    assert.equal(await ret(x, 10), '10', 'ikinci lotun tamamı redde geçer');
    assert.equal(await satirlar(x.kal), 'hm/10/red=16 hm/10/serbest=4');
    // Rework bitip kol kendi 4 parçasını aldıktan sonra ret: kalan 6'nın hepsi emrindir.
    await yeniHm();
    const y = await emir(10);
    await basla(y);
    const kol = (await karar(await hatali(y, 4), 'rework')).kayit.hedefEmir.id;
    await reworkSay(y, kol, 4);
    assert.equal(await satirlar(y.kal), 'hm/10/serbest=6 hm/20/serbest=4');
    assert.equal(await ret(y, 10), '6');
    assert.equal(await satirlar(y.kal), 'hm/10/red=6 hm/20/serbest=4');
    // Kol üste katıldıktan sonra da öyledir.
    await yeniHm();
    const k = await emir(10);
    await basla(k);
    await reworkBitir(k, (await karar(await hatali(k, 4), 'rework')).kayit.hedefEmir.id, 4);
    assert.equal(await ret(k, 10), '6');
    // Rework kolunda biri yine hatalı çıkar: kolun kolunun aldığı da sayılır.
    await yeniHm();
    const z = await emir(10);
    await basla(z);
    const w = { ...z, id: (await karar(await hatali(z, 4), 'rework')).kayit.hedefEmir.id };
    await reworkSay(z, w.id, 4, 0);
    const w2 = (await karar(await hatali(w, 1), 'rework')).kayit.hedefEmir.id;
    await say(w, 3);
    await reworkSay(z, w2, 1);
    assert.equal(await satirlar(z.kal), 'hm/10/serbest=6 hm/20/serbest=4');
    assert.equal(await ret(z, 10), '6');
  });

  test('lot reddinden sonra ayrılıp karar bekleyen parça zaten reddedir: öteki lotun reddi eksik kalmaz', async () => {
    await yeniHm();
    const x = await emir(20);
    await basla(x);
    assert.equal(await ret(x, 10), '10');
    const [birinci, ikinci] = [await hatali(x, 3), await hatali(x, 4)];
    assert.equal(await ret(x, 10), '10');
    assert.equal(await satirlar(x.kal), 'hm/10/red=20');
    await karar(birinci, 'rework');
    await karar(ikinci, 'rework');
    assert.equal(await satirlar(x.kal), 'hm/10/red=13 hm/10/serbest=7');
    // Ayrıldıktan sonraki ret ise ayrılana dokunmamıştır; sonradan ayrılan 2 parça retten gelir.
    await yeniHm();
    const y = await emir(20);
    await basla(y);
    await hatali(y, 4);
    assert.equal(await ret(y, 6), '6');
    await hatali(y, 2);
    assert.equal(await ret(y, 20), '10');
    assert.equal(await satirlar(y.kal), 'hm/10/red=16 hm/10/serbest=4');
    // Red 4 parça iki bekleyen kayda ayrı ayrı sayılmaz: 6 ayrılanın 2'si serbesttir ve korunur.
    await yeniHm();
    const z = await emir(20);
    await basla(z);
    assert.equal(await ret(z, 4), '4');
    await hatali(z, 3);
    await hatali(z, 3);
    assert.equal(await ret(z, 20), '14');
    assert.equal(await satirlar(z.kal), 'hm/10/red=18 hm/10/serbest=2');
    // Reddi kalkmış parça red sayılmaz: reworke giden için de, karar bekleyen öteki kayıt için de.
    await yeniHm();
    const w = await emir(20);
    await basla(w);
    assert.equal(await ret(w, 10), '10');
    await karar(await hatali(w, 4), 'rework');
    assert.equal(await ret(w, 20), '10');
    assert.equal(await satirlar(w.kal), 'hm/10/red=16 hm/10/serbest=4');
    await yeniHm();
    const v = await emir(20);
    await basla(v);
    assert.equal(await ret(v, 6), '6');
    const v1 = await hatali(v, 3);
    await hatali(v, 4);
    await karar(v1, 'rework');
    assert.equal(await ret(v, 20), '13');
    assert.equal(await satirlar(v.kal), 'hm/10/red=16 hm/10/serbest=4');
  });

  test('reddedilen lottan ayrılan parça karar beklerken kolun ayrılanı başka emrin parçasını tutmaz', async () => {
    for (const [adet, reddedilen] of [[10, 10], [10, 8], [20, 10]] as const) {
      await yeniHm();
      const x = await emir(adet);
      const z = await emir(3);
      await basla(x);
      assert.equal(await ret(x, reddedilen), String(reddedilen));
      const kayit = await hatali(x, 4);
      assert.equal((await gonder(z, 4, x.kal, depo, adet > reddedilen ? { partiId: x.parti } : {})).durum, 400, 'yalnız kendi parçası açılır');
      await gider(z, 3);
      await karar(kayit, 'rework');
      if (adet > reddedilen) await gider(x, adet - reddedilen);
      assert.equal((await gonder(x, 5, x.kal, depo)).durum, 400, 'kolun parçası ana emre açılmaz');
    }
  });

  test('ana emrin ayrılanı bitse ya da kaldırılsa da: kolun red parçası başkasını tutmaz, serbest parçası başkasına açılmaz', async () => {
    // Ana emir kendi 6 red parçasını sayar; kalan 4 red kolundur.
    await yeniHm();
    const x = await emir(10);
    const z = await emir(3);
    await basla(x);
    assert.equal(await ret(x, 10), '10');
    await hatali(x, 4);
    await say(x, 6);
    await gider(z, 3);
    // Kolun 4 parçası ret öncesi ayrılmıştır, serbesttir.
    await yeniHm();
    const y = await emir(10);
    const w = await emir(3);
    await basla(y);
    await hatali(y, 4);
    assert.equal(await ret(y, 10), '6');
    await o().sahip.sorgu('DELETE FROM stok_rezerve WHERE uretim_emri_id = $1', [y.id]);
    assert.equal((await gonder(w, 4, y.kal, depo, { partiId: y.parti })).durum, 400);
    await gider(w, 3);
  });

  test('iki kol kalan serbest parçayı ikişer kez saymaz', async () => {
    await yeniHm();
    const x = await emir(10);
    const z = await emir(3);
    await basla(x);
    assert.equal(await ret(x, 8), '8');
    await hatali(x, 4);
    await hatali(x, 4);
    assert.equal((await gonder(z, 4, x.kal, depo)).durum, 400, 'kalan 2 parça x ailesinindir');
    await gider(z, 3);
  });

  test('katılmış kolun aldığı parça serbestten düşülür', async () => {
    await yeniHm();
    const x = await emir(10);
    const z = await emir(3);
    await basla(x);
    await reworkBitir(x, (await karar(await hatali(x, 3), 'rework')).kayit.hedefEmir.id, 3);
    assert.equal(await ret(x, 7), '7');
    await hatali(x, 3);
    await gider(z, 3);
  });

  test('adımın bütünü hatalıysa kol açılmaz: reworkteki parça red olmaz', async () => {
    await yeniHm();
    const x = await emir(10);
    await basla(x);
    await karar(await hatali(x, 10), 'rework');
    assert.equal(await ret(x, 10), '0');
    assert.equal(await satirlar(x.kal), 'hm/10/serbest=10');
  });

  test('başka nedenle red parça ve açık uygunsuzluğu olan lot kararla kalkmaz', async () => {
    const y = kisiler.get('yonetici')!;
    // 4'ü ilk parça reddiyle, 6'sı lot reddiyle red.
    await yeniHm();
    const e = await emir(10);
    await o().vt.tx((db) => partiKaliteDurumuYap(db, y, { partiId: e.parti, hedef: 'red', aciklama: 'ORN ilk parça reddi', enCok: '4', uretimEmriId: e.id }));
    await basla(e);
    assert.equal(await ret(e, 10), '6');
    await karar(await hatali(e, 8), 'rework');
    assert.equal(await satirlar(e.kal), 'hm/10/red=4 hm/10/serbest=6');
    // 5'i sayılınca kalan 5 red parçanın hangisi olduğu ayırt edilemez: 4'ü öteki nedenin sayılır.
    await yeniHm();
    const g = await emir(10);
    await o().vt.tx((db) => partiKaliteDurumuYap(db, y, { partiId: g.parti, hedef: 'red', aciklama: 'ORN ilk parça reddi', enCok: '4', uretimEmriId: g.id }));
    await basla(g);
    assert.equal(await ret(g, 10), '6');
    await say(g, 5);
    await karar(await hatali(g, 5), 'rework');
    assert.equal(await satirlar(g.kal), 'hm/10/red=4 hm/10/serbest=1 hm/20/red=5');
    // Lot reddinden sonra uygunsuzluk açılır: hareket yazmaz, açık kaydı sorulur.
    await yeniHm();
    const f = await emir(10);
    await basla(f);
    assert.equal(await ret(f, 10), '10');
    acikNcr.add(f.parti);
    const c = await karar(await hatali(f, 10), 'kabul');
    assert.ok(c.uyari?.includes(LOT_REDDI_NCR), String(c.uyari));
    assert.equal(await satirlar(f.kal), 'hm/20/red=10');
  });

  test('lot reddi yokken karar kalite hareketi yazmaz', async () => {
    await yeniHm();
    const e = await emir(10);
    await basla(e);
    await karar(await hatali(e, 4), 'kabul');
    assert.equal(await satirlar(e.kal), 'hm/10/serbest=6 hm/20/serbest=4');
    assert.equal(await ekle('SELECT count(*)::int AS id FROM stok_hareketi WHERE malzeme_id = $1 AND kaynak_kalite_durumu <> hedef_kalite_durumu', [hm()]), 0);
  });
});
