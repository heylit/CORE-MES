// 5551: alt parçanın sınırları: lot bağı, yoldaki ve kırmızı parça, ara operasyon, satın alınmışla karışık lot, başka işe veriş, bitişin geri alınması. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import { emirBitir } from '../uretim-emirleri/disari.ts';
import { type Cift, altParcaOrtami } from './alt-parca-ortak.test.ts';

describe('5551 alt parçanın sınırları (gerçek PostgreSQL)', { timeout: 280_000 }, () => {
  const t = altParcaOrtami('alt_parca_sinir');
  const { basla, hal, halde, kur, say, ustLotlari, ver } = t;
  const altUrunu = (c: Cift, adet: number): Promise<string | null> => t.adimaSay(c.alt.is, 20, adet);
  // Alt lotun üst işin lotlarına net tüketimi.
  const soy = async (c: Cift): Promise<number> => (await t.sql<{ m: number }>(`SELECT COALESCE(sum(s.miktar), 0)::float AS m FROM stok_uretim_lotu_soyu s
    JOIN stok_parti p ON p.refakat_partisi_id = s.ust_refakat_partisi_id JOIN stok_refakat_partisi r ON r.id = s.alt_refakat_partisi_id WHERE s.tur = 'tuketim' AND p.id = $1 AND r.uretim_emri_id = $2`, [c.alt.parti, c.ust.is.id]))[0]!.m;
  // Alt işi de lot akışında olan çift: hammaddesi depodan iş adına verilmiş, ürünü lotludur.
  const lotluKur = async (ayniYer = false): Promise<Cift> => {
    await t.ayarla('stok.uretim-lotu-akisi', true);
    const ham = await t.kart('hammadde'), alt = await t.altAc(6, ham, undefined, false);
    await t.olur(t.istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: ham, miktar: '6', konumId: t.yer.depo.konum }] }));
    const p = (await t.sql<{ p: number }>('SELECT max(id)::int AS p FROM stok_parti WHERE malzeme_id = $1', [ham]))[0]!.p;
    await t.yolla(ham, p, t.yer.depo.konum, alt.ist.konum, 6, alt.id);
    for (const op of [10, 20]) await t.adimaBasla(alt, op);
    const urun = await t.ekle('SELECT malzeme_no::int AS id FROM uretim_emri WHERE id = $1', [alt.id]), ust = await t.ustAc(urun, 6, ayniYer ? { yer: alt.ist } : {});
    await t.bagla(alt, ust);
    await t.altSay(alt, 6);
    return { alt: await t.altPartisi(alt), ust };
  };
  test('adsız gelen parça sayımda üst lota geçince iki lot tüketimle bağlanır', async () => {
    const c = await lotluKur();
    await t.akisaAl(c.ust);
    await ver(c, 6, { adsiz: true });
    await basla(c.ust);
    await say(c.ust, 4);
    assert.equal(await soy(c), 4);
  });
  test('alt işe dönen parça lot bağından da düşer', async () => {
    const c = await lotluKur(true);
    await ver(c);
    assert.equal(await soy(c), 6);
    await altUrunu(c, -2);
    assert.equal(await soy(c), 4);
  });
  test('yola çıkmış, teslim alınmamış parça alt işe dönmez', async () => {
    const c = await kur(true, { ayniYer: true });
    await ver(c);
    const parti = (await ustLotlari(c))[0]!.parti;
    const { teslim } = await t.olur(t.istek<{ teslim: { id: number; surum: number } }>('yonetici', 'POST', '/stok/teslimler/gonder', { malzemeId: c.alt.urun, miktar: '6', statuId: null, partiId: parti, kaynak: { konumId: c.ust.yer.konum }, hedef: { konumId: t.yer.depo.konum }, uretimEmriId: null, kartOnayi: true, not: null, kaynakKimligi: randomUUID() }));
    await assert.rejects(altUrunu(c, -2), /altına düşürülemez/);
    await t.olur(t.istek('yonetici', 'POST', `/stok/teslimler/${String(teslim.id)}/teslim-al`, { surum: teslim.surum, alinan: '6' }));
    await halde(c, { ust: 6, ayrilan: 6 });
  });
  test('alt işin kendi hammaddesi, aynı hammaddeyi isteyen üst işin girdisi değildir', async () => {
    const ham = await t.kart('hammadde');
    await t.ayarla('stok.uretim-lotu-akisi', true);
    const alt = await t.altAc(6, ham);
    await t.olur(t.istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: ham, miktar: '6', konumId: t.yer.depo.konum }] }));
    const p = (await t.sql<{ p: number }>('SELECT max(id)::int AS p FROM stok_parti WHERE malzeme_id = $1', [ham]))[0]!.p;
    await t.yolla(ham, p, t.yer.depo.konum, alt.ist.konum, 6, alt.id);
    const ust = await t.ustAc(ham, 6, { yer: alt.ist });
    await t.bagla(alt, ust);
    await basla(ust);
    // Sayımın kendisi eksiye uyarabilir; ölçülen, alt işin hammaddesine dokunulmamasıdır.
    await say(ust, 2).catch(() => undefined);
    const kalan = (await t.sql<{ m: number }>("SELECT COALESCE(sum(b.miktar), 0)::float AS m FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id WHERE b.malzeme_id = $1 AND p.uretim_emri_id = $2 AND b.statu_id IS NULL", [ham, alt.id]))[0]!.m;
    assert.equal(kalan, 6, 'alt işin hammaddesi yerinde');
  });
  test('üst lotun hepsi kırmızıyken azaltma aynı iletiyle durur', async () => {
    const c = await kur(true, { ayniYer: true });
    await ver(c);
    await t.ac('ORN-AS-1', { lot: (await ustLotlari(c))[0]!.no });
    const once = await hal(c);
    await assert.rejects(altUrunu(c, -2), /altına düşürülemez/);
    assert.deepEqual(await hal(c), once);
  });
  test('alt işin ara operasyonu azalınca üst işteki bitmiş parçaya dokunulmaz', async () => {
    const c = await kur(true, { ayniYer: true });
    await t.adimaSay(c.alt.is, 10, 2);
    await ver(c);
    await t.adimaSay(c.alt.is, 10, -2);
    await halde(c, { ust: 6, ayrilan: 6 });
  });
  test('mamul türündeki alt parça üst işin lotundayken başka işe sorularak verilir ve o işin lotu olur (5594)', async () => {
    const c = await kur(true), baska = await t.ustAc(c.alt.urun, 6);
    await ver(c);
    const parti = (await ustLotlari(c))[0]!.parti;
    await t.yolla(c.alt.urun, parti, c.ust.yer.konum, t.yer.depo.konum, 6, null);
    const gonder = (onay: object) => t.istek<{ mesaj?: string; teslim: { id: number; surum: number; partiId: number } }>('yonetici', 'POST', '/stok/teslimler/gonder', { malzemeId: c.alt.urun, miktar: '6', statuId: null, partiId: parti,
      kaynak: { konumId: t.yer.depo.konum }, hedef: { konumId: baska.yer.konum }, uretimEmriId: baska.is.id, kartOnayi: true, not: null, kaynakKimligi: randomUUID(), ...onay });
    const sorulan = await gonder({});
    assert.equal(sorulan.durum, 409, JSON.stringify(sorulan.govde));
    assert.match(sorulan.govde.mesaj ?? '', /o iş eksik kalır/);
    const { teslim } = await t.olur(gonder({ baskaIsOnayi: [{ uretimEmriId: c.ust.is.id, miktar: '6' }] }));
    await t.olur(t.istek('yonetici', 'POST', `/stok/teslimler/${String(teslim.id)}/teslim-al`, { surum: teslim.surum, alinan: '6' }));
    assert.deepEqual(await t.sql(`SELECT r.uretim_emri_id::int AS is, sum(b.miktar)::float8 AS m, count(DISTINCT r.id)::int AS lot FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id
      WHERE b.malzeme_id = $1 AND b.miktar <> 0 GROUP BY 1`, [c.alt.urun]), [{ is: baska.is.id, m: 6, lot: 1 }]);
    await t.basla(baska); await t.say(baska, 6);
    await t.defter();
  });
  // Üst işin lotunda 3 satın alınmış ve alt işten 2 parça karışıktır; alt işin öteki 4 parçası depodadır.
  const karisik = async (): Promise<Cift> => {
    const c = await kur(true, { ayniYer: true, altTur: 'yarimamul' });
    await t.yolla(c.alt.urun, c.alt.parti, c.alt.konum, t.yer.depo.konum, 4, null);
    await t.olur(t.istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: c.alt.urun, miktar: '3', konumId: t.yer.depo.konum }] }));
    const p = (await t.sql<{ p: number }>('SELECT max(id)::int AS p FROM stok_parti WHERE malzeme_id = $1', [c.alt.urun]))[0]!.p;
    await t.yolla(c.alt.urun, p, t.yer.depo.konum, c.ust.yer.konum, 3, c.ust.is.id);
    await basla(c.ust);
    await say(c.ust, 5);
    await say(c.ust, -5);
    return c;
  };
  test('azaltma üst lottaki satın alınmış parçayı almaz', async () => {
    const c = await karisik(), once = await hal(c);
    assert.equal(once.ust, 5);
    await assert.rejects(altUrunu(c, -3), /altına düşürülemez/);
    assert.deepEqual(await hal(c), once);
  });
  test('bir kez dönmüş parça ikinci azaltmada yeniden sayılmaz', async () => {
    const c = await karisik();
    await altUrunu(c, -1);
    assert.equal((await hal(c)).ust, 4);
    await assert.rejects(altUrunu(c, -2), /altına düşürülemez/);
    assert.equal((await hal(c)).ust, 4);
  });
  for (const lotlu of [true, false]) {
    test(`üst operasyon eksikle bitirilip bitişi geri alınınca parça korunur, sayım sürer (lot akışı ${lotlu ? 'açık' : 'kapalı'})`, async () => {
      const c = await kur(lotlu, { ayniYer: true });
      await ver(c);
      await basla(c.ust);
      await say(c.ust, 4);
      const operator = await t.kisi('operator'), is = c.ust.is.id, isEmri = await t.isEmriNo(is, 10);
      await t.tx((db) => emirBitir(db, operator, is, undefined, undefined, isEmri));
      const once = await hal(c);
      await t.olur(t.istek('yonetici', 'POST', `/adimli-emirler/${String(is)}/is-emirleri/${String(isEmri)}/bitisi-geri-al`, { neden: 'ORN neden', surum: await t.surumu(is) }));
      assert.deepEqual(await hal(c), once);
      await t.adimaBasla(c.ust.is, 10).catch(() => undefined);
      await say(c.ust, 2);
      await halde(c, { islenen: 6 });
      await say(c.ust, -6);
      await halde(c, { ...(lotlu ? { ust: 6 } : { alt: 6 }), ayrilan: 6 });
    });
  }
});
