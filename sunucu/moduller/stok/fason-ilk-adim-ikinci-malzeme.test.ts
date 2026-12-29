import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { ilkAdimOrtami } from './fason-ilk-adim-ortak.test.ts';

// 5464: iki malzemeli işte ham maddeyle birlikte giden malzeme de her yolda firmaya geçer ve firmadan düşer.
describe('ilk operasyonu fason iş: ikinci malzeme', () => {
  const t = ilkAdimOrtami('stok_fason_ilk_ikinci_malzeme');
  test('9 gitti, 2 adedin malzemesi kırmızı oldu: 9 dönünce ikinci malzemenin hepsi düşer', async () => {
    await t.karantinaAc();
    const x = await t.isKur({ fasonOp: 10, stok: '100', adet: 9, birAdet: '5', ikinciOp: 10 });
    assert.equal((await t.gidisYaz(x, 9)).durum, 200);
    await t.o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, kalite_durumu, miktar, ilk_giris) SELECT malzeme_id, konum_id, parti_id, 'red', 10, now() FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE b.malzeme_id = $1 AND k.firma_yeri AND b.miktar = 45", [x.k.ham]);
    await t.o().sahip.sorgu("UPDATE stok_bakiye b SET miktar = 35 FROM stok_konum k WHERE k.id = b.konum_id AND k.firma_yeri AND b.malzeme_id = $1 AND b.miktar = 45", [x.k.ham]);
    await t.don(x, 9);
    assert.deepEqual((await t.stokOzeti(x)).filter(([k]) => !k.startsWith('EP-IST')).map(([, s, q, m]) => [s, q, m]).sort(), [[10, 'red', 10], [10, 'serbest', 35]].sort());
    assert.equal(await t.toplam(x.k.ikinci), 0);
  });
  test('iki malzemeli iş firmadan firmaya aktarılırken 1 hurda: ikinci malzemenin hepsi firmadan düşer', async () => {
    await t.karantinaAc();
    const sonFason = await t.fasonFirmasi();
    const x = await t.isKur({ kontrol: 'eski', fasonEk: { kontrolTuru: 'kaynakta', muayeneSuresiSaat: 1 }, fasonOp: 10, sonFason, stok: '100', ikinciOp: 10 });
    await t.o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET fason_firma_id = $2, makine_id = NULL, istasyon_id = NULL, ayar_suresi_dk = NULL, birim_sure_dk = NULL, termin_gun = 5 WHERE uretim_emri_id = $1 AND op_no = 20', [x.k.id, sonFason]);
    assert.equal((await t.gidisYaz(x, 9)).durum, 200);
    const c = await t.istek('yonetici', 'POST', '/stok/fason-aktarimi', { isEmriId: x.isEmriId, saglamAdet: 8, hurdaAdet: 1 });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual([await t.toplam(x.k.ham), await t.toplam(x.k.ikinci)], [95, 0]);
  });
  test('firması seçilmeden giden iki malzemeli iş: firma seçilince ikisi de o firmaya geçer', async () => {
    const x = await t.isKur({ fasonOp: 10, stok: '100', adet: 9, birAdet: '5', ikinciOp: 10 });
    await t.o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET fason_firma_id = NULL, termin_gun = NULL, fason_firmasiz = true WHERE id = $1', [x.isEmriId]);
    const govde = { operasyonlar: [{ isEmriId: x.isEmriId, giden: { eski: null, yeni: 9 }, firmasiz: true }], operatorId: null, tarih: null, neden: null, hurdaNedeniId: null, onaylanan: [] };
    const g = await t.istek('yonetici', 'POST', '/stok/uretim-girisi-tablosu/kaydet', govde);
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    const c = await t.istek('yonetici', 'POST', `/adimli-emirler/${String(x.k.id)}/uretim-yeri`, { opNo: 10, yer: 'fason', firmaId: x.firma, terminGun: 5, surum: await t.surum(x.k.id) });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const firmada = (await t.o().sahip.sorgu<{ m: number }>('SELECT sum(b.miktar)::float8 AS m FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE b.malzeme_id = ANY($1::int[]) AND k.firma_id = $2 GROUP BY b.malzeme_id ORDER BY b.malzeme_id', [[x.k.ham, x.k.ikinci], x.firma])).map((r) => r.m);
    assert.deepEqual(firmada, [45, 18]);
  });
});
