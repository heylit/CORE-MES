import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { partiKaliteDurumuYap } from './servis/hareket.ts';
import { geriDonenOrtami } from './geri-donen-ortak.test.ts';

// 5488: çıkıştan sonra uygunsuzluğa alınan lota "Geri al" ile dönen malzeme uygunsuzluğa katılır, kapanışında öteki parçasıyla birlikte bırakılır.
describe('geri alınan çıkışın malzemesi lotun açık uygunsuzluğuna katılır', () => {
  const t = geriDonenOrtami('stok_geri_donen_uygunsuzluk');

  for (const sarf of [false, true]) test(`${sarf ? 'üretime sarf' : 'elle çıkış'}: 45 döner, 60 kırmızı; kapanışta 60'ı bırakılır`, async () => {
    const { x, lot } = await t.kur();
    const h = sarf ? await t.lottanVer(x, lot, '45') : await t.cikis(x, lot, 45);
    const k = await t.ac(lot);
    assert.deepEqual(await t.stokHali(lot), { red: 15 });
    const uyari = await t.geriAl(h);
    assert.deepEqual(await t.stokHali(lot), { red: 60 });
    assert.equal(uyari, `Lot ${await t.lotNo(lot)}: geri gelen 45 kg ${k.no} uygunsuzluğuna katıldı, kırmızı girdi.`);
    assert.notEqual((await t.cikisDene(x, lot, 20, { cikisNedeni: 'uretime_sarf', uretimEmriId: x.k.id })).durum, 200, 'kırmızı işe verilemez');
    assert.deepEqual(await t.kapat(k), [60]);
    assert.deepEqual(await t.stokHali(lot), { serbest: 60 });
  });
  test('lotun hepsi çıkmışken açılmış uygunsuzluk: 60 kırmızı döner, kapanışta 60 sorulur', async () => {
    const { x, lot } = await t.kur();
    const h = await t.cikis(x, lot, 60);
    const k = await t.ac(lot);
    await t.geriAl(h);
    assert.deepEqual(await t.stokHali(lot), { red: 60 });
    assert.deepEqual(await t.kapat(k), [60]);
    assert.deepEqual(await t.stokHali(lot), { serbest: 60 });
  });
  for (const [miktar, hali, soylenen] of [[60, { red: 60 }, 'geri gelen 45 kg'], [30, { red: 30, serbest: 30 }, 'geri gelen 15 kg'], [15, { red: 15, serbest: 45 }, 'miktarı doldu']] as const) {
    test(`kayıtta ${String(miktar)} yazılı: yalnız eksiği katılır`, async () => {
      const { x, lot } = await t.kur();
      const h = await t.cikis(x, lot, 45);
      await t.ac(lot, { miktar });
      const { uyari, uyariKalir } = (await t.geriAlDene(h)).govde;
      assert.deepEqual(await t.stokHali(lot), hali);
      assert.equal(uyariKalir, miktar < 60 ? true : undefined, 'serbest giren varken ileti kapatılana kadar durur');
      assert.ok(uyari?.includes(soylenen) === true, uyari);
      assert.equal(uyari.includes('miktarı doldu'), miktar < 60);
    });
  }
  test('önce 5 birimlik uygunsuzluk, sonra 55 çıkış: geri alınan 55 sağlam döner, söylenir', async () => {
    const { x, lot } = await t.kur();
    const k = await t.ac(lot, { miktar: 5 });
    const uyari = await t.geriAl(await t.cikis(x, lot, 55));
    assert.deepEqual(await t.stokHali(lot), { red: 5, serbest: 55 });
    assert.ok(uyari?.includes(k.no) === true && uyari.includes('55 kg serbest girdi'), uyari);
  });
  test('bir işlemde geri alınan birkaç çıkış kayıttaki miktarı aşmaz, ileti lot başına birdir', async () => {
    const { x, lot } = await t.kur();
    const l = [await t.cikis(x, lot, 20), await t.cikis(x, lot, 25)];
    await t.ac(lot, { miktar: 30 });
    const uyari = await t.topluGeriAl(l);
    assert.deepEqual(await t.stokHali(lot), { red: 30, serbest: 30 });
    assert.equal(uyari?.split('Lot ').length, 2, uyari);
  });
  test('Hurda ile kapanmış uygunsuzluk: 45 serbest döner, kaydı ve kararı söylenir; yeni kayıt onu alır ve bırakır', async () => {
    const { x, lot } = await t.kur();
    const h = await t.cikis(x, lot, 45);
    const k = await t.ac(lot);
    await t.kapat(k, 'Hurda');
    const uyari = await t.geriAl(h);
    assert.deepEqual(await t.stokHali(lot), { red: 15, serbest: 45 });
    assert.ok(uyari?.includes(`${k.no} uygunsuzluğunda "Hurda" kararı`) === true, uyari);
    const yeni = await t.ac(lot, { miktar: 60 });
    assert.deepEqual(await t.stokHali(lot), { red: 60 });
    assert.deepEqual(await t.kapat(yeni), [45]);
  });
  test('çıkıştan önce kapanmış ya da bırakan kararla kapanmış uygunsuzluk söylenmez', async () => {
    const { x, lot } = await t.kur();
    await t.kapat(await t.ac(lot, { miktar: 5 }));
    const h = await t.cikis(x, lot, 45);
    await t.kapat(await t.ac(lot));
    assert.equal(await t.geriAl(h), undefined);
    assert.deepEqual(await t.stokHali(lot), { serbest: 60 });
  });
  test('uygunsuzluğu olmayan lotta elle kırmızıya alınmış parça: dönen serbest girer, söylenir', async () => {
    const { x, lot } = await t.kur();
    const h = await t.cikis(x, lot, 45);
    await t.tx((db) => partiKaliteDurumuYap(db, t.yonetici(), { partiId: lot, hedef: 'red', aciklama: 'ORN karar' }));
    const uyari = await t.geriAl(h);
    assert.deepEqual(await t.stokHali(lot), { red: 15, serbest: 45 });
    assert.ok(uyari?.includes('kullanmadan önce kalite kontrol etsin') === true, uyari);
  });
  test('şartlı çıkmış malzeme kırmızı döner, kapanışta yine şartlı olur', async () => {
    const { x, lot } = await t.kur();
    await t.tx((db) => partiKaliteDurumuYap(db, t.yonetici(), { partiId: lot, hedef: 'sartli', aciklama: 'ORN karar' }));
    const h = await t.cikis(x, lot, 45, { kaliteDurumu: 'sartli' });
    const k = await t.ac(lot);
    await t.geriAl(h);
    assert.deepEqual(await t.stokHali(lot), { red: 60 });
    assert.deepEqual(await t.kapat(k), [60]);
    assert.deepEqual(await t.stokHali(lot), { sartli: 60 });
  });
  for (const once of [0, 1]) test(`iki açık uygunsuzluk: dönen bir kez kırmızı olur; ${once === 0 ? 'ilk' : 'son'} açılan önce kapanır, ikisi kapanınca hepsi serbest`, async () => {
    const { x, lot } = await t.kur();
    const h = await t.cikis(x, lot, 45);
    const l = [await t.ac(lot), await t.ac(lot)];
    await t.geriAl(h);
    assert.deepEqual(await t.stokHali(lot), { red: 60 });
    await t.kapat(l[once]!);
    await t.kapat(l[1 - once]!);
    assert.deepEqual(await t.stokHali(lot), { serbest: 60 });
  });
  test('yalnız iş emri yazılı uygunsuzluk: işin lotuna dönen katılır', async () => {
    const { x } = await t.kur();
    const { partiId } = await t.uretimLotuKoy(x, '9', 9);
    const h = await t.cikis(x, partiId, 4);
    const emir = (await t.o().sahip.tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [x.k.id]))!.no;
    const k = await t.ac(null, { emir });
    assert.deepEqual(await t.stokHali(partiId), { red: 5 });
    await t.geriAl(h);
    assert.deepEqual(await t.stokHali(partiId), { red: 9 });
    assert.deepEqual(await t.kapat(k), [9]);
    assert.deepEqual(await t.stokHali(partiId), { serbest: 9 });
  });
  test('katılan kırmızının hareketi geri alınamaz: açık yeniden açılmaz', async () => {
    const { x, lot } = await t.kur();
    const h = await t.cikis(x, lot, 45);
    await t.ac(lot);
    await t.geriAl(h);
    const { id } = (await t.o().sahip.tek<{ id: number }>("SELECT max(id)::int AS id FROM stok_hareketi WHERE parti_id = $1 AND hedef_kalite_durumu = 'red'", [lot]))!;
    assert.equal((await t.geriAlDene(id)).durum, 409);
    assert.equal((await t.istek('yonetici', 'POST', '/stok/hareketler/geri-al', { hareketIdler: [id] })).durum, 409);
    assert.deepEqual(await t.stokHali(lot), { red: 60 });
  });
  test('kayıt yeniden kaydedilince ve aynı lota ikincisi açılınca kırmızı iki kez yazılmaz', async () => {
    const { x, lot } = await t.kur();
    const h = await t.cikis(x, lot, 45);
    const k = await t.ac(lot, { miktar: 60 });
    await t.geriAl(h);
    const c = await t.istek('yonetici', 'POST', `/kalite-merkezi/kayitlar/ncr/${k.kimlik}/yaz`, { govde: { ...k.govde, tanim: 'ORN tanım' }, surum: k.surum });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    await t.ac(lot, { miktar: 60 });
    assert.deepEqual(await t.stokHali(lot), { red: 60 });
    const [{ m }] = await t.o().sahip.sorgu<{ m: number }>("SELECT sum(miktar)::float8 AS m FROM stok_hareketi WHERE parti_id = $1 AND hedef_kalite_durumu = 'red'", [lot]) as [{ m: number }];
    assert.equal(m, 60);
  });
  test('uygunsuzluğu olmayan lot ve lotsuz malzeme: dönen serbest girer, hiçbir şey söylenmez', async () => {
    const { x, lot } = await t.kur();
    assert.equal(await t.geriAl(await t.cikis(x, lot, 45)), undefined);
    assert.deepEqual(await t.stokHali(lot), { serbest: 60 });
    const lotsuz = async (): Promise<number> => (await t.o().sahip.tek<{ m: number }>("SELECT coalesce(sum(miktar), 0)::float8 AS m FROM stok_bakiye WHERE malzeme_id = $1 AND parti_id IS NULL AND kalite_durumu = 'serbest'", [x.k.ham]))!.m;
    await t.o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, NULL, 'serbest', 20, now())", [x.k.ham, x.k.konum]);
    const c = await t.istek<{ hareketIdler: number[] }>('yonetici', 'POST', '/stok/cikis', { malzemeId: x.k.ham, konumId: x.k.konum, partiId: null, miktar: '12', cikisNedeni: 'diger', aciklama: 'ORN çıkış' });
    assert.deepEqual([c.durum, await lotsuz()], [200, 8], JSON.stringify(c.govde));
    await t.ac(lot);
    assert.equal(await t.geriAl(c.govde.hareketIdler[0]!), undefined);
    assert.deepEqual([await lotsuz(), await t.stokHali(lot)], [20, { red: 60 }]);
  });
});
