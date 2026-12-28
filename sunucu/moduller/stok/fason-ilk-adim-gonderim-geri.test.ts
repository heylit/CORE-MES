import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { ilkAdimOrtami } from './fason-ilk-adim-ortak.test.ts';

// 5464 ikinci adım: firmaya geçen malzemenin lotu ve geri yolları: iki lot, partilere dağıtılan iş, depodan gönderip çıkışı geri alma, arşiv.
describe('ilk operasyonu fason iş: giden malzemenin lotu ve geri yolları', () => {
  const t = ilkAdimOrtami('stok_fason_ilk_gonderim_geri');
  const { istek, o } = t;
  type Is = Awaited<ReturnType<typeof t.isKur>>;
  type Cevap = { mesaj?: string; kalemId?: number; uyarilar?: string[] };
  const tamam = (c: { durum: number; govde: unknown }): Cevap => { assert.equal(c.durum, 200, JSON.stringify(c.govde)); return c.govde as Cevap; };
  const lotlar = (x: Is) => o().sahip.sorgu<{ f: boolean; m: number }>(
    `SELECT k.firma_yeri AS f, sum(b.miktar)::float8 AS m FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id
      WHERE b.malzeme_id = $1 AND b.statu_id IS NULL AND b.miktar <> 0 GROUP BY 1, b.parti_id ORDER BY 1, min(b.parti_id)`, [x.k.ham]).then((l) => l.map((r) => [r.f ? 'firma' : 'depo', r.m]));

  test('iki lottan gider; dönüşte firmadaki lotlar gidiş sırasıyla düşer', async () => {
    const x = await t.isKur({ fasonOp: 10, stok: '0' });
    await t.lotKoy(x, '20');
    await t.lotKoy(x, '40');
    tamam(await t.gidisYaz(x, 9));
    assert.deepEqual(await lotlar(x), [['depo', 15], ['firma', 20], ['firma', 25]]);
    assert.deepEqual(await t.don(x, 3), []);
    assert.deepEqual(await lotlar(x), [['depo', 15], ['firma', 5], ['firma', 25]]);
    assert.deepEqual(await t.don(x, 6), []);
    assert.deepEqual(await lotlar(x), [['depo', 15]]);
    assert.equal(await t.tamamla(x), 200);
    await t.bitirKalani(x, 9);
    await t.denkMi(x.k, 15);
  });

  test('partilere dağıtılan iş: her parti kendi adedinin malzemesini gönderir', async () => {
    const x = await t.isKur({ fasonOp: 10 });
    const kalan: unknown[] = [];
    for (const [i, id] of (await t.dagit(x.k.id, [5, 4])).entries()) {
      const p: Is = { ...x, isEmriId: await t.adimi(id, 10), k: { ...x.k, id } };
      tamam(await t.gidisYaz(p, [5, 4][i]!));
      kalan.push(await lotlar(x));
      assert.deepEqual(await t.don(p, [5, 4][i]!), []);
      assert.equal(await t.tamamla(p), 200);
    }
    assert.deepEqual(kalan, [[['depo', 20], ['firma', 25]], [['firma', 20]]]);
    assert.deepEqual([await lotlar(x), (await t.stokOzeti(x)).map(([, s, , m]) => [s, m])], [[], [[10, 45]]]);
  });

  test('depodan gönderilenin çıkışı geri alınınca malzeme çıkış bekler; yeniden gönderilince iki kez gitmez', async () => {
    const x = await t.isKur({ fasonOp: 10, stok: '100' });
    const gonder = (g: object) => istek<Cevap>('yonetici', 'POST', '/stok/depo-gonderim', { ...g, tasima: 'firma', eylem: 'gonder', adet: 9 });
    const firma = async (): Promise<number> => (await o().sahip.tek<{ m: number }>(
      "SELECT COALESCE(sum(b.miktar), 0)::float8 AS m FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE b.malzeme_id = $1 AND k.tur = 'fason'", [x.k.ham]))!.m;
    const { kalemId } = tamam(await gonder({ birak: `fason:${String(x.isEmriId)}` }));
    assert.equal(await firma(), 45);
    tamam(await istek('yonetici', 'POST', `/stok/depo-sevk/${String(kalemId)}/geri-al`));
    assert.deepEqual([await firma(), await lotlar(x), await t.ayrilan(x)], [0, [['depo', 55], ['firma', 45]], 45], 'gidiş yazılıdır: malzeme işin adına, firmaya çıkmayı bekler');
    const c = await t.donusDene(x, 9);
    assert.equal(c.durum, 400);
    assert.match(c.govde.mesaj ?? '', /çıkışı geri alındı; önce gönderilir/);
    tamam(await gonder({ kalemId }));
    assert.deepEqual([await firma(), await lotlar(x)], [45, [['depo', 55], ['firma', 45]]]);
    assert.deepEqual(await t.don(x, 9), []);
    assert.deepEqual(await lotlar(x), [['depo', 55]]);
  });

  test('depodan gönderilirken yetmeyen malzeme söylenir, olan kadarı gider', async () => {
    const x = await t.isKur({ fasonOp: 10, stok: '30' });
    const c = tamam(await istek('yonetici', 'POST', '/stok/depo-gonderim', { birak: `fason:${String(x.isEmriId)}`, tasima: 'firma', eylem: 'gonder', adet: 9 }));
    assert.match((c.uyarilar ?? []).join(' '), /3 adedin malzemesi stokta yok/);
    assert.deepEqual(await lotlar(x), [['firma', 30]]);
  });

  test('arşivlenen işin malzemesi ayrılmaz; firmadaki yerinden stoğa taşınır', async () => {
    const x = await t.isKur({ fasonOp: 10 });
    tamam(await t.gidisYaz(x, 9));
    tamam(await istek('yonetici', 'POST', `/adimli-emirler/${String(x.k.id)}/arsive-al`, { surum: await t.surum(x.k.id), onay: true }));
    assert.deepEqual([await t.ayrilan(x), await lotlar(x)], [0, [['firma', 45]]]);
    const kaynakKonumId = (await o().sahip.tek<{ id: number }>('SELECT konum_id AS id FROM stok_bakiye WHERE malzeme_id = $1 AND miktar > 0', [x.k.ham]))!.id;
    tamam(await istek('yonetici', 'POST', '/stok/tasima', { malzemeId: x.k.ham, kaynakKonumId, hedefKonumId: x.k.konum, miktar: '45' }));
    assert.deepEqual(await lotlar(x), [['depo', 45]]);
  });
});
