import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { before, describe, test } from 'node:test';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';
import { YOLLAR } from './baska-is-hammaddesi-ortak.test.ts';
import { musteriPartisiOrtami } from './musteri-partisi-ortak.test.ts';
import type { CikisOnerisiCevabi, IsMalzemeleriCevabi, KonumAyrintiCevabi, MalKabulAyrintiCevabi, MalzemeIstegiCevabi, MusteriMallariCevabi, SayimFarklariCevabi, TeslimLotlariCevabi, ToplamaAyrintiCevabi } from '#paylasilan/sozlesme/stok.ts';
import * as sorgular from './sorgular.ts';
import { siparisAyirmalariniEsitle } from './servis/kontrol.ts';
import { bekleyenlereDagit } from './servis/rezerve.ts';
import { artaniSahibininIsineVer, baskasininMalindanUyarisi, donenMalUyarisi, etiketteMusteriMali, firmayaCikacaklar, girdiMaliUyarisi, ikiMusteriliUyarisi, kiminMalzemesi, musteriMallari, musterisiDegisirken, sahibininIsineVer } from './servis/musteri-mali.ts';
import { oneriIsaretleri } from './servis/parti-sahibi.ts';
import { uretimeVerBilgisi } from './servis/uretime-ver.ts';
import { emirlerinMusterileri } from '../uretim-emirleri/disari.ts';

