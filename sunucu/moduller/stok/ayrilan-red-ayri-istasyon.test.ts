// 5748: parça önceki istasyondan taşınmadan ayrılırsa hatalı lotu işin lotundan açılır; sonuç aynı istasyondakiyle birdir. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import { atlananOrtami, type Ayrilan } from './ayrilan-red-atlanan-ortak.test.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';

const BELIRSIZ = /hangi lottan ayrıldığı yazılmadığı/;
describe('5748 başka istasyonda duran parçanın ayrılması (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const t = atlananOrtami('ayrilan_red_ayri_istasyon'), { atlananBasla: basla, ayir, ayrili, eksiYok, halde, sira, urunToplami } = t;
  const hatalilar = async (e: Emir): Promise<number> =>
    (await t.o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_refakat_partisi WHERE uretim_emri_id = $1 AND hatali_kaydi_id IS NOT NULL', [e.id]))!.n;
  const lotVer = async (e: Emir, miktar: string): Promise<void> => {
    await t.olur(t.istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: t.yer.hm, miktar, konumId: t.yer.depo.konum }] }));
    const parti = (await t.o().vt.tek<{ id: number }>('SELECT max(id)::int AS id FROM stok_parti WHERE malzeme_id = $1', [t.yer.hm]))!.id;
    const { teslim } = await t.olur(t.istek<{ teslim: { id: number; surum: number } }>('yonetici', 'POST', '/stok/teslimler/gonder', {
      malzemeId: t.yer.hm, miktar, statuId: null, partiId: parti, kaynak: { konumId: t.yer.depo.konum }, hedef: { istasyonId: e.ist.id }, uretimEmriId: e.id, kartOnayi: true, not: null, kaynakKimligi: randomUUID() }));
    await t.olur(t.istek('alan', 'POST', `/stok/teslimler/${String(teslim.id)}/teslim-al`, { surum: teslim.surum, alinan: miktar }));
  };

  for (const [ad, olaylar, op20, urun] of [
    ['K1: ret, önceki operasyon sayılmadan', 'a30A1 a1R a20+35 a30+34', [0, 0, 1, 0], 34], ['K2: ret, önceki operasyon sayılınca', 'a30A1 a20+35 a1R a30+34', [0, 0, 1, 0], 34],
    ['K3: atlama yok, ret', 'a20+35 a30A3 a1R a30+32', [0, 0, 3, 0], 32], ['K3: atlama yok, hurda', 'a20+35 a30A3 a1H a30+32', [0, 0, 0, 0], 32], ['K3: atlama yok, yeniden işleme', 'a20+35 a30A3 a1W a30+32', [3, 0, 0, 0], 32],
    ['K3: iki parti sayım', 'a20+10 a30A2 a30+5 a1R a20+25 a30+28', [0, 0, 2, 0], 33],
  ] as const) test(ad, async () => {
    for (const ucuncu of [false, true]) {
      const { p } = await basla(true, [], { ayri: true, ...(ucuncu ? { op30: await t.istasyon('talasli') } : {}) }), iletiler = await sira(p, olaylar);
      assert.deepEqual([await halde(20), await urunToplami(p), await ayrili(p, 20), await hatalilar(p[0]!)], [op20, [urun, 0, 0, 0], 0, 1], ucuncu ? 'üç istasyon' : 'iki istasyon');
      assert.doesNotMatch(iletiler.join(), BELIRSIZ);
      await eksiYok();
    }
  });
  test('K3: karar verilmeden parça serbest değil, karar bekler', async () => {
    const { p } = await basla(true, [], { ayri: true, op30: await t.istasyon('talasli') });
    await sira(p, 'a20+35 a30A3');
    assert.deepEqual(await halde(20), [32, 3, 0, 0]);
  });
  test('K4: işin iki lotu varsa terminal lotu sorar, seçilenden açılır', async () => {
    const { p } = await basla(true, [], { ayri: true }), e = p[0]!;
    await lotVer(e, '5');
    await t.adimaBasla(e, 30);
    const gonder = (ek: object) => t.istek<Ayrilan>('operator', 'POST', `/uretim-emirleri/${String(e.id)}/hatali`, {
      hurdaNedeniKodu: 'ORN-HN', adet: 1, isEmriId: isEmri, sayilmayanNedeni: 'ORN önceki operasyon sayılmadı', ...ek });
    const isEmri = await t.isEmriNo(e.id, 30), c = await gonder({ lotSorulur: true });
    assert.equal(c.durum, 409);
    assert.match(JSON.stringify(c.govde), /lot-secilmeli/);
    assert.equal(await hatalilar(e), 0);
    const lot = (await t.o().vt.tek<{ id: number }>('SELECT min(id)::int AS id FROM stok_refakat_partisi WHERE uretim_emri_id = $1 AND lot_no IS NOT NULL', [e.id]))!.id;
    const kayit = await t.olur(gonder({ refakatPartisiId: lot }));
    assert.equal(await hatalilar(e), 1);
    await t.kararla(kayit, 'red');
    await sira(p, 'a20+35');
    await t.adimaSay(e, 30, 34);
    assert.deepEqual([await halde(20), await urunToplami(p)], [[0, 0, 1, 0], [34, 0, 0, 0]]);
  });
  test('K4: lot sorulamıyorsa hatalı lotu açılmaz; karar verene ve sayana söylenir', async () => {
    const { p } = await basla(true, [], { ayri: true });
    await lotVer(p[0]!, '5');
    await sira(p, 'a30A1 a1R');
    assert.equal(await hatalilar(p[0]!), 0);
    await t.adimaBasla(p[0]!, 20);
    // Ret sayımdan önce de sonra da gelse aynı söz söylenir; sonraki operasyonun sayımı yinelemez.
    const iletiler = [await t.adimaSay(p[0]!, 20, 35) ?? '', await t.adimaSay(p[0]!, 30, 34) ?? ''];
    assert.deepEqual(iletiler.map((x) => BELIRSIZ.test(x)), [true, false]);
    assert.deepEqual([await halde(20), await urunToplami(p)], [[1, 0, 0, 0], [34, 0, 0, 0]]);
    const { p: q } = await basla(true, [], { ayri: true });
    await lotVer(q[0]!, '5');
    assert.match((await sira(q, 'a30A1 a20+35 a1R')).join(), BELIRSIZ);
  });
  // Sıfır bakiye satırı durmaz (stok_bakiye_sifir_degil): biten lotun aday olmamasını tablo sağlar.
  test('K9: işin stoğu bitmiş lotu aday değildir, terminal sormaz', async () => {
    const { p } = await basla(true, [], { ayri: true, op30: await t.istasyon('talasli') }), e = p[0]!;
    await sira(p, 'a20+35');
    await lotVer(e, '5');
    const b = (await t.o().vt.tek<{ parti: number; konum: number }>('SELECT parti_id::int AS parti, konum_id::int AS konum FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id IS NULL AND miktar = 5 ORDER BY parti_id DESC LIMIT 1', [t.yer.hm]))!;
    await t.olur(t.istek('yonetici', 'POST', '/stok/cikis', { malzemeId: t.yer.hm, konumId: b.konum, partiId: b.parti, miktar: '5', cikisNedeni: 'uretime_sarf', uretimEmriId: e.id }));
    await t.adimaBasla(e, 30);
    const kayit = await t.olur(t.istek<Ayrilan>('operator', 'POST', `/uretim-emirleri/${String(e.id)}/hatali`, { hurdaNedeniKodu: 'ORN-HN', adet: 1, isEmriId: await t.isEmriNo(e.id, 30), lotSorulur: true }));
    await t.kararla(kayit, 'red');
    assert.deepEqual([await halde(20), await hatalilar(e)], [[34, 0, 1, 0], 1]);
  });
  test('K8: parça firmadayken ayrılırsa sağlamların lot numarası değişmez; yoldan gelen parça reddedilince kırmızı olur', async () => {
    const lotlar = async (e: Emir): Promise<string[]> => (await t.o().vt.sorgu<{ no: string }>(
      'SELECT lot_no AS no FROM stok_refakat_partisi WHERE uretim_emri_id = $1 AND lot_no IS NOT NULL AND hatali_kaydi_id IS NULL ORDER BY id', [e.id])).map((x) => x.no);
    const { p } = await basla(true, [], { ayri: true, fason: await t.fasonFirma() }), e = p[0]!;
    await t.olur(t.istek('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/is-emirleri/${String(await t.isEmriNo(e.id, 20))}/fason-gidis`, { adet: 10 }));
    const once = await lotlar(e);
    await t.adimaBasla(e, 30);
    await ayir(e, 30, 1);
    assert.deepEqual(await lotlar(e), once);
    const ist = await t.istasyon('talasli'), { p: q } = await basla(true, [], { ayri: true, op30: ist }), y = q[0]!;
    await sira(q, 'a20+35');
    const s = (await t.o().vt.tek<{ konum: number; parti: number }>('SELECT konum_id::int AS konum, parti_id::int AS parti FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id = $2 AND miktar > 0', [t.yer.hm, t.statu.get(20)!]))!;
    const { teslim } = await t.olur(t.istek<{ teslim: { id: number; surum: number } }>('yonetici', 'POST', '/stok/teslimler/gonder', {
      malzemeId: t.yer.hm, miktar: '35', statuId: t.statu.get(20)!, partiId: s.parti, kaynak: { konumId: s.konum }, hedef: { istasyonId: ist.id }, uretimEmriId: y.id, kartOnayi: true, not: null, kaynakKimligi: randomUUID() }));
    await t.adimaBasla(y, 30);
    const kayit = await ayir(y, 30, 1);
    await t.olur(t.istek('alan', 'POST', `/stok/teslimler/${String(teslim.id)}/teslim-al`, { surum: teslim.surum, alinan: '35' }));
    await t.kararla(kayit, 'red');
    assert.deepEqual(await halde(20), [34, 0, 1, 0]);
  });
  test('K5: bölünmüş işte partinin kendi lotundan açılır', async () => {
    const { p } = await basla(true, [15, 20], { ayri: true });
    await sira(p, 'a30A1 b30A1 a1R a20+15 b20+20 a30+14 b1R b30+19');
    assert.deepEqual([await halde(20), await urunToplami(p), await hatalilar(p[0]!), await hatalilar(p[1]!)], [[0, 0, 2, 0], [33, 0, 0, 0], 1, 1]);
    await eksiYok();
  });
  test('K6: ayırma geri alınınca parça ayrıldığı istasyonda serbest kalır', async () => {
    const { p } = await basla(true, [], { ayri: true, op30: await t.istasyon('talasli') }), e = p[0]!;
    await sira(p, 'a20+35');
    const nerede = (): Promise<unknown[]> => t.o().vt.sorgu('SELECT konum_id AS konum, kalite_durumu AS kalite, sum(miktar)::float AS miktar FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id = $2 AND miktar <> 0 GROUP BY 1, 2', [t.yer.hm, t.statu.get(20)!]);
    const once = await nerede();
    await t.adimaBasla(e, 30);
    const a = await ayir(e, 30, 2);
    assert.deepEqual(await halde(20), [33, 2, 0, 0]);
    await t.olur(t.istek('operator', 'POST', `/uretim-emirleri/${String(e.id)}/hatali-kayitlari/${String(a.kayitId)}/iptal`, { gerekce: 'ORN yanlış girildi' }));
    assert.deepEqual(await nerede(), once);
  });
  test('K7: akış kapalıyken hatalı lotu açılmaz, sonuç aynıdır', async () => {
    const { p } = await basla(false, [], { ayri: true });
    await sira(p, 'a30A1 a1R a20+35 a30+34');
    assert.deepEqual([await halde(20), await urunToplami(p), await hatalilar(p[0]!)], [[0, 0, 1, 0], [34, 0, 0, 0], 0]);
  });
});
