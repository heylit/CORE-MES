import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { before, describe, test } from 'node:test';
import type { GoturulecekCevabi, MalzemeIstegiCevabi, SepetCevabi, SepetTeslimEtCevabi, TeslimLotlariCevabi, ToplamaAyrintiCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { Dizi } from './elle-payi-ortak.test.ts';
import { hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';
import { type Cevap, kendiLotuYollari } from './kendi-lotu-ortak.test.ts';
import { kaliteDegistir } from './servis/hareket.ts';
import { lotSonAdimlari } from './servis/uretim-lotu.ts';
import { sayimLotuSoyu } from './sorgular.ts';

// 5594 kural 3: kapanmış işin depoda kalan ham maddesi başka işe sorusuz verilir. Y numaraları kabul maddeleridir. Veriler uydurmadır.
type Mesajli<T> = T & { mesaj?: string };
const YOLLAR = ['teslim', 'kart', 'istek', 'istek-kart', 'araba', 'araba-kart', 'kisi', 'okut', 'liste', 'karta-donustur'] as const;
type Yol = typeof YOLLAR[number];

describe('stok: kapanmış işin depodaki lotu (gerçek PostgreSQL)', { timeout: 600_000 }, () => {
  const t = hataliElleOrtami('stok_kapali_lot', { lotlu: true });
  const { s, goz, gonder, bekleyenIs, dagit, ayrilan, yanlisAyir, partisi, oldu, teslimAl, depoda, kabul, eksi, firma, musterisi, musteriLotuDepoda } = kendiLotuYollari(t);
  before(() => t.kisiEkle('depocu', 'depo'));

  const kapat = (e: number) => s().sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [e]);
  const yenidenAc = (e: number) => s().sorgu("UPDATE uretim_emri SET durum = CASE WHEN baslama IS NULL THEN 'planli' ELSE 'basladi' END, iptal = NULL WHERE id = $1", [e]);
  // A'nın 45'i depoda, A kapandı; B aynı malzemeyi bekliyor.
  const kurulum = async (miktar = '45', acik = false): Promise<{ a: Dizi; b: Dizi }> => {
    const a = await depoda(miktar);
    if (!acik) await kapat(a.id);
    return { a, b: await bekleyenIs(a.ham) };
  };
  const istasyonu = async (konum: number): Promise<number> => (await s().tek<{ id: number }>('SELECT istasyon_id AS id FROM stok_konum WHERE id = $1', [konum]))!.id;
  const lotlari = (m: number) => s().sorgu<{ id: number; no: string; is: number; parti: number; tedarik: string | null; rota: number; adet: number | null; m: number; birlesti: boolean }>(
    `SELECT r.id, r.lot_no AS no, r.uretim_emri_id AS is, p.id::int AS parti, r.parti_id::text AS tedarik, r.rota_revizyonu_id AS rota, r.adet, r.birlestigi_refakat_partisi_id IS NOT NULL AS birlesti,
            COALESCE((SELECT sum(b.miktar) FROM stok_bakiye b WHERE b.parti_id = p.id), 0)::float8 AS m
       FROM stok_refakat_partisi r JOIN stok_parti p ON p.refakat_partisi_id = r.id AND p.malzeme_id = r.malzeme_id WHERE r.malzeme_id = $1 AND r.lot_no IS NOT NULL ORDER BY r.id`, [m]);
  const isinkiler = async (m: number, e: number): Promise<number[]> => (await lotlari(m)).filter((l) => l.is === e).map((l) => l.m);
  const kart = async (a: Dizi): Promise<number> => (await lotlari(a.ham)).find((l) => l.is === a.id)!.id;
  const soy = (m: number) => s().sorgu<{ ust: number; alt: number; tur: string; m: number }>(
    `SELECT y.ust_refakat_partisi_id AS ust, y.alt_refakat_partisi_id AS alt, y.tur, y.miktar::float8 AS m FROM stok_uretim_lotu_soyu y JOIN stok_refakat_partisi r ON r.id = y.ust_refakat_partisi_id
      WHERE r.malzeme_id = $1 AND y.tur <> 'tuketim' ORDER BY y.id`, [m]);
  const iste = async (b: Dizi, miktar: string, istasyonlu = true): Promise<MalzemeIstegiCevabi['istek']> => {
    const c = await t.istek<Mesajli<MalzemeIstegiCevabi>>('operator', 'POST', '/stok/malzeme-istekleri/ac',
      { malzemeId: b.ham, miktar, istasyonId: istasyonlu ? await istasyonu(b.konum) : null, uretimEmriId: b.id, not: null, kaynakKimligi: randomUUID() });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde.istek;
  };
  const listeAc = async (b: Dizi, miktar: string): Promise<ToplamaAyrintiCevabi> => {
    const hedef = (await s().tek<{ id: number }>("SELECT id FROM stok_konum WHERE tur = 'kabul' LIMIT 1"))!.id;
    const c = await t.istek<Mesajli<ToplamaAyrintiCevabi>>('yonetici', 'POST', '/stok/toplamalar', { ad: 'ORN hazırlık', kalemler: [], istekIdler: [(await iste(b, miktar)).id], hedef: { konumId: hedef } });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde;
  };
  // Malzeme B'ye verilir; dönen: komutun durumu ve iletisi.
  const ver = async (yol: Yol, a: Dizi, b: Dizi, miktar: string): Promise<{ durum: number; mesaj: string }> => {
    const [konumId, istasyonId] = [await goz(), await istasyonu(b.konum)];
    const partiId = await partisi(a.ham, konumId, a.id);
    const cevir = (c: { durum: number; govde: { mesaj?: string } }) => ({ durum: c.durum, mesaj: c.govde.mesaj ?? '' });
    const teslim = async (g: object): Promise<Cevap> => t.istek<Cevap['govde']>('yonetici', 'POST', '/stok/teslimler/gonder',
      { malzemeId: a.ham, miktar, statuId: null, kaynak: { konumId }, hedef: { istasyonId }, kartOnayi: true, birak: false, not: null, kaynakKimligi: randomUUID(), ...g });
    if (yol === 'teslim') return cevir(await teslim({ partiId, uretimEmriId: b.id }));
    if (yol === 'kart') return cevir(await teslim({ refakatPartisiId: await kart(a), uretimEmriId: b.id }));
    if (yol === 'istek') return cevir(await teslim({ partiId, istekId: (await iste(b, miktar)).id }));
    if (yol === 'istek-kart') return cevir(await teslim({ refakatPartisiId: await kart(a), istekId: (await iste(b, miktar)).id }));
    if (yol === 'araba' || yol === 'araba-kart' || yol === 'karta-donustur') {
      const istekId = yol === 'karta-donustur' ? undefined : (await iste(b, miktar)).id;
      const c = await t.istek<Mesajli<SepetCevabi>>('yonetici', 'POST', '/stok/sepet/satir-ekle',
        { malzemeId: a.ham, kaynakKonumId: konumId, partiId, miktar, ...(istekId === undefined ? {} : { istekId }), ...(yol === 'araba-kart' ? { refakatPartisiId: await kart(a) } : {}) });
      if (c.durum !== 200) return cevir(c);
      const satirId = c.govde.satirlar.find((x) => x.malzemeId === a.ham)!.id;
      if (yol === 'karta-donustur') {
        const d = await t.istek<{ mesaj?: string }>('yonetici', 'POST', '/stok/refakat-partileri/ac', { uretimEmriId: b.id, sepetSatirId: satirId });
        if (d.durum !== 200) return cevir(d);
      }
      const g = await t.istek<Mesajli<SepetTeslimEtCevabi>>('yonetici', 'POST', '/stok/sepet/gonder', { satirlar: [{ satirId, hedef: { istasyonId } }], kaynakKimligi: randomUUID() });
      if (g.durum !== 200) return cevir(g);
      return g.govde.kalanlar.length === 0 ? { durum: 200, mesaj: '' } : { durum: 400, mesaj: g.govde.kalanlar[0]!.neden };
    }
    if (yol === 'kisi') {
      const i = await iste(b, miktar, false);
      return cevir(await t.istek<{ mesaj?: string }>('yonetici', 'POST', `/stok/malzeme-istekleri/${i.id}/teslim-et`, { surum: i.surum, karsilanan: miktar, kaynakKonumId: konumId, partiId, istasyonId }));
    }
    if (yol === 'okut') {
      // Okutarak alma istasyondandır: lot tipi depo olan istasyonda durur.
      const depoIst = (await t.kur({ stok: '0' })).konum;
      await s().sorgu("UPDATE istasyon SET tip = 'depo' WHERE id = $1", [await istasyonu(depoIst)]);
      await s().sorgu('UPDATE stok_bakiye SET konum_id = $2 WHERE parti_id = $1', [partiId, depoIst]);
      const kod = `LOT:${(await s().tek<{ n: string }>('SELECT lot_no AS n FROM stok_parti WHERE id = $1', [partiId]))!.n}`;
      const yerKodu = (await s().tek<{ k: string }>('SELECT kod AS k FROM stok_konum WHERE id = $1', [depoIst]))!.k;
      return cevir(await t.istek<{ mesaj?: string }>('yonetici', 'POST', '/stok/teslim-kutusu/okutarak-al', { kod, yerKodu, istasyonId, partiId, statuId: null, miktar, uretimEmriId: b.id, kaynakKimligi: randomUUID() }));
    }
    const l = await listeAc(b, miktar);
    if (l.adimlar.length === 0) return { durum: 409, mesaj: 'Listede malzeme yok.' };
    let surum = l.toplama.surum;
    for (const x of l.adimlar) {
      const c = await t.istek<Mesajli<ToplamaAyrintiCevabi>>('yonetici', 'POST', `/stok/toplamalar/${l.toplama.id}/adimlar/${x.id}/topla`, { surum });
      if (c.durum !== 200) return cevir(c);
      surum = c.govde.toplama.surum;
    }
    return cevir(await t.istek<{ mesaj?: string }>('yonetici', 'POST', `/stok/toplamalar/${l.toplama.id}/kapat`, { surum, durum: 'bitti' }));
  };

  for (const yol of YOLLAR) {
    test(`Y12, Y14, Y17: ${yol}: bitmiş işin lotu sorusuz verilir, verilen kısım yeni işin lotudur`, async () => {
      for (const [miktar, kalan] of [['45', 0], ['20', 25]] as const) {
        const { a, b } = await kurulum();
        await dagit(a.ham);
        assert.deepEqual(await ayrilan(a.ham, b.id), [45], 'kapanmış işin lotu korunmaz');
        const c = await ver(yol, a, b, miktar);
        assert.equal(c.durum, 200, `${miktar}: ${c.mesaj}`);
        const [eski, yeni, ...baska] = await lotlari(a.ham);
        assert.deepEqual([eski!.is, eski!.m, eski!.birlesti, yeni!.is, yeni!.m, baska], [a.id, kalan, false, b.id, Number(miktar), []]);
        const bRota = (await s().tek<{ r: number }>('SELECT kaynak_rota_revizyonu_id AS r FROM uretim_emri WHERE id = $1', [b.id]))!.r;
        assert.deepEqual([yeni!.tedarik, yeni!.rota, yeni!.adet], [eski!.tedarik, bRota, Number(miktar) / 5]);
        assert.notEqual(yeni!.tedarik, null);
        assert.deepEqual(await soy(a.ham), [{ ust: eski!.id, alt: yeni!.id, tur: 'devir', m: Number(miktar) }]);
        assert.deepEqual([await ayrilan(a.ham, b.id), await t.toplam(a.ham), await eksi(a.ham)], [[45 - Number(miktar)], 45, 0]);
      }
    });
  }
  test('Y13, Y18: iş sürüyorken lotu hiçbir yoldan başkasına gitmez, hazırlık listesine de girmez', async () => {
    for (const yol of YOLLAR) {
      const { a, b } = await kurulum('45', true);
      const c = await ver(yol, a, b, '45');
      assert.ok([400, 409].includes(c.durum), `${yol}: ${JSON.stringify(c)}`);
      assert.deepEqual([await isinkiler(a.ham, a.id), await isinkiler(a.ham, b.id)], [[45], []], yol);
    }
  });
  test('Y18: liste bitmiş işin lotunu gösterir; elle toplanan malzemede lot yine atlanır', async () => {
    const { a, b } = await kurulum();
    const l = await listeAc(b, '45');
    assert.deepEqual(l.adimlar.map((x) => [x.partiId, x.miktar]), [[await partisi(a.ham, await goz(), a.id), '45']]);
    const elle = await t.istek<ToplamaAyrintiCevabi>('yonetici', 'POST', '/stok/toplamalar', { ad: 'ORN elle', kalemler: [{ malzemeId: a.ham, miktar: '45' }] });
    assert.deepEqual([elle.durum, elle.govde.adimlar], [200, []]);
  });
  test('Teslim penceresi, araba önerisi ve parti seçilmeden gönderim bitmiş işin lotunu yalnız açık işe verir', async () => {
    for (const acik of [false, true]) {
      const { a, b } = await kurulum('45', acik);
      const partiId = await partisi(a.ham, await goz(), a.id);
      const pencere = async (is?: number): Promise<(number | null)[]> => {
        const c = await t.istek<TeslimLotlariCevabi>('yonetici', 'GET', `/stok/malzemeler/${a.ham}/teslim-lotlari?miktar=45${is === undefined ? '' : `&uretimEmriId=${is}`}`);
        assert.equal(c.durum, 200, JSON.stringify(c.govde));
        return c.govde.lotlar.map((l) => l.partiId);
      };
      const verilir = acik ? [] : [partiId];
      assert.deepEqual([await pencere(b.id), await pencere(), await pencere(a.id)], [verilir, [], [partiId]], `açık: ${acik}`);
      const i = await iste(b, '45');
      const bekleyen = await t.istek<GoturulecekCevabi>('yonetici', 'GET', '/stok/goturulecekler');
      assert.equal(bekleyen.durum, 200, JSON.stringify(bekleyen.govde));
      assert.deepEqual(bekleyen.govde.istekler.find((x) => x.id === i.id)!.oneriler.map((x) => x.partiId), verilir, `açık: ${acik}`);
      // Aynı gözde bir de lotu başka malzeme: parti seçilmeyince miktar ikisine bölünür.
      await kabul(a.ham, '10');
      await s().sorgu('DELETE FROM stok_rezerve WHERE malzeme_id = $1', [a.ham]);
      const c = await t.istek<Cevap['govde']>('yonetici', 'POST', '/stok/teslimler/gonder', { malzemeId: a.ham, miktar: '50', statuId: null, kaynak: { konumId: await goz() }, hedef: { istasyonId: await istasyonu(b.konum) },
        uretimEmriId: b.id, kartOnayi: true, birak: false, not: null, kaynakKimligi: randomUUID() });
      assert.equal(c.durum, acik ? 400 : 200, JSON.stringify(c.govde));
      assert.deepEqual([(await isinkiler(a.ham, a.id)).reduce((x, y) => x + y, 0), (await isinkiler(a.ham, b.id)).reduce((x, y) => x + y, 0)], acik ? [45, 0] : [0, 50], `açık: ${acik}`);
    }
  });
  test('Bölünen işin kollarından biri sürüyorsa iş kapanmamıştır', async () => {
    const a = await depoda();
    const kol = await t.kolAyir(a.id, 1, 4);
    const b = await bekleyenIs(a.ham);
    await kapat(a.id);
    assert.notEqual((await ver('teslim', a, b, '45')).durum, 200);
    await kapat(kol);
    const c = await ver('teslim', a, b, '45');
    assert.equal(c.durum, 200, c.mesaj);
  });
  test('Kapanmış kolun kendi lotu, ana iş sürerken başkasına verilmez', async () => {
    const a = await depoda();
    const kol: Dizi = { ...a, id: await t.kolAyir(a.id, 1, 4) };
    await kabul(a.ham, '60');
    await teslimAl(await gonder(kol, { kaynak: await goz(), hedef: a.konum, miktar: '45' }), '45');
    oldu(await gonder(kol, { kaynak: a.konum, hedef: await goz(), miktar: '45', lotSahibi: kol.id }));
    const b = await bekleyenIs(a.ham);
    await kapat(kol.id);
    for (const yol of ['teslim', 'kart', 'istek', 'araba'] as const) assert.notEqual((await ver(yol, kol, b, '45')).durum, 200, yol);
    assert.deepEqual([await isinkiler(a.ham, kol.id), await isinkiler(a.ham, b.id)], [[45], []]);
    await kapat(a.id);
    const c = await ver('teslim', kol, b, '45');
    assert.equal(c.durum, 200, c.mesaj);
  });
  test('Y16: müşteri malı, kırmızı ve karar bekleyen lot, yoldaki lot, başka işe ayrılmış malzeme verilmez', async () => {
    const durur = async (ne: string, hazirla: (a: Dizi) => Promise<unknown>, yollar: readonly Yol[], ileti: RegExp): Promise<void> => {
      for (const yol of yollar) {
        const { a, b } = await kurulum();
        await hazirla(a);
        const c = await ver(yol, a, b, '45');
        assert.ok([400, 409].includes(c.durum), `${ne} ${yol}: ${JSON.stringify(c)}`);
        assert.match(c.mesaj, ileti, `${ne} ${yol}`);
        assert.deepEqual((await lotlari(a.ham)).map((l) => [l.is, l.m]), [[a.id, 45]], `${ne} ${yol}`);
      }
    };
    const firma = (await s().tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ($1, 'musteri', $2) RETURNING id", [`ORN Müşteri ${randomUUID().slice(0, 6)}`, t.yonetici()]))!.id;
    await durur('müşteri malı', (a) => s().sorgu(`UPDATE malzeme_katalog_karti SET sahip_firma_id = $2, kayit = jsonb_set(kayit, '{g}', COALESCE(kayit -> 'g', '{}'::jsonb) || '{"tedarik": ["Müşteri malzemesi"]}'::jsonb) WHERE no = $1`, [a.ham, firma]),
      ['teslim', 'kart', 'karta-donustur', 'okut'], /müşteri/u);
    await durur('ayrılmış', async (a) => yanlisAyir(a.ham, (await bekleyenIs(a.ham)).id, 45), YOLLAR.filter((y) => y !== 'liste'), /ayrılmamış 0 var|ayrılmış/u);
    for (const hedef of ['red', 'karar_bekliyor', 'sartli'] as const) {
      const { a, b } = await kurulum();
      const [konumId, partiId] = [await goz(), await partisi(a.ham, await goz(), a.id)];
      await t.tx((db) => kaliteDegistir(db, t.yonetici(), { malzemeId: a.ham, konumId, partiId, statuId: null, kaynak: 'serbest', hedef, miktar: 45_000n, uretimEmriId: a.id, aciklama: 'ORN karar' }));
      const once = await lotlari(a.ham);
      for (const kalite of [undefined, hedef]) {
        const c = await t.istek<Cevap['govde']>('yonetici', 'POST', '/stok/teslimler/gonder', { malzemeId: a.ham, miktar: '45', statuId: null, partiId, ...(kalite === undefined ? {} : { kaliteDurumu: kalite }),
          kaynak: { konumId }, hedef: { istasyonId: await istasyonu(b.konum) }, uretimEmriId: b.id, kartOnayi: true, birak: false, not: null, kaynakKimligi: randomUUID() });
        assert.ok([400, 409].includes(c.durum), `${hedef}: ${JSON.stringify(c.govde)}`);
      }
      assert.deepEqual(await lotlari(a.ham), once, hedef);
    }
    // Lot yoldayken iş biter: gönderilen parça ikinci kez verilmez.
    const yolda = await kurulum('45', true);
    oldu(await gonder(yolda.a, { kaynak: await goz(), hedef: yolda.a.konum, miktar: '45', lotSahibi: yolda.a.id }));
    await kapat(yolda.a.id);
    assert.notEqual((await ver('teslim', yolda.a, yolda.b, '45')).durum, 200);
    assert.deepEqual(await isinkiler(yolda.a.ham, yolda.b.id), []);
  });
  test('Bitmiş işin kendi istasyonunda kalan lot depoda değildir, bugünkü gibi verilmez', async () => {
    const a = await t.kur({ stok: '45' });
    await kapat(a.id);
    const b = await bekleyenIs(a.ham);
    const c = await gonder(a, { kaynak: a.konum, hedef: b.konum, miktar: '45', is: b.id, lotSahibi: a.id });
    assert.match(c.govde.mesaj ?? '', /malzeme kartındakiyle aynı değil/u);
    assert.deepEqual([await isinkiler(a.ham, a.id), await isinkiler(a.ham, b.id)], [[45], []]);
  });
  test('Y19: teslim geri alınınca malzeme depoda B\'nin lotunda durur ve B onu yeniden alır', async () => {
    const { a, b } = await kurulum();
    const c = oldu(await gonder(b, { kaynak: await goz(), hedef: b.konum, miktar: '20', lotSahibi: a.id }));
    const g = await t.istek<{ mesaj?: string }>('yonetici', 'POST', `/stok/teslimler/${c.govde.teslim.id}/iptal-et`, { surum: c.govde.teslim.surum });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    assert.deepEqual([await isinkiler(a.ham, a.id), await isinkiler(a.ham, b.id), await partisi(a.ham, await goz(), b.id) === null], [[25], [20], false]);
    oldu(await gonder(b, { kaynak: await goz(), hedef: b.konum, miktar: '20', lotSahibi: b.id }));
    assert.deepEqual([(await lotlari(a.ham)).length, await t.toplam(a.ham)], [2, 45]);
  });
  test('Y26: aynı gönderim iki kez, aynı lotu iki iş aynı anda, 20 tur: tek lot, fazlası verilmez', async () => {
    const { a, b } = await kurulum();
    const kimlik = randomUUID();
    const govde = { malzemeId: a.ham, miktar: '20', statuId: null, partiId: await partisi(a.ham, await goz(), a.id), kaynak: { konumId: await goz() }, hedef: { istasyonId: await istasyonu(b.konum) }, uretimEmriId: b.id, kartOnayi: true, birak: false, not: null, kaynakKimligi: kimlik };
    const iki = await Promise.all([0, 1].map(() => t.istek<Cevap['govde']>('yonetici', 'POST', '/stok/teslimler/gonder', govde)));
    assert.deepEqual([iki.map((c) => c.durum), iki[0]!.govde.teslim.id === iki[1]!.govde.teslim.id, await isinkiler(a.ham, b.id)], [[200, 200], true, [20]], JSON.stringify(iki.map((c) => c.govde.mesaj)));
    for (let n = 0; n < 20; n += 1) {
      const y = await kurulum();
      const c = await bekleyenIs(y.a.ham);
      await s().sorgu('DELETE FROM stok_rezerve WHERE malzeme_id = $1', [y.a.ham]);
      const l = await Promise.all([y.b, c].map(async (x) => gonder(x, { kaynak: await goz(), hedef: x.konum, miktar: '30', lotSahibi: y.a.id })));
      assert.deepEqual(l.map((x) => x.durum).sort(), [200, 400], JSON.stringify(l.map((x) => x.govde.mesaj)));
      assert.deepEqual([(await lotlari(y.a.ham)).map((x) => x.m), await eksi(y.a.ham)], [[15, 30], 0]);
    }
  });
  test('Y27, Y29: işi yeniden açılan A kalanıyla çalışır; B\'nin lotu A\'nın ne adımını ne sayımını taşır, A\'ya kendi lotu sayılmaz', async () => {
    const a = await t.kur({ stok: '45' });
    await t.basla(a.id);
    await t.sayimYaz(a.id, 3);
    // Dört parça sayıldı, 25 ham kaldı; kalan depoya alınır ve iş kapanır.
    await s().sorgu('UPDATE stok_bakiye SET konum_id = $2 WHERE malzeme_id = $1 AND statu_id IS NULL AND miktar > 0', [a.ham, await goz()]);
    const onceki = await t.toplam(a.ham);
    await kapat(a.id);
    const b = await bekleyenIs(a.ham);
    await teslimAl(await gonder(b, { kaynak: await goz(), hedef: b.konum, miktar: '10', lotSahibi: a.id }), '10');
    const [eski, yeni] = await lotlari(a.ham);
    const adimlar = await t.tx((db) => lotSonAdimlari(db, [eski!.id, yeni!.id]));
    assert.deepEqual(adimlar.get(yeni!.id), { sonAdim: null, belirsiz: false });
    assert.deepEqual((await t.tx((db) => sayimLotuSoyu(db, yeni!.id, [yeni!.id]))).map((x) => x.id), [null]);
    assert.deepEqual((await t.tx((db) => sayimLotuSoyu(db, eski!.id, [eski!.id]))).map((x) => x.id), [null]);
    oldu(await gonder(b, { kaynak: b.konum, hedef: await goz(), miktar: '10', lotSahibi: b.id }));
    await yenidenAc(a.id);
    assert.notEqual((await gonder(a, { kaynak: await goz(), hedef: a.konum, miktar: '10', lotSahibi: b.id })).durum, 200, 'B sürüyor, lotu onundur');
    oldu(await gonder(a, { kaynak: await goz(), hedef: a.konum, miktar: '15', lotSahibi: a.id }));
    assert.deepEqual([await isinkiler(a.ham, b.id), await t.toplam(a.ham)], [[10], onceki]);
  });
  test('5459: bitmiş işin müşteri malı lotu yalnız o müşterinin işine verilir, yeni lot da onundur', async () => {
    const [f, baska] = [await firma(), await firma()];
    const sahipleri = (m: number) => s().sorgu<{ is: number; sahip: number | null; m: number }>(
      `SELECT p.uretim_emri_id AS is, o.sahip_firma_id AS sahip, sum(b.miktar)::float8 AS m FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id LEFT JOIN stok_parti_sahibi o ON o.parti_id = p.id
        WHERE b.malzeme_id = $1 AND b.miktar <> 0 GROUP BY 1, 2 ORDER BY 1`, [m]);
    for (const yol of YOLLAR) {
      const a = await musteriLotuDepoda(f);
      await kapat(a.id);
      // Başka müşterinin işi ve müşterisi olmayan iş.
      for (const musteri of [baska, null]) {
        const b = await bekleyenIs(a.ham);
        if (musteri !== null) await musterisi(b.id, musteri);
        const c = await ver(yol, a, b, '45');
        assert.ok([400, 409].includes(c.durum), `${yol} ${String(musteri)}: ${JSON.stringify(c)}`);
        assert.deepEqual(await sahipleri(a.ham), [{ is: a.id, sahip: f, m: 45 }], yol);
        // Araba reddi gönderimdedir; satır arabada kalır.
        await s().sorgu('DELETE FROM stok_sepet_satiri WHERE malzeme_id = $1', [a.ham]);
        // Okutma denemesi lotu depo istasyonuna taşır; geri konur.
        await s().sorgu('UPDATE stok_bakiye SET konum_id = $2 WHERE malzeme_id = $1 AND miktar > 0', [a.ham, await goz()]);
      }
      const d = await bekleyenIs(a.ham);
      await musterisi(d.id, f);
      const c = await ver(yol, a, d, '20');
      assert.equal(c.durum, 200, `${yol}: ${c.mesaj}`);
      assert.deepEqual(await sahipleri(a.ham), [{ is: a.id, sahip: f, m: 25 }, { is: d.id, sahip: f, m: 20 }], yol);
    }
  });
  test('5459: başka müşterinin işine bitmiş işin lotu önerilmez; parti seçilmeyen gönderim bizimkinden gider', async () => {
    const f = await firma();
    const a = await musteriLotuDepoda(f);
    await kapat(a.id);
    const partiId = await partisi(a.ham, await goz(), a.id);
    await kabul(a.ham, '45', null);
    const [b, d] = [await bekleyenIs(a.ham), await bekleyenIs(a.ham)];
    await musterisi(b.id, await firma());
    await musterisi(d.id, f);
    const pencere = async (is: number): Promise<boolean> => (await t.istek<TeslimLotlariCevabi>('yonetici', 'GET', `/stok/malzemeler/${a.ham}/teslim-lotlari?miktar=45&uretimEmriId=${is}`)).govde.lotlar.some((l) => l.partiId === partiId);
    assert.deepEqual([await pencere(b.id), await pencere(d.id)], [false, true]);
    const [ib, id] = [await iste(b, '45'), await iste(d, '45')];
    const oneriler = (await t.istek<GoturulecekCevabi>('yonetici', 'GET', '/stok/goturulecekler')).govde.istekler;
    assert.deepEqual([ib, id].map((i) => oneriler.find((x) => x.id === i.id)!.oneriler.some((x) => x.partiId === partiId)), [false, true]);
    assert.deepEqual((await listeAc(b, '90')).adimlar.map((x) => [x.partiId === partiId, x.miktar]), [[false, '45']]);
    const c = await t.istek<Cevap['govde']>('yonetici', 'POST', '/stok/teslimler/gonder', { malzemeId: a.ham, miktar: '45', statuId: null, kaynak: { konumId: await goz() }, hedef: { istasyonId: await istasyonu(b.konum) },
      uretimEmriId: b.id, kartOnayi: true, birak: false, not: null, kaynakKimligi: randomUUID() });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual([await isinkiler(a.ham, a.id), await isinkiler(a.ham, b.id)], [[45], [45]]);
  });
  test('Verilen lotla B üretimini bitirir', async () => {
    const { a, b } = await kurulum('90');
    await teslimAl(await gonder(b, { kaynak: await goz(), hedef: b.konum, miktar: '45', lotSahibi: a.id }), '45');
    await s().sorgu('DELETE FROM uretim_emirleri_is_emri_bileseni WHERE malzeme_no <> $2 AND is_emri_id IN (SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1)', [b.id, a.ham]);
    for (let n = 0; n < 3; n += 1) await t.say(b.id, 9);
    assert.deepEqual([await isinkiler(a.ham, a.id), await eksi(a.ham), await ayrilan(a.ham, b.id)], [[45], 0, [0]]);
  });
});
