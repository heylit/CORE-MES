import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { kaliteDegistir } from './servis/hareket.ts';
import { hataliParcaOrtami, type Hata } from './hatali-parca-ortak.test.ts';

// 5717: tedarikçi lotuyla gelen ama üretim lotu numarası almamış malzemede "red" denen ayrılmış parça. Parça başına 1 birim. Veriler uydurmadır.
describe('stok: tedarikçi lotlu işte reddedilen ayrılmış parça (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const t = hataliParcaOrtami();
  const { o, istek } = t;
  const satirlar = async (hm: number): Promise<Record<string, number>> => Object.fromEntries((await o().vt.sorgu<{ k: string; m: number }>(
    `SELECT CASE WHEN b.statu_id IS NULL THEN 'ham' ELSE 'OP10' END || ' ' || b.kalite_durumu AS k, sum(b.miktar)::float8 AS m
       FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE b.malzeme_id = $1 AND k.kod <> 'KABUL' GROUP BY 1 HAVING sum(b.miktar) <> 0 ORDER BY 1`, [hm])).map((r) => [r.k, r.m]));
  const ayrilmis = async (teslim = '7') => {
    const x = await t.hazirla({ adim: 2, statulu: [10], stok: '30', teslim });
    await t.baslat(x.e);
    assert.equal((await t.terminal(x.e, { tur: 'saglam', adet: 5 })).durum, 200);
    return { ...x, h: await t.hatali(x.e, 2), konumId: await t.konumOf(x.a.id) };
  };
  const cikis = (x: { hm: number; e: number; konumId: number }, satir: object) =>
    istek<Hata>('depo', 'POST', '/stok/cikis', { malzemeId: x.hm, konumId: x.konumId, aciklama: null, cikisNedeni: 'fire', uretimEmriId: x.e, kaliteDurumu: 'red', ...satir });

  test('7 birim gelir, 5 sağlam, 2 hatalı reddedilir: iş 5 ile biter, 2 birim kırmızı', async () => {
    const x = await ayrilmis();
    assert.equal((await t.karar(x.h.kayit, 'red')).uyari, null);
    assert.deepEqual(await satirlar(x.hm), { 'OP10 serbest': 5, 'ham red': 2 });
    await t.bitir(x.e, 5);
    await t.baslat(x.e);
    await t.bitir(x.e, 5);
    assert.deepEqual([await satirlar(x.hm), (await t.sonuc(x, [x.e])).mamul], [{ 'ham red': 2 }, '5.000']);
  });

  test('kırmızı parça fireyle çıkar, yeni malzeme gelir: işin gördüğü miktar tamdır', async () => {
    const x = await ayrilmis();
    await t.karar(x.h.kayit, 'red');
    const partiId = (await o().vt.tek<{ p: number }>("SELECT parti_id::int AS p FROM stok_bakiye WHERE malzeme_id = $1 AND kalite_durumu = 'red'", [x.hm]))!.p;
    const c = await cikis(x, { partiId, miktar: '2' });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    await t.istasyonaVer(x, '3');
    assert.deepEqual(await satirlar(x.hm), { 'OP10 serbest': 5, 'ham serbest': 3 });
    assert.deepEqual((await t.isMalzemesi(x.a.id, x.e, 10)).slice(0, 2), [3, 3]);
  });

  test('aynı istasyonda aynı malzemeyi bekleyen ikinci iş: red kendi işinin payından alınır', async () => {
    const x = await ayrilmis();
    const ikinci = await t.emirAc(x.mm, x.hm, await t.makineEkle(x.a.id), 2);
    await t.istasyonaVer({ ...x, e: ikinci }, '4');
    const once = await t.isMalzemesi(x.a.id, ikinci, 10);
    await t.karar(x.h.kayit, 'red');
    assert.deepEqual(await t.isMalzemesi(x.a.id, ikinci, 10), once);
    assert.deepEqual(await satirlar(x.hm), { 'OP10 serbest': 5, 'ham red': 2, 'ham serbest': 4 });
  });

  for (const terminal of [true, false]) test(`${terminal ? 'terminal' : 'terminal dışı'}: ikinci işin sayımı reddedilen parçayı almaz`, async () => {
    const x = await ayrilmis();
    await t.karar(x.h.kayit, 'red');
    const ikinci = await t.emirAc(x.mm, x.hm, await t.makineEkle(x.a.id), 4);
    await t.istasyonaVer({ ...x, e: ikinci }, '1');
    await t.baslat(ikinci);
    const s = await t.terminal(ikinci, { tur: 'saglam', adet: 2 }, terminal);
    assert.deepEqual([s.durum, /1 eksik/.test(s.uyari ?? s.mesaj ?? '')], [terminal ? 200 : 400, true]);
    assert.deepEqual(await satirlar(x.hm), terminal ? { 'OP10 serbest': 7, 'ham red': 2, 'ham serbest': -1 } : { 'OP10 serbest': 5, 'ham red': 2, 'ham serbest': 1 });
  });

  test('hâl almış kırmızı parça ekrandan fireyle çıkar, serbest değişmez', async () => {
    const x = await t.hazirla({ adim: 3, statulu: [10, 20], stok: '10', teslim: '10' });
    await t.baslat(x.e); await t.bitir(x.e, 10);
    await t.baslat(x.e);
    assert.equal((await t.terminal(x.e, { tur: 'saglam', adet: 5 })).durum, 200);
    const h = await t.hatali(x.e, 2);
    await t.karar(h.kayit, 'red');
    const red = await o().vt.sorgu<{ p: number | null; s: number; m: number }>("SELECT parti_id::int AS p, statu_id AS s, miktar::float8 AS m FROM stok_bakiye WHERE malzeme_id = $1 AND kalite_durumu = 'red'", [x.hm]);
    assert.deepEqual(red.map((r) => [r.s, r.m]), [[x.statu.get(10), 2]]);
    const c = await cikis({ ...x, konumId: await t.konumOf(x.a.id) }, { partiId: red[0]!.p, statuId: red[0]!.s, miktar: '2' });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual((await t.sonuc(x, [x.e])).istasyonda, [{ statu: x.statu.get(10), m: '3.000' }, { statu: x.statu.get(20), m: '5.000' }]);
  });

  test('kırmızı parçayı kalite yeniden serbest bırakır: parça işindir, bir daha düşülmez; sonra gelen malzeme de kırmızı olmaz', async () => {
    const x = await ayrilmis();
    await t.karar(x.h.kayit, 'red');
    const partiId = (await o().vt.tek<{ p: number }>("SELECT parti_id::int AS p FROM stok_bakiye WHERE malzeme_id = $1 AND kalite_durumu = 'red'", [x.hm]))!.p;
    const y = await t.yonetici();
    await o().vt.tx((db) => kaliteDegistir(db, y.id, { malzemeId: x.hm, konumId: x.konumId, partiId, statuId: null, kaynak: 'red', hedef: 'serbest', miktar: 2000n, uretimEmriId: null, aciklama: 'ORN kabul' }));
    assert.deepEqual((await t.isMalzemesi(x.a.id, x.e, 10)).slice(0, 2), [2, 3]);
    await t.istasyonaVer(x, '1');
    assert.deepEqual(await satirlar(x.hm), { 'OP10 serbest': 5, 'ham serbest': 3 });
  });
});
