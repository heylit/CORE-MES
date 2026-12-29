import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { ilkAdimOrtami } from './fason-ilk-adim-ortak.test.ts';

// 5464 ikinci adım: malzemesi gönderimle firmaya geçen işin öteki yolları: kısmi fason, önünde malzemesiz operasyon, dallı rota, firmadan
// firmaya, malzemesiz dönemde başlamış iş, karantina.
describe('ilk operasyonu fason iş: gönderimle giden malzemenin öteki yolları', () => {
  const t = ilkAdimOrtami('stok_fason_ilk_gonderim_yol');
  const { istek, o } = t;
  type Is = Awaited<ReturnType<typeof t.isKur>>;
  type Cevap = { mesaj?: string; uyarilar?: string[] };
  const firmada = async (x: Is, malzemeId = x.k.ham): Promise<number> => (await o().sahip.tek<{ m: number }>(
    'SELECT COALESCE(sum(b.miktar), 0)::float8 AS m FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE b.malzeme_id = $1 AND k.firma_id = $2', [malzemeId, x.firma]))!.m;
  const gonder = async (x: Is, adet: number): Promise<void> => {
    const c = await t.gidisYaz(x, adet) as { durum: number; govde: { uyari?: string; tasinamayan?: number } };
    assert.deepEqual([c.durum, c.govde.uyari, c.govde.tasinamayan ?? 0], [200, undefined, 0], JSON.stringify(c.govde));
  };

  test('kısmi fason: koldaki 4 adedin 20 kg\'ı firmaya geçer; kalan 5 içeride sayılır, malzeme bir kez düşer', async () => {
    const x = await t.isKur({ fasonOp: 30 });
    const surum = (await o().sahip.tek<{ s: number }>('SELECT surum AS s FROM uretim_emri WHERE id = $1', [x.k.id]))!.s;
    const k = await istek<Cevap>('yonetici', 'POST', `/adimli-emirler/${String(x.k.id)}/is-emirleri/${String(await t.adimi(x.k.id, 10))}/kismi-fason`, { adet: 4, firmaId: x.firma, surum });
    assert.equal(k.durum, 200, JSON.stringify(k.govde));
    const kol = (await o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emri WHERE ust_emir_id = $1', [x.k.id]))!.id;
    const kx: Is = { ...x, isEmriId: await t.adimi(kol, 10) };
    await gonder(kx, 4);
    assert.equal(await firmada(kx), 20);
    await t.say(x.k.id, 5, 0, 10);
    assert.deepEqual(await t.don(kx, 4), []);
    assert.equal(await t.tamamla(kx), 200);
    assert.deepEqual((await t.stokOzeti(x)).map(([, s, , m]) => [s, m]), [[10, 25], [10, 20]]);
  });

  test('önünde malzemesiz operasyon olan fason: malzeme gider, dönüşte bir kez düşer', async () => {
    const x = await t.isKur({ fasonOp: 20, stok: '100', adimlar: [{ op: 10 }, { op: 20, ham: '5' }, { op: 30 }] });
    await t.say(x.k.id, 9, 0, 10);
    await gonder(x, 9);
    assert.equal(await firmada(x), 45);
    for (const n of [4, 5]) assert.deepEqual(await t.don(x, n), []);
    assert.equal(await t.tamamla(x), 200);
    await t.bitirKalani(x, 9, [30]);
    await t.denkMi(x.k, 55);
    assert.equal(await t.urunAdedi(x), 9);
  });

  test('dallı rota: dalın ilk operasyonu fason, malzemesi gider ve oradan düşer', async () => {
    const x = await t.isKur({ fasonOp: 10, stok: '45', adimlar: [{ op: 10, dal: 'A', oncul: [], ham: '5' }, { op: 20, dal: 'B', oncul: [] }, { op: 30, oncul: [10, 20] }] });
    await gonder(x, 9);
    assert.equal(await firmada(x), 45);
    assert.deepEqual(await t.don(x, 9), []);
    assert.equal(await t.tamamla(x), 200);
    await t.istasyonaAl(x);
    for (const op of [20, 30]) await t.say(x.k.id, 9, 0, op);
    assert.equal(await t.toplam(x.k.ham), 0);
    assert.equal(await t.urunAdedi(x), 9);
  });

  test('ilk iki operasyon fason: firmadan firmaya aktarımda sorulmaz, parça ikinci firmaya geçer; hurdanın malzemesi düşer', async () => {
    await t.karantinaAc();
    const sonFason = await t.fasonFirmasi();
    const x = await t.isKur({ kontrol: 'eski', fasonEk: { kontrolTuru: 'kaynakta', muayeneSuresiSaat: 1 }, fasonOp: 10, sonFason, stok: '100' });
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET fason_firma_id = $2, makine_id = NULL, istasyon_id = NULL, ayar_suresi_dk = NULL, birim_sure_dk = NULL, termin_gun = 5 WHERE uretim_emri_id = $1 AND op_no = 20', [x.k.id, sonFason]);
    await gonder(x, 9);
    assert.equal(await firmada(x), 45);
    const c = await istek<Cevap>('yonetici', 'POST', '/stok/fason-aktarimi', { isEmriId: x.isEmriId, saglamAdet: 8, hurdaAdet: 1 });
    assert.deepEqual([c.durum, c.govde.uyarilar ?? []], [200, []], JSON.stringify(c.govde));
    const x2: Is = { ...x, firma: sonFason, isEmriId: await t.adimi(x.k.id, 20) };
    assert.deepEqual([await firmada(x), await firmada(x2), await t.toplam(x.k.ham), await t.ayrilan(x)], [0, 40, 95, 0]);
    await t.muayeneOnayla(x, 8, 1);
    await t.gidisYaz(x2, 8);
    assert.equal(await firmada(x2), 40);
    await t.don(x2, 8);
    assert.deepEqual([await firmada(x2), await t.toplam(x.k.ham)], [0, 95]);
  });

  test('malzemesi firmaya geçmeden başlamış iş: ikinci gidiş taşır, dönüşte önce firmadaki düşer, kalanı sorulur', async () => {
    const x = await t.isKur({ fasonOp: 10, stok: '45' });
    await t.gidis(x, 4);
    await gonder(x, 5);
    assert.equal(await firmada(x), 25);
    assert.deepEqual(await t.don(x, 5), []);
    assert.equal(await firmada(x), 0);
    assert.deepEqual((await t.sorulur(x, 4)).map((m) => [m.gereken, m.eksik]), [['20', '0']]);
    await t.don(x, 4, 'dussun');
    assert.equal(await t.tamamla(x), 200);
    await t.bitirKalani(x, 9);
    await t.denkMi(x.k);
    assert.equal(await t.urunAdedi(x), 9);
  });

  test('karantina modelinde dönen karar bekler; malzeme firmadan bir kez düşer', async () => {
    await t.karantinaAc();
    const x = await t.isKur({ kontrol: 'karantina', fasonOp: 10, stok: '45' });
    await gonder(x, 9);
    assert.deepEqual(await t.don(x, 9), []);
    await t.fasonKarari(x, { serbest: 7, red: 2 });
    assert.deepEqual(await t.stokOzeti(x), [['EP-KRN', 10, 'red', 10], ['KABUL', 10, 'serbest', 35]]);
  });

  test('aynı anda iki gidiş aynı malzemeyi iki kez göndermez', async () => {
    const a = await t.isKur({ fasonOp: 10, stok: '45' });
    const b = await t.isKur({ fasonOp: 10, stok: '0' });
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri_bileseni SET malzeme_no = $2 WHERE is_emri_id = $1', [b.isEmriId, a.k.ham]);
    b.k.ham = a.k.ham;
    await o().sahip.sorgu('DELETE FROM stok_rezerve WHERE uretim_emri_id = ANY($1::int[])', [[a.k.id, b.k.id]]);
    const l = await Promise.all([a, b].map((x) => t.gidisYaz(x, 9))) as { durum: number; govde: { uyari?: string } }[];
    assert.deepEqual(l.map((c) => c.durum), [200, 200], JSON.stringify(l.map((c) => c.govde)));
    assert.equal(l.filter((c) => c.govde.uyari !== undefined).length, 1);
    assert.deepEqual([await firmada(a) + await firmada(b), await t.toplam(a.k.ham)], [45, 45]);
    assert.equal((await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_bakiye WHERE malzeme_id = $1 AND miktar < 0', [a.k.ham]))!.n, 0);
  });
});
