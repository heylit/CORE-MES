import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { ilkAdimOrtami } from './fason-ilk-adim-ortak.test.ts';

// 5459: ilk operasyonu fason işin malzemesi gönderimle depodan firmaya geçer; bu bir vermedir, müşterinin malı başkasının işiyle gitmez.
describe('ilk operasyonu fason iş: müşterinin malı gönderimin öteki yollarında', { timeout: 240_000 }, () => {
  const t = ilkAdimOrtami('stok_fason_ilk_adim_musteri_ek');
  type Is = Awaited<ReturnType<typeof t.isKur>>;
  let sira = 0;
  const firma = async (): Promise<number> => (await t.o().sahip.tek<{ id: number }>(
    "INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ($1, 'musteri', $2) RETURNING id", [`ORN Müşteri ${String(sira += 1)}`, t.yonetici()]))!.id;
  const musterinin = async (malzemeId: number, sahip: number): Promise<void> => {
    await t.o().sahip.sorgu(
      `UPDATE malzeme_katalog_karti SET sahip_firma_id = $2, kayit = jsonb_set(kayit, '{g}', COALESCE(kayit -> 'g', '{}'::jsonb) || '{"tedarik": ["Müşteri malzemesi"]}'::jsonb) WHERE no = $1`, [malzemeId, sahip]);
  };
  const isAc = async (musteri: number, g: Parameters<typeof t.isKur>[0] = {}): Promise<{ x: Is; raf: number }> => {
    const x = await t.isKur({ fasonOp: 10, stok: '0', ...g });
    const proje = (await t.o().sahip.tek<{ id: number }>('INSERT INTO projeler_proje (kod, ad, firma_id, olusturan_id) VALUES ($1, $1, $2, $3) RETURNING id', [`ORN.FM${String(sira += 1)}`, musteri, t.yonetici()]))!.id;
    await t.o().sahip.sorgu('UPDATE uretim_emri SET proje_id = $2, siparis_satiri_id = NULL WHERE id = $1', [x.k.id, proje]);
    const raf = await t.konumAc(`ORN-RAF-${String(sira)}`, 'raf_gozu');
    await t.koy(x.k.ham, raf, '45');
    return { x, raf };
  };
  const durum = async (x: Is) => [await t.ozetle(x, x.k.ham), await t.ozetle(x, x.k.ikinci), await t.ayrilan(x), await t.ayrilan(x, x.k.ikinci),
    (await t.o().sahip.tek<{ n: number }>("SELECT count(*)::int AS n FROM uretim_emirleri_fason_hareketi WHERE is_emri_id = $1", [x.isEmriId]))!.n];
  const gonder = async (x: Is) => await t.gidisYaz(x, 9) as { durum: number; govde: { mesaj?: string; uyari?: string } };


  const duzelt = async (x: Is, dogruAdet: number) => {
    const h = (await t.o().sahip.tek<{ id: number }>("SELECT id FROM uretim_emirleri_fason_hareketi WHERE is_emri_id = $1 AND yon = 'gidis' AND ters_hareket_id IS NULL ORDER BY id DESC LIMIT 1", [x.isEmriId]))!.id;
    return await t.istek('yonetici', 'POST', `/adimli-emirler/${x.k.id}/is-emirleri/${x.isEmriId}/fason-gidis/${h}/duzelt`, { dogruAdet, gerekce: 'Deneme düzeltme' }) as { durum: number; govde: { mesaj?: string } };
  };
  test('kart gidişten sonra başka müşteriye yazılırsa ikinci gönderim reddedilir, azaltma yazılır', async () => {
    const [a, b] = [await firma(), await firma()];
    const { x } = await isAc(b);
    await musterinin(x.k.ham, b);
    assert.equal((await t.gidisYaz(x, 4)).durum, 200);
    await musterinin(x.k.ham, a);
    const once = await durum(x);
    const c = await t.gidisYaz(x, 5) as { durum: number; govde: { mesaj?: string } };
    assert.equal(c.durum, 409, JSON.stringify(c.govde));
    assert.deepEqual(await durum(x), once);
    const d = await duzelt(x, 2);
    assert.equal(d.durum, 200, JSON.stringify(d.govde));
    assert.equal(await t.ayrilan(x), 10);
  });
  test('hepsi elle verilmişse gider; bir kısmı depodansa reddedilir', async () => {
    const [a, b] = [await firma(), await firma()];
    for (const [verilen, beklenen] of [['18', 200], ['8', 409]] as const) {
      const { x, raf } = await isAc(b, { ikinciOp: 10 });
      await t.koy(x.k.ikinci, raf, '18');
      await t.verildi({ ...x.k, ham: x.k.ikinci }, verilen);
      await musterinin(x.k.ikinci, a);
      const once = await durum(x);
      const c = await gonder(x);
      assert.equal(c.durum, beklenen, JSON.stringify(c.govde).slice(0, 300));
      if (beklenen === 409) assert.deepEqual(await durum(x), once);
    }
  });
  test('aynı anda: kartın sahibi değişirken gönderim kilitlenmez', async () => {
    const [a, b] = [await firma(), await firma()];
    for (let i = 0; i < 6; i += 1) {
      const { x } = await isAc(b, { ikinciOp: 10 });
      const y = await Promise.all([gonder(x), t.o().sahip.tx(async (s) => { await s.sorgu('SELECT no FROM malzeme_katalog_karti WHERE no = $1 FOR UPDATE', [x.k.ham]); await new Promise((r) => { setTimeout(r, i * 15); }); await s.sorgu('UPDATE malzeme_katalog_karti SET sahip_firma_id = $2 WHERE no = $1', [x.k.ham, a]); })]);
      assert.ok([200, 409].includes(y[0].durum), JSON.stringify(y[0].govde).slice(0, 300));
    }
  });
  test('kısmi fason kolu: başka müşterinin malı kolda da reddedilir, kendi müşterisininki gider', async () => {
    const [a, b] = [await firma(), await firma()];
    const { x } = await isAc(b, { fasonOp: 30 });
    const surum = (await t.o().sahip.tek<{ s: number }>('SELECT surum AS s FROM uretim_emri WHERE id = $1', [x.k.id]))!.s;
    const k = await t.istek('yonetici', 'POST', `/adimli-emirler/${String(x.k.id)}/is-emirleri/${String(await t.adimi(x.k.id, 10))}/kismi-fason`, { adet: 4, firmaId: x.firma, surum });
    assert.equal(k.durum, 200, JSON.stringify(k.govde));
    const kol = (await t.o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emri WHERE ust_emir_id = $1', [x.k.id]))!.id;
    const kx: Is = { ...x, isEmriId: await t.adimi(kol, 10) };
    await musterinin(x.k.ham, a);
    const c = await t.gidisYaz(kx, 4);
    assert.equal(c.durum, 409, JSON.stringify(c.govde));
    await musterinin(x.k.ham, b);
    const d = await t.gidisYaz(kx, 4);
    assert.equal(d.durum, 200, JSON.stringify(d.govde));
  });
  test('doğrudan fasona sevk: başka müşterinin malı ikinci operasyona gidemez, kabul yazılmaz; sahipsiz mal gider', async () => {
    const [a, b] = [await firma(), await firma()];
    await t.karantinaAc();
    const son = await t.fasonFirmasi();
    const { x } = await isAc(b, { fasonOp: 10, sonFason: son, adimlar: [{ op: 10 }, { op: 20, ham: '5' }, { op: 30 }] });
    await t.o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET fason_firma_id = $2, makine_id = NULL, istasyon_id = NULL, ayar_suresi_dk = NULL, birim_sure_dk = NULL, termin_gun = 5 WHERE uretim_emri_id = $1 AND op_no = 20', [x.k.id, son]);
    assert.equal((await t.gidisYaz(x, 9)).durum, 200);
    await musterinin(x.k.ham, a);
    const once = [await durum(x), await t.donen(x)];
    const sevkli = { fasonIsi: { isEmriId: x.isEmriId, dogrudanSevk: true } };
    const c = await t.donus(x, 9, sevkli);
    assert.equal(c.durum, 409, JSON.stringify(c.govde));
    assert.deepEqual([await durum(x), await t.donen(x)], once);
    await t.o().sahip.sorgu("UPDATE malzeme_katalog_karti SET sahip_firma_id = NULL, kayit = jsonb_set(kayit, '{g}', '{}') WHERE no = $1", [x.k.ham]);
    const d = await t.donus(x, 9, sevkli);
    assert.equal(d.durum, 200, JSON.stringify(d.govde));
  });
});
