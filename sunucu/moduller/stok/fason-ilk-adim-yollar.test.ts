import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { islemVarMi } from '#cekirdek/yetki.ts';
import type { FasonMalzemeKalemi } from '#paylasilan/sozlesme/stok.ts';
import { ilkAdimOrtami } from './fason-ilk-adim-ortak.test.ts';

// 5464: ham maddesi dönüşte sorulan işin öteki yolları: kısmi fason, tek operasyon, kalite kararı, hasar, öne konan adım, tek belgede iki iş.
describe('ilk operasyonu fason iş: öteki yollar', () => {
  const t = ilkAdimOrtami('stok_fason_ilk_yollar');
  const { istek, o } = t;
  type Is = Awaited<ReturnType<typeof t.isKur>>;
  type Cevap = { mesaj?: string; ayrinti?: { fasonMalzemesi?: FasonMalzemeKalemi[] } };
  const surum = async (id: number): Promise<number> => (await o().sahip.tek<{ s: number }>('SELECT surum AS s FROM uretim_emri WHERE id = $1', [id]))!.s;
  const urunNo = async (x: Is): Promise<number> => (await o().sahip.tek<{ m: number }>('SELECT malzeme_no AS m FROM uretim_emri WHERE id = $1', [x.k.id]))!.m;

  test('kısmi fason: 9 adedin 4\'ü kolda döner (20 kg), 5\'i içeride sayılır (25 kg); birleşir, iş biter', async () => {
    const x = await t.isKur({ fasonOp: 30 });
    const k = await istek<Cevap>('yonetici', 'POST', `/adimli-emirler/${String(x.k.id)}/is-emirleri/${String(await t.adimi(x.k.id, 10))}/kismi-fason`, { adet: 4, firmaId: x.firma, surum: await surum(x.k.id) });
    assert.equal(k.durum, 200, JSON.stringify(k.govde));
    const kol = (await o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emri WHERE ust_emir_id = $1', [x.k.id]))!.id;
    const kx: Is = { ...x, isEmriId: await t.adimi(kol, 10) };
    await t.gidis(kx, 4);
    assert.deepEqual(t.kisaca(await t.sorulur(kx, 4)).map(([g, e]) => [g, e]), [['20', '0']]);
    await t.don(kx, 4, 'dussun');
    assert.equal(await t.tamamla(kx), 200);
    await t.say(x.k.id, 5, 0, 10);
    assert.deepEqual((await t.stokOzeti(x)).map(([, s, , m]) => [s, m]), [[10, 25], [10, 20]], 'ham maddenin tamamı bir kez düşer');
    // Dönen 20 kg, içeride sayılanın yanına konur.
    await o().sahip.sorgu("DELETE FROM stok_bakiye b USING stok_konum k WHERE k.id = b.konum_id AND k.kod = 'KABUL' AND b.malzeme_id = $1", [x.k.ham]);
    await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = 45 WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id IS NOT NULL', [x.k.ham, x.k.konum]);
    await t.say(x.k.id, 9, 0, 20);
    assert.deepEqual((await t.stokOzeti(x)).map(([, s, , m]) => [s, m]), [[20, 45]]);
  });

  test('tek operasyonlu iş: dönüşte malzeme sorulur, ürün mamul olarak girer', async () => {
    const x = await t.isKur({ fasonOp: 10, stok: '45', adimlar: [{ op: 10, ham: '5' }] });
    await t.gidis(x, 9);
    await t.don(x, 9, 'dussun', { malzemeId: await urunNo(x) });
    assert.equal(await t.tamamla(x), 200);
    assert.deepEqual([await t.stokOzeti(x), await t.urunAdedi(x), await t.ayrilan(x)], [[], 9, 0]);
  });

  for (const kontrol of ['karantina', 'eski'] as const) {
    test(`${kontrol} modeli: dönen karar bekler; 7 kabul 2 ret, malzeme bir kez düşer`, async () => {
      await t.karantinaAc();
      const x = await t.isKur({ kontrol, fasonOp: 10, stok: '45' });
      await t.gidis(x, 9);
      await t.don(x, 9, 'dussun');
      assert.deepEqual(await t.stokOzeti(x), [['EP-KRN', 10, 'karar_bekliyor', 45]]);
      await t.fasonKarari(x, { serbest: 7, red: 2 });
      assert.deepEqual(await t.stokOzeti(x), [['EP-KRN', 10, 'red', 10], ['KABUL', 10, 'serbest', 35]]);
    });
  }

  test('hasarlı dönüş: 7 sağlam 2 hasarlı için 45 kg sorulur, sağlamın 35 kg\'ı parçada kalır', async () => {
    const x = await t.isKur({ fasonOp: 10, stok: '45' });
    await t.gidis(x, 9);
    assert.deepEqual(t.kisaca(await t.sorulur(x, 7, { hasarAdet: 2 })).map(([g]) => g), ['45']);
    await t.don(x, 7, 'dussun', { hasarAdet: 2 });
    assert.equal(await t.tamamla(x), 200);
    assert.deepEqual(await t.stokOzeti(x), [['KABUL', 10, 'serbest', 35]]);
  });

  test('başa konan adım sayılır; fason operasyonun malzemesi yine dönüşte bir kez düşer', async () => {
    const x = await t.isKur({ fasonOp: 10, stok: '45' });
    const m = (await o().sahip.tek<{ m: number; t: number }>('SELECT makine_id AS m, operasyon_tipi_id AS t FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND makine_id IS NOT NULL LIMIT 1', [x.k.id]))!;
    const ek = await istek<Cevap>('yonetici', 'POST', `/adimli-emirler/${String(x.k.id)}/ek-adim`, {
      oncekiOpNo: null, opNo: 5, tur: 'ek', ad: 'Deneme hazırlık', operasyonTipiId: m.t, kaynak: { tur: 'makine', id: m.m }, ayarSuresiDk: '10', birimSureDk: '1', terminGun: null, surum: await surum(x.k.id),
    });
    assert.equal(ek.durum, 200, JSON.stringify(ek.govde));
    await t.say(x.k.id, 9, 0, 5);
    await t.gidis(x, 9);
    await t.don(x, 9, 'dussun');
    assert.equal(await t.tamamla(x), 200);
    await t.bitirKalani(x, 9);
    await t.denkMi(x.k);
    assert.equal(await t.urunAdedi(x), 9);
  });

  test('tek belgede aynı malzemeli iki iş: ikisi birden sorulur, aynı kilo iki kez yazılmaz', async () => {
    const a = await t.isKur({ fasonOp: 10, stok: '60' });
    const b = await t.isKur({ fasonOp: 10, stok: '0' });
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri_bileseni SET malzeme_no = $2 WHERE is_emri_id = $1', [b.isEmriId, a.k.ham]);
    b.k.ham = a.k.ham;
    await o().sahip.sorgu('DELETE FROM stok_rezerve WHERE uretim_emri_id = ANY($1::int[])', [[a.k.id, b.k.id]]);
    for (const x of [a, b]) await t.gidis(x, 9);
    const belge = async (cevaplar?: FasonMalzemeKalemi[]) => istek<Cevap>('yonetici', 'POST', '/stok/mal-kabul', {
      tur: 'satin_alma', satirlar: [a, b].map((x) => ({
        malzemeId: a.k.ham, miktar: '9', siparisSatirId: siparisler.get(x)!, fasonIsi: { isEmriId: x.isEmriId, ...(cevaplar === undefined ? {} : { malzemeler: t.cevapla(cevaplar.find((c) => c.isEmriId === x.isEmriId)!.malzemeler, 'dussun') }) },
      })),
    });
    const siparisler = new Map([[a, await t.hizmetSiparisi(a.firma)], [b, await t.hizmetSiparisi(a.firma)]]);
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET fason_firma_id = $2 WHERE id = $1', [b.isEmriId, a.firma]);
    const soru = await belge();
    assert.equal(soru.durum, 409, JSON.stringify(soru.govde));
    const k = soru.govde.ayrinti!.fasonMalzemesi!;
    assert.deepEqual(k.map((x) => x.malzemeler.map((m) => [m.gereken, m.eksik])), [[['45', '0']], [['45', '30']]]);
  });

  test('yalnız fason dönüşü yetkisi olan soruyu cevaplar ve yazar; yetkisi olmayan yazamaz', async () => {
    const planlama = t.kim('planlama');
    assert.deepEqual([islemVarMi(planlama, 'stok.fason-donus'), islemVarMi(planlama, 'stok.giris'), islemVarMi(planlama, 'stok.cikis')], [true, false, false]);
    const x = await t.isKur({ fasonOp: 10, stok: '45' });
    await t.gidis(x, 9);
    const siparisSatirId = await t.hizmetSiparisi(x.firma);
    const yaz = (kim: Parameters<typeof istek>[0], malzemeler?: object[]) => istek<Cevap>(kim, 'POST', '/stok/mal-kabul', {
      tur: 'satin_alma', satirlar: [{ malzemeId: x.k.ham, miktar: '9', siparisSatirId, fasonIsi: { isEmriId: x.isEmriId, ...(malzemeler === undefined ? {} : { malzemeler }) } }],
    });
    assert.equal((await yaz('operator')).durum, 403);
    const soru = await yaz('planlama');
    assert.equal(soru.durum, 409, JSON.stringify(soru.govde));
    const c = await yaz('planlama', t.cevapla(soru.govde.ayrinti!.fasonMalzemesi![0]!.malzemeler, 'dussun'));
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual(await t.stokOzeti(x), [['KABUL', 10, 'serbest', 45]]);
  });

  test('aynı anda iki dönüş: biri yazılır, öteki yeni durumla yeniden sorulur; toplam 45 kg düşer', async () => {
    const x = await t.isKur({ fasonOp: 10, stok: '45' });
    await t.gidis(x, 9);
    const cevap = t.cevapla(await t.sorulur(x, 6), 'dussun');
    const l = await Promise.all([t.donusDene(x, 6, cevap), t.donusDene(x, 6, cevap)]);
    assert.deepEqual(l.map((c) => c.durum).sort(), [200, 409], JSON.stringify(l));
    await t.don(x, 3, 'dussun');
    assert.deepEqual([await t.donen(x), await t.stokOzeti(x)], [9, [['KABUL', 10, 'serbest', 45]]]);
  });
});
