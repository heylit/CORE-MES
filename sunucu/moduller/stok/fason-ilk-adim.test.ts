import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { ilkAdimOrtami } from './fason-ilk-adim-ortak.test.ts';

// 5464 birinci adım: ilk operasyonu fason olan işin gönderimi stoktan malzeme taşımadan yazılmıştır; dönüşte malzemenin nereden düşeceği sorulur.
describe('ilk operasyonu fason iş: dönüşte ham madde', () => {
  const t = ilkAdimOrtami('stok_fason_ilk_adim');
  const depoluIs = async (g: Parameters<typeof t.isKur>[0] = {}, miktar = '45', kod = `EP-RAF-${String(Math.random()).slice(2, 8)}`) => {
    const x = await t.isKur({ fasonOp: 10, stok: '0', ...g });
    const raf = await t.konumAc(kod, 'raf_gozu');
    if (miktar !== '0') await t.koy(x.k.ham, raf, miktar);
    return { x, raf, kod };
  };

  test('düşsün: yer yazılır, malzeme bir kez düşer, iş biter', async () => {
    const { x, kod } = await depoluIs();
    assert.equal(await t.gidis(x, 9), 0);
    assert.deepEqual(t.kisaca(await t.sorulur(x, 9)), [['45', '0', [[kod, 'serbest', '45']]]]);
    assert.deepEqual(await t.don(x, 9, 'dussun'), []);
    assert.deepEqual(await t.stokOzeti(x), [['KABUL', 10, 'serbest', 45]]);
    assert.equal(await t.tamamla(x), 200);
    await t.bitirKalani(x, 9);
    await t.denkMi(x.k);
    assert.equal(await t.urunAdedi(x), 9);
    assert.equal(await t.dusulmemis(x), 0);
  });

  test('zaten düşüldü: stok değişmez, eksik kayıtta görünür, iş biter', async () => {
    const { x, kod } = await depoluIs({}, '10');
    await t.gidis(x, 9);
    assert.deepEqual(t.kisaca(await t.sorulur(x, 9)), [['45', '35', [[kod, 'serbest', '10']]]]);
    // Kişi düşüldüğünü söyledi: "düşülmedi" uyarısı cevabıyla çelişirdi.
    assert.deepEqual(await t.don(x, 9, 'dusuldu'), []);
    assert.equal(await t.dusulmemis(x), 45);
    assert.equal(await t.tamamla(x), 200);
    await t.bitirKalani(x, 9);
    await t.denkMi(x.k, 10);
    assert.equal(await t.urunAdedi(x), 9);
  });

  test('malzeme yok: soru gelmez, dönüş yazılır, eksiye düşülmez', async () => {
    const { x } = await depoluIs({}, '0');
    await t.gidis(x, 9);
    assert.match((await t.don(x, 9)).join(' '), /malzemesi stoktan düşülmedi .*45 kg/);
    assert.equal(await t.tamamla(x), 200);
    await t.bitirKalani(x, 9);
    await t.denkMi(x.k);
  });

  test('başka işe ayrılmış malzemeden düşülmez', async () => {
    const { x, kod } = await depoluIs({}, '60');
    const y = await t.isKur({ stok: '0' });
    await t.o().sahip.sorgu('DELETE FROM stok_rezerve WHERE malzeme_id = $1', [x.k.ham]);
    await t.o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, uretim_emri_id, miktar) VALUES ($1, $2, 40)', [x.k.ham, y.k.id]);
    await t.gidis(x, 9);
    assert.deepEqual(t.kisaca(await t.sorulur(x, 9)), [['45', '25', [[kod, 'serbest', '20']]]]);
    await t.don(x, 9, 'dussun');
    assert.equal(await t.dusulmemis(x), 25);
    assert.deepEqual(await t.stokOzeti(x), [[kod, null, 'serbest', 40], ['KABUL', 10, 'serbest', 45]].sort());
  });

  test('kırmızı ve kararı bekleyen düşmez; şartlı en son düşer', async () => {
    const { x, raf, kod } = await depoluIs({}, '20');
    await t.koy(x.k.ham, raf, '10', { kalite: 'sartli', partiId: await t.partiAc(x) });
    await t.koy(x.k.ham, raf, '50', { kalite: 'red', partiId: await t.partiAc(x) });
    await t.koy(x.k.ham, raf, '50', { kalite: 'karar_bekliyor', partiId: await t.partiAc(x) });
    await t.gidis(x, 9);
    assert.deepEqual(t.kisaca(await t.sorulur(x, 9)), [['45', '15', [[kod, 'serbest', '20'], [kod, 'sartli', '10']]]]);
    await t.don(x, 9, 'dussun');
    assert.equal(await t.dusulmemis(x), 15);
  });

  test('kısmi dönüş 3 ve 6; ayrılan dönen kadar iner; karışık cevap', async () => {
    const { x, kod } = await depoluIs();
    await t.o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, uretim_emri_id, miktar) VALUES ($1, $2, 45) ON CONFLICT DO NOTHING', [x.k.ham, x.k.id]);
    await t.gidis(x, 9);
    assert.deepEqual(t.kisaca(await t.sorulur(x, 3)), [['15', '0', [[kod, 'serbest', '15']]]]);
    await t.don(x, 3, 'dussun');
    assert.equal(await t.ayrilan(x), 30);
    assert.deepEqual(t.kisaca(await t.sorulur(x, 6)), [['30', '0', [[kod, 'serbest', '30']]]]);
    await t.don(x, 6, 'dusuldu');
    assert.equal(await t.ayrilan(x), 0);
    assert.equal(await t.dusulmemis(x), 30);
    await t.tamamla(x);
    await t.bitirKalani(x, 9);
    await t.denkMi(x.k, 30);
  });

  for (const elle of ['45', '10', '0.5']) test(`elle verilen ${elle} kg bir kez düşer`, async () => {
    const x = await t.isKur({ fasonOp: 10, stok: '45' });
    await t.verildi(x.k, elle);
    await t.gidis(x, 9);
    const kalan = String(45 - Number(elle));
    if (kalan === '0') await t.don(x, 9);
    else {
      assert.deepEqual(t.kisaca(await t.sorulur(x, 9)).map((m) => m.slice(0, 2)), [[kalan, '0']]);
      await t.don(x, 9, 'dussun');
    }
    assert.equal(await t.dusulmemis(x), 0);
    await t.tamamla(x);
    await t.bitirKalani(x, 9);
    await t.denkMi(x.k);
  });

  test('elle 10 verilmiş, dönüş 3 ve 6: toplam 45', async () => {
    const x = await t.isKur({ fasonOp: 10, stok: '45' });
    await t.verildi(x.k, '10');
    await t.gidis(x, 9);
    assert.deepEqual(t.kisaca(await t.sorulur(x, 3)).map((m) => m[0]), ['5']);
    await t.don(x, 3, 'dussun');
    assert.deepEqual(t.kisaca(await t.sorulur(x, 6)).map((m) => m[0]), ['30']);
    await t.don(x, 6, 'dussun');
    await t.tamamla(x);
    await t.bitirKalani(x, 9);
    await t.denkMi(x.k);
  });

  test('görülen lot başka işe gittiyse soru yenilenir', async () => {
    const { x, raf, kod } = await depoluIs();
    await t.gidis(x, 9);
    const soru = await t.sorulur(x, 9);
    await t.o().sahip.sorgu('UPDATE stok_bakiye SET miktar = 5 WHERE malzeme_id = $1 AND konum_id = $2', [x.k.ham, raf]);
    const c = await t.donusDene(x, 9, t.cevapla(soru, 'dussun'));
    assert.equal(c.durum, 409, JSON.stringify(c.govde));
    assert.deepEqual(t.kisaca(c.govde.ayrinti!.fasonMalzemesi![0]!.malzemeler), [['45', '40', [[kod, 'serbest', '5']]]]);
  });

  test('küsuratlı birimde artık kalmaz', async () => {
    const { x } = await depoluIs({ birAdet: '0.333', adet: 9 }, '2.997');
    await t.gidis(x, 9);
    for (const n of [4, 5]) await t.don(x, n, 'dussun');
    await t.tamamla(x);
    await t.bitirKalani(x, 9);
    await t.denkMi(x.k);
    assert.equal(await t.dusulmemis(x), 0);
  });

  test('iki malzemeli ilk adım: cevap malzeme başına', async () => {
    const x = await t.isKur({ fasonOp: 10, ikinciOp: 10 });
    await t.gidis(x, 9);
    assert.deepEqual(t.kisaca(await t.sorulur(x, 9)).map((m) => m.slice(0, 2)), [['45', '0'], ['18', '0']]);
    await t.don(x, 9, (no) => (no === x.k.ham ? 'dussun' : 'dusuldu'));
    assert.equal(await t.dusulmemis(x), 18);
    assert.equal(await t.toplam(x.k.ikinci), 18);
    await t.tamamla(x);
    await t.bitirKalani(x, 9);
    await t.denkMi(x.k);
  });

  test('dönen fazla: önce fazlası, sonra malzeme sorulur; fazlası için malzeme istenmez', async () => {
    const { x } = await depoluIs({}, '100');
    await t.gidis(x, 5);
    const c = await t.donusDene(x, 7);
    assert.equal(c.durum, 409);
    assert.ok((c.govde.ayrinti as { fasonFazlasi?: unknown } | undefined)?.fasonFazlasi !== undefined, JSON.stringify(c.govde));
  });
});
