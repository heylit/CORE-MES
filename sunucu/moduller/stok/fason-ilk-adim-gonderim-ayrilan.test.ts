import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { ilkAdimOrtami } from './fason-ilk-adim-ortak.test.ts';
import { emirAcildiYansit } from './servis/rezerve.ts';

// 5464 (Risk B1): firmadaki malzeme stok toplamındadır ama rafta değildir; başka işin ayrılanı raftakini aşmaz, hakkı yenmez.
describe('ilk operasyonu fason iş: firmadaki malzeme ve öteki işlerin hakkı', () => {
  const t = ilkAdimOrtami('stok_fason_gonderim_ayrilan');
  type Is = Awaited<ReturnType<typeof t.isKur>>;
  const kur = async (miktar: string, g: Parameters<typeof t.isKur>[0] = {}) => {
    const x = await t.isKur({ fasonOp: 10, stok: '0', ...g });
    const raf = await t.konumAc(`EP-RAF-${String(Math.random()).slice(2, 8)}`, 'raf_gozu');
    await t.koy(x.k.ham, raf, miktar);
    return { x, raf };
  };
  // Aynı ham maddeyi isteyen, açılışta stoktan ayıran ikinci iş.
  const ayiranIs = async (x: Is, adet: number) => {
    const b = await t.isKur({ stok: '0', adet });
    await t.o().sahip.sorgu('UPDATE uretim_emirleri_is_emri_bileseni SET malzeme_no = $2 WHERE is_emri_id IN (SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1) AND malzeme_no = $3', [b.k.id, x.k.ham, b.k.ham]);
    b.k.ham = x.k.ham;
    await t.tx((db) => emirAcildiYansit(db, { uretimEmriId: b.k.id, kisiId: t.yonetici(), stoktanRezerve: true }));
    return b;
  };
  const rafta = async (x: Is, raf: number): Promise<number> => (await t.o().sahip.tek<{ m: number }>('SELECT COALESCE(sum(miktar), 0)::float8 AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2', [x.k.ham, raf]))!.m;
  const elleVer = async (x: Is, raf: number, miktar: string) => await t.istek('yonetici', 'POST', '/stok/cikis', { malzemeId: x.k.ham, konumId: raf, miktar, cikisNedeni: 'uretime_sarf', uretimEmriId: x.k.id }) as { durum: number; govde: { mesaj?: string } };
  const gonder = async (x: Is, adet: number): Promise<void> => { const c = await t.gidisYaz(x, adet); assert.equal(c.durum, 200, JSON.stringify(c.govde)); };

  test('4 adet gitti, kalanın malzemesi elle verildi: yeni iş yalnız raftakini ayırır', async () => {
    const { x, raf } = await kur('100');
    await gonder(x, 4);
    assert.equal((await elleVer(x, raf, '25')).durum, 200);
    const c = await ayiranIs(x, 15);
    assert.deepEqual([await rafta(x, raf), await t.ayrilan(c)], [55, 55]);
    await gonder(x, 5);
    assert.equal(await rafta(x, raf), 55, 'elle verilen gider, raftaki c işinindir');
    await t.don(x, 9);
    assert.equal(await t.ayrilan(c), 55);
  });

  test('malzemesi firmadaki işe depo yeniden hazırlamaz; elle verilirse başka işe ayrılan yenmez', async () => {
    const { x, raf } = await kur('145');
    await gonder(x, 9);
    const b = await ayiranIs(x, 20);
    assert.equal(await t.ayrilan(b), 100);
    const h = await t.istek('yonetici', 'POST', `/stok/uretim-emirleri/${x.k.id}/malzeme-hazirla`, { kaynakKimligi: 'ORN-1' }) as { durum: number; govde: { mesaj?: string } };
    assert.equal(h.durum, 409, JSON.stringify(h.govde));
    assert.match(h.govde.mesaj ?? '', /zaten istendi ya da verildi/);
    const c = await elleVer(x, raf, '45');
    assert.equal(c.durum, 400, JSON.stringify(c.govde));
    assert.match(c.govde.mesaj ?? '', /başka emirlere ayrılmamış 0 var/);
    await t.don(x, 9);
    assert.deepEqual([await rafta(x, raf), await t.ayrilan(b)], [100, 100]);
  });

  test('bir kısmı giden işe yalnız kalanın malzemesi hazırlanır', async () => {
    const { x } = await kur('145');
    await gonder(x, 4);
    const h = await t.istek('yonetici', 'POST', `/stok/uretim-emirleri/${x.k.id}/malzeme-hazirla`, { kaynakKimligi: 'ORN-2' }) as { durum: number; govde: { istekler: { id: number }[] } };
    assert.equal(h.durum, 200, JSON.stringify(h.govde));
    assert.deepEqual((await t.o().sahip.sorgu<{ m: number }>('SELECT miktar::float8 AS m FROM stok_malzeme_istegi WHERE id = ANY($1::int[])', [h.govde.istekler.map((i) => i.id)])).map((i) => i.m), [25]);
  });

  test('arşivlenen işin firmada kalanı başka işe ayrılmaz', async () => {
    const { x, raf } = await kur('145');
    await gonder(x, 9);
    const b = await ayiranIs(x, 20);
    await t.don(x, 8);
    const a = await t.istek('yonetici', 'POST', `/adimli-emirler/${String(x.k.id)}/arsive-al`, { surum: await t.surum(x.k.id), onay: true }) as { durum: number; govde: object };
    assert.equal(a.durum, 200, JSON.stringify(a.govde));
    const c = await ayiranIs(x, 1);
    assert.deepEqual([await t.ayrilan(c), await t.ayrilan(b), await rafta(x, raf)], [0, 100, 100]);
  });

  test('aynı malzeme içerideki sonraki operasyonda da yazılıysa sayım başka işe ayrılanı almaz', async () => {
    const { x, raf } = await kur('145', { adimlar: [{ op: 10, ham: '5' }, { op: 20, ham: '2' }, { op: 30 }] });
    await gonder(x, 9);
    const b = await ayiranIs(x, 20);
    await t.don(x, 4);
    await t.istasyonaAl(x);
    await t.say(x.k.id, 4, 0, 20).catch(() => undefined);
    assert.deepEqual([await rafta(x, raf), await t.ayrilan(b)], [100, 100]);
  });
});
