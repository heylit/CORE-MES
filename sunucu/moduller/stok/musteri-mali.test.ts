import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Emir } from './karar-eksisi-ortak.test.ts';
import { YOLLAR, baskaIsOrtami, type Istek } from './baska-is-hammaddesi-ortak.test.ts';
import type { HareketCevabi, MusteriMallariCevabi, ToplamaAyrintiCevabi, UretimeVerCevabi } from '#paylasilan/sozlesme/stok.ts';
import { emirlerinMusterileri, girdiMusteriMaliUyarisi, sahibininIsiMi, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import { ayirmayiGeriVer, emirBittiYansit, kartSahibiEngeli, musterisiDegisirken } from './disari.ts';
import { musteriFazlasiIletisi, musteriMaliIletisi } from './kurallar.ts';
import { bekleyenlereDagit } from './servis/rezerve.ts';
import { baskaIsinMaliUyarisi, baskasininMalindanUyarisi, sahibininIsineVer, sayimMaliUyarisi } from './servis/musteri-mali.ts';

// 5459: bütün miktarı müşterinin olan kart yalnız o müşterinin işine verilir; olmuş işin kaydı durmaz, uyarır. Veriler uydurmadır (ORN-).
describe('müşterinin malı: kural', () => {
  test('mal yalnız tek müşterisi olan ve o müşteriye giden işindir', () => {
    assert.deepEqual([[1], [2], [], [1, 2], [2, 1]].map((m) => sahibininIsiMi(1, m)), [true, false, false, false, false]);
  });
  test('ileti nedeni söyler, müşterinin adını yazmaz', () => {
    assert.match(musteriMaliIletisi('ORN-1', 'UE-1', 0), /UE-1 işinin müşterisi yok/);
    assert.match(musteriMaliIletisi('ORN-1', 'UE-1', 1), /UE-1 başka müşterinin işi/);
    assert.match(musteriMaliIletisi('ORN-1', 'UE-1', 2), /UE-1 birden çok müşteriye gidiyor/);
    assert.match(girdiMusteriMaliUyarisi(['ORN-1'], 2), /iş birden çok müşteriye gidiyor/);
    assert.match(musteriFazlasiIletisi('UE-1', '2', ['ORN-1']), /fazla çıkan 2 adet/);
  });
});

describe('stok: müşterinin malı başka işe verilmez (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { basla, denge, elleGonder, getir, gitti, ham, hepsiAlindi, isler, istek, kisi, kisiler, kolAyir, lotsuzGiris, no, o, olur, op30, say, sepete, tx, yer, yol, yeniLot } = baskaIsOrtami('stok_musteri_mali');
  let sira = 0;
  const firma = async (): Promise<number> => (await o().sahip.tek<{ id: number }>(
    "INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ($1, 'musteri', $2) RETURNING id", [`ORN Müşteri ${String(sira += 1)}`, kisiler.get('yonetici')]))!.id;
  const proje = async (firmaId: number | null): Promise<number> => (await o().sahip.tek<{ id: number }>(
    'INSERT INTO projeler_proje (kod, ad, firma_id, olusturan_id) VALUES ($1, $1, $2, $3) RETURNING id', [`ORN.MM${String(sira += 1)}`, firmaId, kisiler.get('yonetici')]))!.id;
  const musterisi = async (e: Emir, firmaId: number | null): Promise<number> => {
    const p = await proje(firmaId);
    await o().sahip.sorgu('UPDATE uretim_emri SET proje_id = $2, siparis_satiri_id = NULL WHERE id = $1', [e.id, p]);
    return p;
  };
  // tedarik: null kartı yeniden bizim yapar.
  const sahibi = (firmaId: number | null, tedarik: unknown = ['Müşteri malzemesi'], kart = yer.hm) => o().sahip.sorgu(
    `UPDATE malzeme_katalog_karti SET sahip_firma_id = $2, kayit = jsonb_set(kayit, '{g}', COALESCE(kayit -> 'g', '{}'::jsonb) || jsonb_build_object('tedarik', $3::jsonb)) WHERE no = $1`,
    [kart, firmaId, JSON.stringify(firmaId === null ? [] : tedarik)]);
  // A'nın malı; iş A'nın, B'nin ve müşterisiz.
  const kur = async (): Promise<{ a: number; b: number; ai: Emir; bi: Emir; stokIsi: Emir }> => {
    await sahibi(null);
    const [ai, bi, stokIsi] = await isler([4, 4, 4]) as [Emir, Emir, Emir];
    const [a, b] = [await firma(), await firma()];
    await musterisi(ai, a);
    await musterisi(bi, b);
    await sahibi(a);
    return { a, b, ai, bi, stokIsi };
  };
  const tipNo = async (): Promise<number> => (await o().sahip.tek<{ id: number }>('SELECT operasyon_tipi_id AS id FROM uretim_emirleri_is_emri WHERE operasyon_tipi_id IS NOT NULL ORDER BY id LIMIT 1'))!.id;
  const depodan = (e: Emir, miktar = '4'): Istek => ({ kaynak: yer.depo, hedef: e.ist, parti: e.parti, miktar, is: e });

  for (const ad of YOLLAR.filter((x) => x !== 'sepet')) {
    test(`${ad}: A'nın malı B'nin işine ve müşterisiz işe gitmez, iz kalmaz; A'nın işine gider`, async () => {
      const { ai, bi, stokIsi } = await kur();
      for (const [e, neden] of [[bi, 'başka müşterinin işi'], [stokIsi, 'işinin müşterisi yok']] as const) {
        const s = await yol(ad)(depodan(e)).catch((h: unknown) => ({ durum: 409, teslim: 0, soru: null, mesaj: String(h) }));
        assert.deepEqual([s.durum, s.teslim, s.soru], [409, 0, null], s.mesaj);
        assert.match(s.mesaj, new RegExp(neden));
        assert.ok(!s.mesaj.includes('ORN Müşteri'), 'müşterinin adı yazılmaz');
        assert.deepEqual(await ham(e.ist), []);
      }
      gitti(await yol(ad)(depodan(ai)));
      await hepsiAlindi();
      assert.deepEqual(await ham(ai.ist), [4]);
      await denge();
    });
  }
  test('birlikte seçilen kart ve sahibi yazılmamış kart bugünkü gibi her işe gider', async () => {
    const { a, bi, stokIsi } = await kur();
    await sahibi(a, ['Satın alma', 'Müşteri malzemesi']);
    gitti(await elleGonder(depodan(bi)));
    await sahibi(null, ['Müşteri malzemesi']);
    await o().sahip.sorgu(`UPDATE malzeme_katalog_karti SET kayit = jsonb_set(kayit, '{g,tedarik}', '["Müşteri malzemesi"]') WHERE no = $1`, [yer.hm]);
    gitti(await elleGonder(depodan(stokIsi)));
    await hepsiAlindi();
  });
  test('ayırma: kendiliğinden ayırma uymayan işe hiç ayırmaz, uyana ayırır; engeli olan sahip değişikliğini bildirir', async () => {
    const { a, b, ai, bi } = await kur();
    await o().sahip.sorgu('DELETE FROM stok_rezerve WHERE malzeme_id = $1', [yer.hm]);
    // B'nin işi önce teslimlidir: sıra onda dursaydı A'ya da ayrılmazdı.
    await o().sahip.sorgu("UPDATE uretim_emri SET teslim = CASE id WHEN $1 THEN current_date + 1 ELSE current_date + 9 END WHERE id = ANY($2::int[])", [bi.id, [ai.id, bi.id]]);
    await tx((db) => bekleyenlereDagit(db, kisiler.get('yonetici')!, [yer.hm], { onde: new Map([[yer.hm, new Set([ai.id, bi.id])]]), haric: new Map() }));
    assert.deepEqual(await o().sahip.sorgu('SELECT uretim_emri_id AS e, miktar::float8 AS m FROM stok_rezerve WHERE malzeme_id = $1', [yer.hm]), [{ e: ai.id, m: 4 }]);
    await assert.rejects(tx((db) => sahibininIsineVer(db, yer.hm, bi.id)), /başka müşterinin işi/);
    await tx((db) => sahibininIsineVer(db, yer.hm, ai.id));
    await o().sahip.sorgu('DELETE FROM stok_rezerve WHERE malzeme_id = $1', [yer.hm]);
    await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, uretim_emri_id, miktar) VALUES ($1, $2, 2)', [yer.hm, ai.id]);
    assert.deepEqual(await tx((db) => kartSahibiEngeli(db, yer.hm, a)), { stokta: true, tersEmirler: [], baskaninLotu: null, lotsuz: false });
    assert.deepEqual(await tx((db) => kartSahibiEngeli(db, yer.hm, b)), { stokta: true, tersEmirler: [await no(ai)], baskaninLotu: null, lotsuz: false });
    await o().sahip.sorgu('DELETE FROM stok_rezerve WHERE malzeme_id = $1', [yer.hm]);
  });
  test('kol ana işinin müşterisini taşır; müşterisi yazılmamış projede işin müşterisi yoktur', async () => {
    const { a, ai, stokIsi } = await kur();
    const kol = await kolAyir(ai.id, 1);
    await musterisi(stokIsi, null);
    assert.deepEqual(await tx((db) => emirlerinMusterileri(db, [ai.id, kol, stokIsi.id])), new Map([[ai.id, [a]], [kol, [a]], [stokIsi.id, []]]));
  });
  test('siparişi ve projesi olmayan iş müşterisini bağlı olduğu işten alır: üst iş, beslediği iş, ana iş, telafinin kaynağı', async () => {
    const { a, ai, stokIsi } = await kur();
    const GERI_AL = new Error('ORN geri al');
    // Bağ kuran işlerin öteki alanları burada kurulmaz; kısıtlar işlemle birlikte geri gelir.
    await assert.rejects(o().sahip.tx(async (db) => {
      await db.sorgu('ALTER TABLE uretim_emri DISABLE TRIGGER USER');
      for (const k of await db.sorgu<{ ad: string }>("SELECT conname AS ad FROM pg_constraint WHERE conrelid = 'uretim_emri'::regclass AND contype = 'c'")) await db.sorgu(`ALTER TABLE uretim_emri DROP CONSTRAINT ${k.ad}`);
      await db.sorgu('UPDATE uretim_emri SET proje_id = NULL, siparis_satiri_id = NULL WHERE id = $1', [stokIsi.id]);
      const bul = async () => (await emirlerinMusterileri(db, [stokIsi.id])).get(stokIsi.id);
      for (const bag of ['ust_emir_id', 'besledigi_emir_id', 'parca_emir_id', 'telafi_kaynak_emir_id']) {
        assert.deepEqual(await bul(), [], bag);
        await db.sorgu(`UPDATE uretim_emri SET ${bag} = $2 WHERE id = $1`, [stokIsi.id, ai.id]);
        assert.deepEqual(await bul(), [a], bag);
        await db.sorgu(`UPDATE uretim_emri SET ${bag} = NULL WHERE id = $1`, [stokIsi.id]);
      }
      throw GERI_AL;
    }), GERI_AL);
  });
  test('işin müşterisi değişirken ters düşen ayırma yazmayı durdurur; önceden ters olan durdurmaz', async () => {
    const { a, b, ai, bi } = await kur();
    await o().sahip.sorgu('DELETE FROM stok_rezerve WHERE malzeme_id = $1', [yer.hm]);
    await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, uretim_emri_id, miktar) VALUES ($1, $2, 2), ($1, $3, 1)', [yer.hm, ai.id, bi.id]);
    const firmaYaz = (e: Emir, f: number) => tx((db) => musterisiDegisirken(db, async () => {
      await db.sorgu('UPDATE projeler_proje SET firma_id = $2 WHERE id = (SELECT proje_id FROM uretim_emri WHERE id = $1)', [e.id, f]);
    }));
    await assert.rejects(firmaYaz(ai, b), /başka müşterinin malzemesi ayrılmış/);
    assert.deepEqual((await tx((db) => emirlerinMusterileri(db, [ai.id]))).get(ai.id), [a], 'geri alındı');
    await firmaYaz(bi, await firma());
    await firmaYaz(bi, a);
    await o().sahip.sorgu('DELETE FROM stok_rezerve WHERE malzeme_id = $1', [yer.hm]);
  });
  test('B\'nin işinde A\'nın çubuğuyla sayım yazılır ve uyarır; A\'nın işinde uyarmaz', async () => {
    const { a, ai, bi } = await kur();
    await sahibi(null);
    for (const e of [ai, bi]) await getir(e.ist, e, e.parti, 4);
    await sahibi(a);
    for (const e of [ai, bi]) await basla(e.id);
    await say(ai.id, 1);
    await say(bi.id, 1);
    assert.equal(await tx((db) => baskaIsinMaliUyarisi(db, [yer.hm], ai.id)), null);
    assert.match((await tx((db) => baskaIsinMaliUyarisi(db, [yer.hm], bi.id)))!, /başka müşterinin işi/);
    const adim = async (e: Emir) => (await o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 10', [e.id]))!.id;
    for (const sayim of ['saglam', 'hurda'] as const) {
      assert.match((await tx(async (db) => sayimMaliUyarisi(db, { uretimEmriId: bi.id, isEmriId: await adim(bi), fark: '1' }, sayim)))!, /başka müşterinin işi/);
      assert.equal(await tx(async (db) => sayimMaliUyarisi(db, { uretimEmriId: ai.id, isEmriId: await adim(ai), fark: '1' }, sayim)), null);
    }
    assert.deepEqual([await ham(ai.ist), await ham(bi.ist)], [[3], [3]], 'ikisi de stoktan düştü');
    await denge();
  });
  test('A\'nın çubuğundan siparişten fazla çıkan parça ve başka firmaya giden parça söylenir; sayım durmaz', async () => {
    const { a, b, ai } = await kur();
    await getir(ai.ist, ai, ai.parti, 4);
    await basla(ai.id);
    await say(ai.id, 3);
    for (const adet of [3, 3]) await op30(ai.id, adet);
    const isEmriId = (await o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira DESC LIMIT 1', [ai.id]))!.id;
    const uyari = (sayim: 'saglam' | 'hurda', fark = '1') => tx((db) => sayimMaliUyarisi(db, { uretimEmriId: ai.id, isEmriId, fark }, sayim));
    assert.equal(await uyari('saglam'), null, 'adedin içindeki parça uyarmaz');
    await o().sahip.sorgu('UPDATE uretim_emri SET adet = 2 WHERE id = $1', [ai.id]);
    assert.match((await uyari('saglam'))!, /fazla çıkan 1 adet/);
    assert.deepEqual([await uyari('hurda'), await uyari('saglam', '-1')], [null, null]);
    assert.match((await tx((db) => baskasininMalindanUyarisi(db, [ai.id], b)))!, /başka müşterinin gönderdiği malzemeden yapıldı/);
    assert.equal(await tx((db) => baskasininMalindanUyarisi(db, [ai.id], a)), null);
    await denge();
  });
  test('emir açılırken girdisi başka müşterinin malıysa söylenir, emir yine açılır; kendi işinde söylenmez', async () => {
    const { ai, bi } = await kur();
    const ac = async (ornek: Emir): Promise<string[]> => {
      const e = (await o().sahip.tek<{ p: number; m: number; r: number }>('SELECT proje_id AS p, malzeme_no AS m, (SELECT max(id) FROM rota_revizyonu WHERE malzeme_id = malzeme_no) AS r FROM uretim_emri WHERE id = $1', [ornek.id]))!;
      const [planlama, tip] = [await kisi('planlama_proje'), await tipNo()];
      return (await tx((db) => uretimEmriAc(db, planlama, {
        projeId: e.p, malzemeNo: e.m, adet: 1, teslim: null, kaynakRotaRevizyonId: e.r,
        isEmirleri: [{ sira: 1, opNo: 10, ad: 'Adım 10', operasyonTipiId: tip, kaynak: { tur: 'makine', id: ornek.ist.makine }, bilesenler: [{ malzemeNo: yer.hm, miktar: '1' }], ayarSuresiDk: '10', birimSureDk: '1',
          terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [] }],
      }))).uyarilar.filter((u) => /müşteri/.test(u));
    };
    assert.deepEqual(await ac(ai), []);
    assert.match((await ac(bi)).join('|'), /başka müşteri/);
  });
  test('projenin müşterisi değiştirilirken uç, işine ayrılmış müşteri malını korur', async () => {
    const { a, b, ai } = await kur();
    await o().sahip.sorgu('DELETE FROM stok_rezerve WHERE malzeme_id = $1', [yer.hm]);
    await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, uretim_emri_id, miktar) VALUES ($1, $2, 1)', [yer.hm, ai.id]);
    const p = (await o().sahip.tek<{ id: number }>('SELECT proje_id AS id FROM uretim_emri WHERE id = $1', [ai.id]))!.id;
    const guncelle = async (firmaId: number) => {
      const v = await olur(istek<{ ad: string; baslangic: null; bitis: null; aciklama: null; durum: string; surum: number }>('yonetici', 'GET', `/projeler/${String(p)}`));
      return istek<{ mesaj?: string }>('yonetici', 'POST', `/projeler/${String(p)}/guncelle`, { ad: v.ad, firmaId, baslangic: v.baslangic, bitis: v.bitis, aciklama: v.aciklama, durum: v.durum, surum: v.surum });
    };
    const r = await guncelle(b);
    assert.deepEqual([r.durum, /başka müşterinin malzemesi ayrılmış/.test(r.govde.mesaj ?? '')], [409, true], JSON.stringify(r.govde));
    assert.equal((await o().sahip.tek<{ f: number }>('SELECT firma_id AS f FROM projeler_proje WHERE id = $1', [p]))!.f, a);
    await o().sahip.sorgu('DELETE FROM stok_rezerve WHERE malzeme_id = $1', [yer.hm]);
    await olur(guncelle(b));
  });
  test('elle çıkış: sevk ve başka işe sarf reddedilir; "Müşteriye iade" ve fire yazılır', async () => {
    const { ai, bi } = await kur();
    const l = await yeniLot();
    const cikis = (g: object) => istek<HareketCevabi>('yonetici', 'POST', '/stok/cikis', { malzemeId: yer.hm, konumId: yer.depo.konum, partiId: l, miktar: '1', ...g });
    const sevk = await cikis({ cikisNedeni: 'sevk' });
    assert.equal(sevk.durum, 409);
    assert.match(sevk.govde.mesaj ?? '', /Müşteriye iade/);
    assert.equal((await cikis({ cikisNedeni: 'uretime_sarf', uretimEmriId: bi.id })).durum, 409);
    await olur(cikis({ cikisNedeni: 'uretime_sarf', uretimEmriId: ai.id }));
    await olur(cikis({ cikisNedeni: 'diger', aciklama: 'Müşteriye iade' }));
    assert.equal((await olur(cikis({ cikisNedeni: 'fire' }))).uyari, undefined);
    assert.match((await olur(cikis({ cikisNedeni: 'fire', uretimEmriId: bi.id }))).uyari ?? '', /başka müşterinin işi/, 'olmuş fire yazılır, söylenir');
    await sahibi(null);
    await olur(cikis({ cikisNedeni: 'sevk' }));
  });
  test('toplama listesi: B\'nin isteği ve hedefsiz kalem reddedilir', async () => {
    const { a, bi } = await kur();
    await sahibi(null);
    const i = await olur(istek<{ istek: { id: number } }>('yonetici', 'POST', '/stok/malzeme-istekleri/ac', {
      malzemeId: yer.hm, miktar: '4', istasyonId: bi.ist.id, kaynakIstasyonId: null, uretimEmriId: bi.id, not: null, kaynakKimligi: crypto.randomUUID() }));
    await sahibi(a);
    const ac = (g: object) => istek<ToplamaAyrintiCevabi>('yonetici', 'POST', '/stok/toplamalar', { ad: 'ORN liste', ...g });
    const r = await ac({ istekIdler: [i.istek.id], hedef: { istasyonId: bi.ist.id } });
    assert.deepEqual([r.durum, /başka müşterinin işi/.test(r.govde.mesaj ?? '')], [409, true], JSON.stringify(r.govde));
    await lotsuzGiris();
    const s = await ac({ kalemler: [{ malzemeId: yer.hm, miktar: '1' }], hedef: null });
    assert.deepEqual([s.durum, /elle sevk edilmez/.test(s.govde.mesaj ?? '')], [409, true], JSON.stringify(s.govde));
  });
  test('B\'nin işi A\'nın malını istasyondan ve depodan isteyemez; bekleyenler listesinde görünmez', async () => {
    const { ai, bi } = await kur();
    for (const [e, durum] of [[bi, 409], [ai, 200]] as const) {
      const iste = await istek<{ mesaj?: string }>('yonetici', 'POST', '/stok/teslim-kutusu/is-malzemeleri/iste', {
        istasyonId: e.ist.id, uretimEmriId: e.id, opNo: 10, malzemeId: yer.hm, kaynakKonumId: null, buEmrin: null, kaynakKimligi: crypto.randomUUID() });
      assert.equal(iste.durum, durum, JSON.stringify(iste.govde));
    }
    const ac = await istek<{ mesaj?: string }>('yonetici', 'POST', '/stok/malzeme-istekleri/ac', {
      malzemeId: yer.hm, miktar: '1', istasyonId: bi.ist.id, kaynakIstasyonId: null, uretimEmriId: bi.id, not: null, kaynakKimligi: crypto.randomUUID() });
    assert.deepEqual([ac.durum, /başka müşterinin işi/.test(ac.govde.mesaj ?? '')], [409, true], JSON.stringify(ac.govde));
    const kabul = (await o().sahip.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
    const lot = await yeniLot(kabul);
    const bakiye = (await o().sahip.tek<{ id: number }>('SELECT id::int AS id FROM stok_bakiye WHERE parti_id = $1 AND konum_id = $2', [lot, kabul]))!.id;
    const bekleyen = async () => (await olur(istek<UretimeVerCevabi>('yonetici', 'GET', `/stok/uretime-ver/${String(bakiye)}`))).emirler.map((e) => e.emirId).filter((id) => id === ai.id || id === bi.id);
    assert.deepEqual(await bekleyen(), [ai.id]);
    await sahibi(null);
    assert.deepEqual((await bekleyen()).sort((x, y) => x - y), [ai.id, bi.id].sort((x, y) => x - y), 'bizim malımız ikisine de verilir');
  });
  test('sepet: müşterinin malı elle sevk edilmez, B\'nin işine sarf edilmez ve kartına dönüşmez', async () => {
    const { a, ai, bi } = await kur();
    const satir = async () => sepete({ ...depodan(bi, '1'), parti: await yeniLot() }, 'yonetici');
    const dus = (g: object) => istek<{ mesaj?: string }>('yonetici', 'POST', '/stok/sepet/stoktan-dus', g);
    const kart = (sepetSatirId: number, e: Emir) => istek<{ mesaj?: string }>('yonetici', 'POST', '/stok/refakat-partileri/ac', { uretimEmriId: e.id, sepetSatirId });
    const s = await satir();
    for (const g of [{ cikisNedeni: 'sevk' }, { cikisNedeni: 'uretime_sarf', uretimEmriId: bi.id }]) assert.equal((await dus(g)).durum, 409, JSON.stringify(g));
    const ret = await kart(s, bi);
    assert.deepEqual([ret.durum, /başka müşterinin işi/.test(ret.govde.mesaj ?? '')], [409, true], JSON.stringify(ret.govde));
    assert.equal((await dus({ cikisNedeni: 'diger', aciklama: 'Müşteriye iade' })).durum, 200);
    await sahibi(null);
    await sahibi(a);
    assert.equal((await kart(await satir(), ai)).durum, 200);
  });
  test('bitiş geri alınınca kalkan ayırma, kart bu arada başka müşteriye yazıldıysa geri gelmez', async () => {
    const { a, b, ai } = await kur();
    const rezerve = async () => (await o().sahip.sorgu<{ m: number }>('SELECT miktar::float8 AS m FROM stok_rezerve WHERE malzeme_id = $1', [yer.hm])).map((x) => x.m);
    const olay = { uretimEmriId: ai.id, kisiId: kisiler.get('yonetici')! };
    for (const [sahip, sonuc, kalan] of [[b, 'eksik', []], [a, 'tam', [2]]] as const) {
      await o().sahip.sorgu('DELETE FROM stok_rezerve WHERE malzeme_id = $1', [yer.hm]);
      await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, uretim_emri_id, miktar) VALUES ($1, $2, 2)', [yer.hm, ai.id]);
      await tx((db) => emirBittiYansit(db, olay));
      assert.deepEqual(await rezerve(), []);
      await sahibi(sahip);
      assert.equal(await tx((db) => ayirmayiGeriVer(db, olay)), sonuc);
      assert.deepEqual(await rezerve(), [...kalan]);
    }
    await o().sahip.sorgu('DELETE FROM stok_rezerve WHERE malzeme_id = $1', [yer.hm]);
  });
  test('stok ekranının işareti: müşterileri gören adı, görmeyen yalnız işareti alır', async () => {
    const { a } = await kur();
    const ad = (await o().sahip.tek<{ ad: string }>('SELECT ad FROM musteri_tedarikci_firma WHERE id = $1', [a]))!.ad;
    assert.deepEqual((await olur(istek<MusteriMallariCevabi>('yonetici', 'GET', '/stok/musteri-mallari'))).mallar, [{ malzemeId: yer.hm, musteri: ad }]);
    await o().sahip.sorgu("DELETE FROM rol_islemi WHERE islem = 'musteri-tedarikci.oku' AND rol_id IN (SELECT rol_id FROM kisi_rolu WHERE kisi_id = $1)", [kisiler.get('depo')]);
    assert.deepEqual((await olur(istek<MusteriMallariCevabi>('depo', 'GET', '/stok/musteri-mallari'))).mallar, [{ malzemeId: yer.hm, musteri: null }]);
    await sahibi(a, ['Satın alma', 'Müşteri malzemesi']);
    assert.deepEqual((await olur(istek<MusteriMallariCevabi>('yonetici', 'GET', '/stok/musteri-mallari'))), { mallar: [], partiler: [] });
  });
});