// 5459 dilim 2B: hem bizim hem müşterinin malı olabilen kartta sahip partidedir. Veriler uydurmadır (ORN-).
describe('stok: müşterinin partisi (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { ayir, basla, bitir, denge, depodan, elleGonder, firma, getir, gitti, hak, ham, hepsiAlindi, istek, kabul, kart, kisiler, kur: kurulum, lot, o, olur, op30, sahibi, say, sonParti, tx, yer, yol } = musteriPartisiOrtami('stok_musteri_partisi');
  let a = 0, b = 0;
  const kur = async () => { const k = await kurulum(); [a, b] = [k.a, k.b]; return k; };

  describe('mal kabul', () => {
    test('birlikte seçilen kartta kimin malzemesi olduğu sorulur; bizim ve müşterinin partisi ayrı yazılır', async () => {
      const { bizim, anin } = await kur();
      assert.deepEqual([await sahibi(bizim), await sahibi(anin)], [null, a]);
      const c = await kabul(5);
      assert.equal(c.durum, 400, c.govde.mesaj);
      assert.match(c.govde.mesaj!, /kimin malzemesi olduğunu seçin/);
    });
    test('yanlış sahip yazılmaz: kartta seçili değilse, kart başka müşterininse, firma müşteri değilse, satın alma girişinde', async () => {
      await kur();
      assert.equal((await kabul(5, await firma('tedarikci'))).durum, 400);
      await kart(a, ['Müşteri malzemesi']);
      assert.match((await kabul(5, b)).govde.mesaj!, /başka müşteri yazılı/);
      await olur(kabul(5, a));
      assert.equal(await sahibi(await sonParti()), null, 'bütün miktarı müşterinin olan kartta sahibi kart söyler');
      await olur(kabul(5));
      await kart(null, ['Satın alma']);
      assert.match((await kabul(5, a)).govde.mesaj!, /"Müşteri malzemesi" seçili değil/);
      await olur(kabul(5));
      const satin = await istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'satin_alma', sahipFirmaId: a, satirlar: [{ malzemeId: yer.hm, miktar: '5', konumId: yer.depo.konum }] });
      assert.match(satin.govde.mesaj!, /yalnız "Diğer" girişinde/);
    });
    test('var olan partiye başka sahiple girilmez, aynı sahiple girilir', async () => {
      const { bizim, anin } = await kur();
      for (const [parti, sahip] of [[anin, b], [anin, null], [bizim, a]] as const) assert.match((await kabul(5, sahip, { partiId: parti })).govde.mesaj!, /sahibi bu girişinkinden farklı/);
      await olur(kabul(5, a, { partiId: anin }));
      await olur(kabul(5, null, { partiId: bizim }));
    });
    test('düzeltmede sahip verilmezse kalır, verilirse değişir', async () => {
      const { anin } = await kur();
      const belge = async (): Promise<number> => (await o().sahip.tek<{ id: number }>('SELECT max(id)::int AS id FROM stok_mal_kabul'))!.id;
      const duzelt = async (g: object) => olur(istek('yonetici', 'POST', `/stok/mal-kabuller/${String(await belge())}/duzelt`, { satirlar: [{ malzemeId: yer.hm, miktar: '50', konumId: yer.depo.konum }], ...g }));
      await duzelt({});
      assert.notEqual(await sonParti(), anin);
      assert.equal(await sahibi(await sonParti()), a);
      await duzelt({ sahipFirmaId: null });
      assert.equal(await sahibi(await sonParti()), null);
    });
  });

  describe('ekrana ve etikete giden sahip', () => {
    const okuyan = async (kim: string): Promise<Kullanici> => ({ id: kisiler.get(kim)!, islemler: kim === 'yonetici' ? ['musteri-tedarikci.oku'] : [] } as unknown as Kullanici);
    const adi = async (id: number) => (await o().sahip.tek<{ ad: string }>('SELECT ad FROM musteri_tedarikci_firma WHERE id = $1', [id]))!.ad;
    test('müşterileri gören adı, görmeyen yalnız işareti alır; biten parti listeden çıkar', async () => {
      const { anin } = await kur();
      const ad = await adi(a);
      const partisi = (c: MusteriMallariCevabi) => { assert.deepEqual(c.mallar, []); return c.partiler.filter((p) => p.partiId === anin); };
      const oku = async () => partisi(await olur(istek<MusteriMallariCevabi>('yonetici', 'GET', '/stok/musteri-mallari')));
      assert.deepEqual(await oku(), [{ partiId: anin, malzemeId: yer.hm, musteri: ad }]);
      const gormeyen = await okuyan('depo');
      assert.deepEqual(partisi(await tx((db) => musteriMallari(db, gormeyen))), [{ partiId: anin, malzemeId: yer.hm, musteri: null }]);
      await olur(istek('yonetici', 'POST', '/stok/cikis', { malzemeId: yer.hm, konumId: yer.depo.konum, partiId: anin, miktar: '60', cikisNedeni: 'diger', aciklama: 'Müşteriye iade' }));
      assert.deepEqual(await oku(), []);
    });
    test('mal kabulde soru yalnız birlikte seçilen kartta sorulur, kartta yazılı müşteri önerilir', async () => {
      await kur();
      const sor = () => olur(istek('yonetici', 'GET', `/stok/kimin-malzemesi?malzemeler=${String(yer.hm)}`));
      assert.deepEqual(await sor(), { sorulanlar: [{ malzemeId: yer.hm, musteri: { id: a, ad: await adi(a) } }] });
      const gormeyen = await okuyan('depo');
      assert.deepEqual(await tx((db) => kiminMalzemesi(db, gormeyen, [yer.hm])), { sorulanlar: [{ malzemeId: yer.hm, musteri: { id: a, ad: null } }] });
      await kart(a, ['Müşteri malzemesi']);
      assert.deepEqual(await sor(), { sorulanlar: [] });
      await kart(null, ['Satın alma']);
      assert.deepEqual(await sor(), { sorulanlar: [] });
    });
    test('belge sahibini, etiket müşterinin malını söyler; bizimkinde ikisi de boş', async () => {
      const { bizim, anin } = await kur();
      const ad = await adi(a);
      const belge = async (parti: number) => (await olur(istek<MalKabulAyrintiCevabi>('yonetici', 'GET', `/stok/mal-kabuller/${String((await o().sahip.tek<{ id: number }>('SELECT mal_kabul_id::int AS id FROM stok_mal_kabul_satiri WHERE parti_id = $1', [parti]))!.id)}`))).belge.sahip;
      assert.deepEqual([await belge(bizim), await belge(anin)], [null, { id: a, ad }]);
      const satirlar = [bizim, anin].map((partiId) => ({ partiId, malzemeId: yer.hm }));
      const goren = await okuyan('yonetici'), gormeyen = await okuyan('depo');
      assert.deepEqual([...await tx((db) => etiketteMusteriMali(db, goren, satirlar))], [[anin, `Müşterinin malı: ${ad}`]]);
      assert.deepEqual([...await tx((db) => etiketteMusteriMali(db, gormeyen, satirlar))], [[anin, 'Müşterinin malı']]);
      await kart(a, ['Müşteri malzemesi']);
      assert.equal((await tx((db) => etiketteMusteriMali(db, null, satirlar))).size, 2, 'kartın bütün miktarı müşterinin');
    });
  });

  describe('bir işin kullanabileceği', () => {
    test('başka iş yalnız bizimkini, müşterinin işi ikisini kullanır; ayırma da öyle', async () => {
      const { a1, a2, bi, stokIsi } = await kur();
      assert.deepEqual([await hak(a1), await hak(bi), await hak(stokIsi)], [100, 40, 40]);
      await ayir(a1, 60);
      assert.deepEqual([await hak(a2), await hak(bi)], [40, 40]);
      await o().sahip.sorgu('UPDATE stok_rezerve SET miktar = 80 WHERE uretim_emri_id = $1', [a1.id]);
      assert.deepEqual([await hak(a2), await hak(bi), await hak(a1)], [20, 20, 100]);
    });
    test('kendiliğinden ayırma sırayla bizim ve müşterinin miktarını aşmaz', async () => {
      const { a1, a2, bi, stokIsi } = await kur();
      const hepsi = [bi, stokIsi, a1, a2].map((e) => e.id);
      await o().sahip.sorgu('UPDATE uretim_emri SET teslim = current_date + array_position($1::int[], id) WHERE id = ANY($1::int[])', [hepsi]);
      await tx((db) => bekleyenlereDagit(db, kisiler.get('yonetici')!, [yer.hm], { onde: new Map([[yer.hm, new Set(hepsi)]]), haric: new Map() }));
      const r = new Map((await o().sahip.sorgu<{ e: number; m: number }>('SELECT uretim_emri_id AS e, miktar::float8 AS m FROM stok_rezerve WHERE malzeme_id = $1', [yer.hm])).map((x) => [x.e, x.m]));
      assert.deepEqual(hepsi.map((id) => r.get(id) ?? 0), [40, 0, 40, 20]);
    });
  });

  describe('işe verme', () => {
    before(async () => { await kur(); });
    for (const ad of YOLLAR.filter((x) => x !== 'sepet')) {
      test(`${ad}: A'nın partisi B'nin ve müşterisiz işe gitmez, A'nın işine gider; bizimki hepsine gider`, async () => {
        const { a1, bi, stokIsi, bizim, anin } = await kur();
        for (const e of [bi, stokIsi]) {
          const s = await yol(ad)(depodan(e, anin, 4)).catch((h: unknown) => ({ durum: 409, teslim: 0, soru: null, mesaj: String(h) }));
          assert.deepEqual([s.durum, s.teslim, s.soru], [409, 0, null], s.mesaj);
          assert.match(s.mesaj, /lotu müşterinin gönderdiği malzeme/);
          assert.ok(!s.mesaj.includes('ORN Müşteri'));
          assert.deepEqual(await ham(e.ist), []);
        }
        gitti(await yol(ad)(depodan(a1, anin, 4)));
        gitti(await yol(ad)(depodan(bi, bizim, 4)));
        await hepsiAlindi();
        await denge();
      });
    }
    // 5593: depoya dönen ham madde işe verilmiyordur; yanlış istasyonda duran müşteri malı orada kalmaz.
    test("A'nın partisi B'nin işinden depoya döner; sahibi A kalır, B'nin işine yine verilmez", async () => {
      const { bi, anin } = await kur();
      await getir(bi.ist, null, anin, 10);
      gitti(await elleGonder({ kaynak: bi.ist, hedef: yer.depo, parti: anin, miktar: '10', is: bi }));
      await hepsiAlindi();
      assert.deepEqual([await ham(bi.ist), await sahibi(anin)], [[], a]);
      assert.equal((await o().sahip.tek<{ m: number }>('SELECT COALESCE(sum(miktar), 0)::float8 AS m FROM stok_bakiye WHERE parti_id = $1 AND konum_id = $2', [anin, yer.depo.konum]))!.m, 60);
      assert.match((await elleGonder(depodan(bi, anin, 4))).mesaj, /lotu müşterinin gönderdiği malzeme/);
      await denge();
    });
    test("bizim satırdan, öteki işlerin payı A'nın işine verilmez; A'nın partisinden verilir", async () => {
      const { a1, bi, bizim, anin } = await kur();
      await ayir(bi, 40);
      await ayir(a1, 60);
      assert.notEqual((await elleGonder(depodan(a1, bizim, 30))).durum, 200);
      gitti(await elleGonder(depodan(a1, anin, 40)));
      await hepsiAlindi();
    });
    test('elle çıkış: sevk ve üretime sarf reddedilir, fire uyarıyla yazılır', async () => {
      const { a1, bi, anin } = await kur();
      const cik = (cikisNedeni: string, ek: object = {}) => istek<{ uyari?: string }>('yonetici', 'POST', '/stok/cikis', { malzemeId: yer.hm, konumId: yer.depo.konum, partiId: anin, miktar: '1', cikisNedeni, ...ek });
      assert.equal((await cik('sevk')).durum, 409);
      assert.equal((await cik('uretime_sarf', { uretimEmriId: bi.id })).durum, 409);
      await olur(cik('uretime_sarf', { uretimEmriId: a1.id }));
      assert.match((await olur(cik('fire', { uretimEmriId: bi.id }))).uyari!, /lotu müşterinin gönderdiği malzeme/);
    });
  });

  describe('kendiliğinden seçim', () => {
    // İşin düştüğü: parti başına, bir parça bir kilo.
    const dustu = async (e: Emir, bizim: number, anin: number): Promise<[number, number]> => {
      const l = await o().sahip.sorgu<{ p: number | null; m: number }>(
        "SELECT parti_id::int AS p, sum(miktar)::float8 AS m FROM stok_hareketi WHERE malzeme_id = $1 AND uretim_emri_id = $2 AND kaynak_statu_id IS NULL AND (hedef_statu_id IS NOT NULL OR tur = 'cikis') GROUP BY parti_id", [yer.hm, e.id]);
      const m = (p: number): number => l.find((x) => x.p === p)?.m ?? 0;
      return [m(bizim), m(anin)];
    };
    const kalan = async (parti: number): Promise<number> => (await o().sahip.tek<{ m: number }>('SELECT COALESCE(sum(miktar), 0)::float8 AS m FROM stok_bakiye WHERE parti_id = $1 AND statu_id IS NULL', [parti]))!.m;
    const istasyonda = async (e: Emir): Promise<number> => Number((await olur(istek<IsMalzemeleriCevabi>('yonetici', 'GET', `/stok/teslim-kutusu/is-malzemeleri?istasyonId=${String(e.ist.id)}`)))
      .isler.find((x) => x.uretimEmriId === e.id)!.malzemeler.find((m) => m.malzemeId === yer.hm)!.istasyonda);
    test("başka müşterinin partisi istasyonda dursa da sayım onu düşmez; bizim bitince eksik yazılır", async () => {
      const { bi, stokIsi, bizim, anin } = await kur();
      for (const e of [bi, stokIsi]) {
        await getir(e.ist, null, anin, 10);
        await getir(e.ist, null, bizim, 6);
        await basla(e.id);
        assert.equal(await istasyonda(e), 6, 'ekran yalnız işin kullanabileceğini gösterir');
        await say(e.id, 4);
        assert.deepEqual(await dustu(e, bizim, anin), [4, 0]);
        await say(e.id, 5);
        assert.deepEqual(await dustu(e, bizim, anin), [6, 0]);
        assert.deepEqual(await ham(e.ist), [-3, 10]);
      }
      await denge();
    });
    test('müşterinin işinde sayım önce onun partisini düşer, yetmezse bizimkini', async () => {
      const { a1, bizim, anin } = await kur();
      await getir(a1.ist, null, bizim, 10);
      await getir(a1.ist, null, anin, 6);
      await basla(a1.id);
      await say(a1.id, 4);
      assert.deepEqual(await dustu(a1, bizim, anin), [0, 4]);
      await say(a1.id, 5);
      assert.deepEqual(await dustu(a1, bizim, anin), [3, 6]);
      await denge();
    });
    test('hurda da aynı sırayla düşer', async () => {
      const { a1, bi, bizim, anin } = await kur();
      for (const [e, beklenen] of [[a1, [0, 3]], [bi, [3, 0]]] as const) {
        await getir(e.ist, null, bizim, 10);
        await getir(e.ist, null, anin, 10);
        await basla(e.id);
        await say(e.id, 3, 'hurda');
        assert.deepEqual(await dustu(e, bizim, anin), beklenen);
      }
    });
    test("istasyonda bizim malzeme başka işe ayrılıysa müşterinin sayımı onu almaz", async () => {
      const { a1, bi, bizim, anin } = await kur();
      await getir(a1.ist, null, bizim, 40);
      await ayir(bi, 40);
      await ayir(a1, 60);
      await basla(a1.id);
      await say(a1.id, 5);
      assert.deepEqual(await dustu(a1, bizim, anin), [0, 0]);
      assert.equal(await kalan(bizim), 40);
      // Eksik, müşterinin partisi gelince ondan kapanır.
      await getir(a1.ist, a1, anin, 20);
      assert.deepEqual([await kalan(bizim), await kalan(anin), await hak(bi)], [40, 55, 40]);
    });
  });

  describe('depo önerileri', () => {
    // Öneri depodan verilir: iki lot da mal kabul alanındadır.
    const kabulde = async (): ReturnType<typeof kur> => {
      const k = await kur();
      await o().sahip.sorgu("UPDATE stok_bakiye SET konum_id = (SELECT id FROM stok_konum WHERE tur = 'kabul' ORDER BY id LIMIT 1) WHERE parti_id = ANY($1::int[])", [[k.bizim, k.anin]]);
      return k;
    };
    type Oneri = { partiId: number | null; miktar: string };
    const ozet = (l: readonly Oneri[]): [number | null, number][] => l.map((x) => [x.partiId, Number(x.miktar)]);
    test('iş belli değilse yalnız bizimki önerilir', async () => {
      const { bizim } = await kabulde();
      const c = await olur(istek<CikisOnerisiCevabi>('yonetici', 'GET', `/stok/malzemeler/${String(yer.hm)}/cikis-onerisi?miktar=70`));
      assert.deepEqual([c.yeterli, Number(c.mevcut), ozet(c.oneriler)], [false, 40, [[bizim, 40]]]);
    });
    test('teslim penceresi: başka işte partisi çıkmaz, onun işinde önce gelir, işsizken görünür ama önerilmez', async () => {
      const { a1, bi, bizim, anin } = await kabulde();
      const oku = async (e: Emir | null) => (await olur(istek<TeslimLotlariCevabi>('yonetici', 'GET', `/stok/malzemeler/${String(yer.hm)}/teslim-lotlari?miktar=70${e === null ? '' : `&uretimEmriId=${String(e.id)}`}`))).lotlar
        .map((x) => [x.partiId, x.onerilen === null ? null : Number(x.onerilen)]);
      assert.deepEqual(await oku(bi), [[bizim, 40]]);
      assert.deepEqual(await oku(a1), [[anin, 60], [bizim, 10]]);
      assert.deepEqual(await oku(null), [[bizim, 40], [anin, null]]);
    });
    test('toplama listesi: elle kalemde bizimki, müşterinin isteğinde onunki', async () => {
      const { a1, bi, bizim, anin } = await kabulde();
      const topla = async (e: Emir | null) => {
        const istekIdler = e === null ? [] : [(await olur(istek<MalzemeIstegiCevabi>('yonetici', 'POST', '/stok/malzeme-istekleri/ac', { malzemeId: yer.hm, miktar: '50', istasyonId: e.ist.id, uretimEmriId: e.id, not: null, kaynakKimligi: randomUUID() }))).istek.id];
        const g = { ad: 'ORN', kalemler: e === null ? [{ malzemeId: yer.hm, miktar: '50' }] : [], ...(e === null ? {} : { istekIdler, hedef: { istasyonId: e.ist.id } }) };
        const c = await olur(istek<ToplamaAyrintiCevabi>('yonetici', 'POST', '/stok/toplamalar', g));
        return [ozet(c.adimlar), Number(c.kalemler[0]!.eksik)];
      };
      assert.deepEqual(await topla(null), [[[bizim, 40]], 10]);
      assert.deepEqual(await topla(bi), [[[bizim, 40]], 10]);
      assert.deepEqual(await topla(a1), [[[anin, 50]], 0]);
    });
    test('siparişin ayırma isteği: müşterinin siparişi iki partiyi, başkasınınki yalnız bizimkini tutar', async () => {
      await kabulde();
      let sira = 0;
      const ayirt = async (firmaId: number, miktar: number): Promise<number> => {
        const no = String(sira += 1);
        const siparisId = (await o().sahip.tek<{ id: number }>(`INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id)
          VALUES ('SS-ORN-MP' || $1::text, 'taslak', $2, current_date, current_date + 30, 20, $3) RETURNING id`, [no, firmaId, kisiler.get('yonetici')]))!.id;
        const id = (await o().sahip.tek<{ id: number }>("INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat, karsilama) VALUES ($1, 1, $2, $3, 5, 'stok') RETURNING id", [siparisId, yer.hm, miktar]))!.id;
        await tx((db) => siparisAyirmalariniEsitle(db, kisiler.get('yonetici')!, { siparisId, siparisNo: `SS-ORN-MP${no}`, firmaId, onayli: true,
          kalemler: [{ id, malzemeNo: yer.hm, ad: 'ORN kalem', miktar: String(miktar), birim: null, stoktan: true, cikan: 0 }] }));
        return (await o().sahip.tek<{ m: number }>('SELECT COALESCE(sum(miktar), 0)::float8 AS m FROM stok_ayirma_istegi WHERE siparis_satiri_id = $1', [id]))!.m;
      };
      assert.equal(await ayirt(a, 70), 70);
      assert.equal(await ayirt(b, 70), 30);
      assert.equal(await ayirt(a, 5), 0);
      await o().sahip.sorgu("DELETE FROM stok_ayirma_istegi WHERE malzeme_id = $1", [yer.hm]);
    });
    test('üretime ver: lotun önerildiği işler', async () => {
      const { a1, a2, bi, stokIsi, bizim, anin } = await kabulde();
      const oku = async (parti: number): Promise<number[]> => {
        const b = (await o().sahip.tek<{ id: number }>('SELECT id::int AS id FROM stok_bakiye WHERE parti_id = $1', [parti]))!.id;
        return (await tx((db) => uretimeVerBilgisi(db, b))).emirler.map((x) => x.emirId).filter((x) => [a1, a2, bi, stokIsi].some((e) => e.id === x)).sort((x, y) => x - y);
      };
      assert.deepEqual(await oku(anin), [a1.id, a2.id]);
      assert.deepEqual(await oku(bizim), [a1.id, a2.id, bi.id, stokIsi.id]);
    });
  });

  describe('işin müşterisi değişince ayrılan', () => {
    const musteriYaz = (e: Emir, f: number | null) => tx((db) => musterisiDegisirken(db, async () => {
      await db.sorgu('UPDATE projeler_proje SET firma_id = $2 WHERE id = (SELECT proje_id FROM uretim_emri WHERE id = $1)', [e.id, f]);
    }));
    test("müşterinin lotundan karşılanan ayırma bizimkine sığmıyorsa müşteri değişmez; sığıyorsa değişir", async () => {
      const { a1, a2, bi } = await kur();
      await ayir(a1, 80);
      await ayir(bi, 20);
      await assert.rejects(musteriYaz(a1, null), /başka müşterinin malzemesi ayrılmış/);
      await assert.rejects(musteriYaz(a1, b), /başka müşterinin malzemesi ayrılmış/);
      assert.deepEqual((await tx((db) => emirlerinMusterileri(db, [a1.id]))).get(a1.id), [a], 'geri alındı');
      await musteriYaz(a2, null);
      await musteriYaz(bi, a);
      await o().sahip.sorgu('UPDATE stok_rezerve SET miktar = 20 WHERE uretim_emri_id = $1', [a1.id]);
      await musteriYaz(a1, b);
    });
  });

  describe('hesabın kenarları', () => {
    test("bizimki eksiye düşünce müşterinin hakkı azalmaz (T3)", async () => {
      const { a1, bi, bizim } = await kur();
      await getir(bi.ist, null, bizim, 40);
      await basla(bi.id);
      await say(bi.id, 45);
      await say(bi.id, 60);
      assert.deepEqual([await hak(a1), await hak(bi)], [60, 0]);
    });
    test("sayım farkının notu: birinin eksiğini ötekinin malı kapatmaz, birinin fazlası ötekinin işine yetmezlik yazdırmaz", async () => {
      const { a1, bi, bizim, anin } = await kur();
      await o().sahip.sorgu("UPDATE stok_depo SET sayim_esik_yuzde = 0 WHERE kod = 'ANA'");
      await ayir(a1, 60);
      await ayir(bi, 35);
      const notu = async (partiId: number, eski: number, yeni: number): Promise<boolean> => {
        const goz = await olur(istek<KonumAyrintiCevabi>('yonetici', 'GET', `/stok/konumlar/${String(yer.depo.konum)}`));
        await olur(istek('yonetici', 'POST', '/stok/sayim', { konumId: yer.depo.konum, okunanHareketId: goz.sonHareketId, satirlar: [{ malzemeId: yer.hm, partiId, statuId: null, kaliteDurumu: 'serbest', beklenenMiktar: String(eski), beklenenYolda: '0', sayilanMiktar: String(yeni) }] }));
        const f = (await olur(istek<SayimFarklariCevabi>('yonetici', 'GET', '/stok/sayim-farklari'))).farklar.find((x) => x.malzemeId === yer.hm && x.partiId === partiId && x.durum === 'bekliyor')!;
        await o().sahip.sorgu("DELETE FROM stok_sayim_farki WHERE id = $1", [f.id]);
        return f.notlar.some((n) => n.includes('ayrılana yetmez'));
      };
      // Toplam (100 - 6) ayrılan 95'e yetmez, ama bizimki (34) B'nin 35'ine yetmediği içindir; 5 eksikte ikisi de yeter.
      assert.deepEqual([await notu(bizim, 40, 35), await notu(bizim, 40, 34)], [false, true]);
      await o().sahip.sorgu('UPDATE stok_rezerve SET miktar = 20 WHERE malzeme_id = $1 AND uretim_emri_id = $2', [yer.hm, a1.id]);
      // A'nın 40'ı boşta: toplam 94 ayrılan 55'i aşar, yine de B'nin işi A'nın malını alamaz.
      assert.deepEqual([await notu(bizim, 40, 34), await notu(anin, 60, 20), await notu(anin, 60, 10)], [true, false, true]);
    });
    test('mal kabul bizim diye düzeltilince müşterinin miktarı hesaptan çıkar', async () => {
      const { a1, bi, anin } = await kur();
      const belge = (await o().sahip.tek<{ id: number }>('SELECT max(id)::int AS id FROM stok_mal_kabul'))!.id;
      await olur(istek('yonetici', 'POST', `/stok/mal-kabuller/${String(belge)}/duzelt`, { satirlar: [{ malzemeId: yer.hm, miktar: '50', konumId: yer.depo.konum }], sahipFirmaId: null }));
      assert.deepEqual([await hak(a1), await hak(bi)], [90, 90]);
      assert.equal((await o().sahip.tek<{ m: number }>('SELECT COALESCE(sum(miktar), 0)::float8 AS m FROM stok_bakiye WHERE parti_id = $1', [anin]))!.m, 0);
      await denge();
    });
    test("aynı anda A'nın ve B'nin işi son bizim miktarı isterse toplam aşılmaz, kilitlenme olmaz", async () => {
      const { a1, a2, bi, bizim } = await kur();
      await ayir(a2, 60);
      const [x, y] = await Promise.all([elleGonder(depodan(a1, bizim, 30)), elleGonder(depodan(bi, bizim, 30))]);
      assert.equal([x, y].filter((s) => s.durum === 200).length, 1, JSON.stringify([x, y]));
      await hepsiAlindi();
      await denge();
    });
    test("malzeme kartı ve lota bağlama: A'nın lotu B'nin işine bağlanmaz, A'nın işine bağlanır", async () => {
      const { a1, bi, anin } = await kur();
      for (const e of [bi, a1]) {
        const id = (await tx((db) => sorgular.istisnaKartiAc(db, { uretimEmriId: e.id, malzemeId: yer.hm, kisiId: kisiler.get('yonetici')! })))!;
        const r = (await o().sahip.tek<{ surum: number; lot: string }>('SELECT r.surum, p.lot_no AS lot FROM stok_refakat_partisi r, stok_parti p WHERE r.id = $1 AND p.id = $2', [id, anin]))!;
        const c = await istek<{ mesaj?: string }>('yonetici', 'POST', `/stok/refakat-partileri/${String(id)}/lota-bagla`, { kod: `LOT:${r.lot}`, surum: r.surum });
        assert.equal(c.durum, e === a1 ? 200 : 409, JSON.stringify(c.govde));
        if (e === bi) assert.match(c.govde.mesaj!, /lotu müşterinin gönderdiği malzeme/);
      }
    });
  });

  describe('müşterinin malından yapılmış parça', () => {
    const urunu = async (e: Emir): Promise<{ malzeme: number; parti: number }> => (await o().sahip.tek<{ malzeme: number; parti: number }>(
      'SELECT e.malzeme_no AS malzeme, p.id::int AS parti FROM uretim_emri e JOIN stok_parti p ON p.uretim_emri_id = e.id AND p.malzeme_id = e.malzeme_no WHERE e.id = $1', [e.id]))!;
    const yap = async (e: Emir, parti: number): Promise<{ malzeme: number; parti: number }> => {
      await getir(e.ist, e, parti, 4);
      await basla(e.id);
      await say(e.id, 2);
      for (const adet of [2, 2]) await op30(e.id, adet);
      await bitir(e.id);
      return urunu(e);
    };
    test("başka müşterinin ve müşterisiz işe verilmez, onun öteki işine verilir; bizimkinden yapılan hepsine", async () => {
      const { a1, a2, bi, stokIsi, bizim, anin } = await kur();
      const b2 = await yap(bi, bizim);
      const u = await yap(a1, anin);
      const ver = (e: Emir, x = u) => tx((db) => sahibininIsineVer(db, x.malzeme, e.id, x.parti));
      for (const e of [bi, stokIsi]) await assert.rejects(ver(e), /müşterinin gönderdiği malzemeden yapıldı/);
      await ver(a2);
      await ver(a1);
      await assert.rejects(tx((db) => artaniSahibininIsineVer(db, a1.id, bi.id)), /işinden artan parça müşterinin gönderdiği malzemeden yapıldı/);
      assert.equal(await tx((db) => artaniSahibininIsineVer(db, a1.id, a2.id)), null);
      const oneri = await tx((db) => oneriIsaretleri(db, [{ sahipFirmaId: null, partiId: u.parti, uretimEmriId: a1.id }], [a2.id, bi.id]));
      assert.deepEqual([oneri({ sahipFirmaId: null, partiId: u.parti }, a2.id), oneri({ sahipFirmaId: null, partiId: u.parti }, bi.id)], [{ once: true }, { onerilmez: true }]);
      for (const e of [a1, stokIsi]) await ver(e, b2);
    });
    test('iki müşterinin malından yapılmış parça ikisinin işine uyarıyla gider, başkasınınkine gitmez, hiçbirine önerilmez', async () => {
      const { a1, a2, bi, stokIsi, anin } = await kur();
      const u = await yap(a1, anin);
      const bnin = await lot(5, b);
      // Yanlışlıkla yazılmış düşüm: B'nin lotu A'nın işinde.
      await o().sahip.sorgu(`WITH f AS (INSERT INTO stok_hareket_fisi (tur, islem_kimligi, kisi_id) VALUES ('cikis', pg_current_xact_id(), $4) RETURNING id),
          h AS (INSERT INTO stok_hareketi (tur, malzeme_id, kaynak_konum_id, miktar, cikis_nedeni, parti_id, parti_secimi, uretim_emri_id, kisi_id) VALUES ('cikis', $1, $2, 1, 'uretime_sarf', $3, 'kisi', $5, $4) RETURNING id),
          x AS (INSERT INTO stok_hareket_fisi_satiri (hareket_id, fis_id) SELECT h.id, f.id FROM h, f)
        UPDATE stok_bakiye SET miktar = miktar - 1 WHERE parti_id = $3`, [yer.hm, yer.depo.konum, bnin, kisiler.get('yonetici'), a1.id]);
      const uyari = (e: Emir) => tx((db) => ikiMusteriliUyarisi(db, u.parti, e.id));
      for (const e of [a2, bi]) {
        await tx((db) => sahibininIsineVer(db, u.malzeme, e.id, u.parti));
        assert.match((await uyari(e))!, /birden çok müşterinin malzemesinden yapıldı/);
        assert.match((await tx((db) => artaniSahibininIsineVer(db, a1.id, e.id)))!, /birden çok müşterinin/);
      }
      await assert.rejects(tx((db) => sahibininIsineVer(db, u.malzeme, stokIsi.id, u.parti)), /müşterinin gönderdiği malzemeden yapıldı/);
      const satir = { sahipFirmaId: null, partiId: u.parti, uretimEmriId: a1.id };
      const oneri = await tx((db) => oneriIsaretleri(db, [satir], [a2.id, bi.id]));
      for (const e of [a2, bi]) assert.deepEqual(oneri(satir, e.id), { onerilmez: true });
      const cikar = async (f: number | null) => (await tx((db) => firmayaCikacaklar(db, [{ partiId: u.parti }, { partiId: null }], f))).map((x) => x.partiId);
      assert.deepEqual([await cikar(a), await cikar(b), await cikar(await firma()), await cikar(null)], [[null, u.parti], [null, u.parti], [null], [null]]);
      const isEmriId = (await o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 10', [a1.id]))!.id;
      assert.match((await tx((db) => girdiMaliUyarisi(db, a1.id, isEmriId)))!, /lotu müşterinin gönderdiği malzeme, bu işte kullanıldı/);
      assert.match((await tx((db) => baskasininMalindanUyarisi(db, [a1.id], a)))!, /başka müşterinin gönderdiği malzemeden/);
    });
  });

  describe('fasondan dönen', () => {
    test("başka kartla dönen, müşterinin lotundan gittiyse söylenir", async () => {
      const { a1, bizim, anin } = await kur();
      const urun = (await o().sahip.tek<{ m: number }>('SELECT malzeme_no AS m FROM uretim_emri WHERE id = $1', [a1.id]))!.m;
      assert.match((await tx((db) => donenMalUyarisi(db, yer.hm, urun, anin)))!, /yalnız o müşterinin işine verin/);
      assert.equal(await tx((db) => donenMalUyarisi(db, yer.hm, urun, bizim)), null);
      assert.equal(await tx((db) => donenMalUyarisi(db, yer.hm, yer.hm, anin)), null);
    });
  });
});
