// 5834: alt parça ya da ürün ayrı bir kaydın kararını beklerken ilk parça kararı onu açmaz (K19, K27); kabulden sonra gelen ret (K13);
// alt iş kısım kısım sayılırken verilen iki karar (K21) ve başka yere çıkan parça (K29). Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { before, describe, test } from 'node:test';
import { kararliAltParcaOrtami } from './alt-parca-karari-ortak.test.ts';
import type { Cift } from './alt-parca-ortak.test.ts';
import { partiKaliteDurumuYap } from './disari.ts';

describe('alt parçanın kararı, ayrı kaydı olan parça', { timeout: 280_000 }, () => {
  const t = kararliAltParcaOrtami('alt_parca_ayrilan');
  const kos = async (c: Cift, dizi: string): Promise<string> => { for (const o of dizi.split(' ')) await t.adim(c, o); return t.hal(c); };
  before(() => t.yeniFreze());

  for (const lotlu of [true, false]) {
    const ad = `lot akışı ${lotlu ? 'açık' : 'kapalı'}`;
    // Sınır dışı ölçümle ayrılan sağlam parça; ilk parçayı bekleyen 5'i kabul edilir, ayrılan kendi kararını bekler.
    // Ayrılanın kabulü üst işe geçer. Hatalı çıkan parça ayrı emre gider, hangi üründe olduğu bilinmez: ürün bekler kalır.
    for (const [karar, sonra] of [['saglam', '6/0/0/0'], ['hatali', '5/0/1/0']] as const) test(`K27 ${ad}: ayrılan ${karar}`, async () => {
      const c = await t.kur(lotlu, 1), yon = (await t.kisi('yonetici')).id, ozet = createHash('sha256').update(`k27 ${ad} ${karar}`).digest('hex');
      await t.sql("INSERT INTO dosya (ozet, boyut, tur, ilk_yukleyen_id) VALUES ($1, 10, 'pdf', $2)", [ozet, yon]);
      const belge = await t.ekle("INSERT INTO belge_merkezi_belge (ad, tur, olusturan_id) VALUES ('ORN resim', 'teknik-resim', $1) RETURNING id", [yon]);
      const resim = await t.ekle("INSERT INTO kalite_merkezi_resim (malzeme_no, tur, merkez_belge_id, ozet, ad, ekleyen_id, guncelleyen_id) VALUES ($1, 'resim', $2, $3, 'ORN resim', $4, $4) RETURNING id", [c.alt.urun, belge, ozet, yon]);
      const balon = await t.ekle("INSERT INTO kalite_merkezi_balon (resim_id, no, nominal, alt, ust, guncelleyen_id) VALUES ($1, 1, 'Ø10', '9.95', '10.05', $2) RETURNING id", [resim, yon]);
      const is = await t.isEmriNo(c.alt.is.id, 20);
      const olcum = await t.ekle(
        "INSERT INTO kalite_merkezi_olcum (balon_id, uretim_emri_id, deger, uygun, kaynak, kisi_id, is_emri_id, makine_id, zaman) SELECT $1, $2, '100', false, 'operator', $3, $4, (SELECT max(makine_id) FROM uretim_sayimi WHERE is_emri_id = $4), clock_timestamp() RETURNING id::int AS id",
        [balon, c.alt.is.id, yon, is]);
      const yol = `/kalite-merkezi/olcum-cevaplari/${String(olcum)}`, g = await t.olur(t.istek<{ ayrilacak: number; kalan: unknown[] }>('yonetici', 'GET', `${yol}/ayirma`));
      await t.olur(t.istek('yonetici', 'POST', yol, { cevap: 'dogru', gorulen: { ayrilacak: g.ayrilacak, kalan: g.kalan } }));
      const iz = [String(g.ayrilacak)], urun = async (dizi: string): Promise<number> => iz.push((await kos(c, dizi)).split(' ')[0]!);
      await urun('u10+6 u20+6 u30+6');
      await urun('Aonay');
      const id = await t.ekle('SELECT id FROM kalite_merkezi_ayirma WHERE olcum_id = $1', [olcum]);
      await t.olur(t.istek('yonetici', 'POST', `/kalite-merkezi/ayirmalar/${String(id)}/karar`, { karar, adet: 1, ...(karar === 'hatali' ? { hurdaNedeniKodu: 'ORN-HN30' } : {}) }));
      iz.push((await t.hal(c)).split(' ')[0]!);
      assert.deepEqual(iz, ['1', '0/0/6/0', '5/0/1/0', sonra]);
    });
  }
  // Alt işte 5 (4) parça varken 6 sayılır; azaltılan bekleyen ya da reddedilen parça yeniden sayılınca yine kendisidir.
  for (const lotlu of [true, false]) for (const [saglam, dizi, beklenen] of [
    [2, 'u10+2 u20+2 u30+2 u10+4 u20+3 u30+3 u10-1 u10+1 u20+1 G u30+1', '2/0/4/0'],
    [3, 'u10?2 Aret Uonay u10+4 u20+2 u30+2 u20+1 u10-2 u10+2 u20+2 u30+3 u20+1 u30+1', '3/0/0/3'],
  ] as const) test(`azaltılıp yeniden sayılan, lot akışı ${lotlu ? 'açık' : 'kapalı'}: ${dizi}`, async () => {
    assert.equal((await kos(await t.kur(lotlu, saglam), dizi)).split(' ')[0], beklenen);
  });
  for (const karar of ['onay', 'ret']) test(`K19: ürünün lotunda açık uygunsuzluk varken alt parçaya ${karar}`, async () => {
    const c = await t.kur(true, 0);
    await kos(c, 'G u10+6 u20+6 u30+6');
    const [l] = await t.sql<{ no: string; emir: string }>(
      'SELECT p.lot_no AS no, e.emir_no AS emir FROM stok_parti p JOIN stok_bakiye b ON b.parti_id = p.id JOIN uretim_emri e ON e.id = p.uretim_emri_id WHERE b.malzeme_id = $1 AND b.miktar > 0', [c.ust.mamul]);
    assert.equal((await t.kaydet(`ORN-K19-${karar}`, { lot: l!.no, emir: l!.emir, etkilenen: '6' })).durum, 200);
    assert.equal(await kos(c, `A${karar}`), '0/0/0/6 e0 d0');
  });
  for (const lotlu of [true, false]) {
    const ad = `lot akışı ${lotlu ? 'açık' : 'kapalı'}`;
    // Alt işin OP 20'si üçer üçer sayılır, her üçü kendi kararını bekler; üst iş her üçü kararından önce sayar.
    for (const g of ['', 'G ']) for (const [ilk, son] of [['onay', 'ret'], ['ret', 'onay']] as const) test(`K21 iki ayrı karar, ${ad}, ${g === '' ? 'taşınmamış' : 'taşınmış'}: önce ${ilk}, sonra ${son}`, async () => {
      const c = await t.temelKur(lotlu, { uretilen: 1, adet: 12 });
      for (const op of [20, 10]) await t.adimaSay(c.alt.is, op, -1);
      for (const op of [10, 20, 30]) await t.adimaBasla(c.ust.is, op);
      await t.adimaSay(c.alt.is, 10, 6);
      for (const karar of [ilk, son]) {
        await t.adimaSay(c.alt.is, 20, 3, true);
        await kos(c, `${g}u10+3 u20+3 u30+3`);
        await t.kararVer(c.alt.is, 20, karar);
      }
      assert.equal((await t.hal(c)).split(' ')[0], '3/0/0/3');
      await t.defter();
    });
    test(`K29 alt işin tek sağlam parçası çıkmış, üst iş bekleyen 3'ü almışken ret (${ad})`, async () => {
      const c = await t.kur(lotlu, 3);
      await t.teslimAl(await t.gonder(c, 'karar_bekliyor', 3, null, { istasyonId: c.ust.yer.id }), 3);
      await kos(c, 'u10+3 u20+3 u30+3');
      await t.o().sahip.sorgu('DELETE FROM stok_rezerve WHERE uretim_emri_id = $1 AND malzeme_id = $2', [c.ust.is.id, c.alt.urun]);
      await t.olur(t.istek('yonetici', 'POST', '/stok/cikis', { malzemeId: c.alt.urun, konumId: c.alt.konum, partiId: c.alt.parti, miktar: '1', cikisNedeni: 'diger', aciklama: 'ORN çıkış', kaliteDurumu: 'serbest' }));
      await t.kararVer(c.alt.is, 10, 'ret');
      assert.equal((await t.hal(c)).split(' ')[0], '0/0/0/3');
      await t.defter();
    });
    // Önce karar almış parça üst işte işlenmiş diye, sonradan kaybolan bulunmuş sayılmaz.
    for (const g of ['G ', '']) test(`K22 kararı verilmişten sonraki 3 parça kaybolunca ret bulunamadı der (${ad}, ${g === '' ? 'taşınmamış' : 'taşınmış'})`, async () => {
      const c = await t.temelKur(lotlu, { uretilen: 1, adet: 12 });
      for (const op of [20, 10]) await t.adimaSay(c.alt.is, op, -1);
      for (const op of [10, 20, 30]) await t.adimaBasla(c.ust.is, op);
      await t.adimaSay(c.alt.is, 10, 6);
      await t.adimaSay(c.alt.is, 20, 3, true);
      await kos(c, `${g}u10+3 u20+3 u30+3`);
      assert.doesNotMatch(await t.kararVer(c.alt.is, 20, 'onay'), /bulunamadı/);
      await t.adimaSay(c.alt.is, 20, 3, true);
      const kisi = (await t.kisi('yonetici')).id;
      await t.tx((db) => partiKaliteDurumuYap(db, kisi, { partiId: c.alt.parti, hedef: 'red', aciklama: 'ORN elle', satirlar: [{ konumId: c.alt.konum, statuId: null, kaliteDurumu: 'karar_bekliyor', miktar: '3' }] }));
      await t.olur(t.istek('yonetici', 'POST', '/stok/cikis', { malzemeId: c.alt.urun, konumId: c.alt.konum, partiId: c.alt.parti, miktar: '3', cikisNedeni: 'fire', aciklama: 'ORN çıkış', kaliteDurumu: 'red' }));
      assert.match(await t.kararVer(c.alt.is, 20, 'ret'), /^3 adet stokta bulunamadı/);
      assert.equal((await t.hal(c)).split(' ')[0], '3/0/0/0');
      await t.defter();
    });
    for (const g of ['G ', '']) for (const karar of ['onay', 'ret'] as const) test(`üst işte işlenen parça bulunamadı denmez (${ad}, ${karar}, ${g === '' ? 'taşınmamış' : 'taşınmış'})`, async () => {
      const c = await t.kur(lotlu, 0);
      await kos(c, `${g}u10+6 u20+6 u30+6`);
      assert.doesNotMatch(await t.kararVer(c.alt.is, 10, karar), /bulunamadı/);
    });
  }
  // Kabul edilen adımın ilk parçasına ikinci karar yazılmaz; lotun sonradan reddi, kabulden önce ya da sonra sayılmış olsa da aynı işler.
  test('K13: kabulden sonra lot reddedilince kararın sayımdan önce ya da sonra verilmesi fark etmez', async () => {
    const yonetici = (await t.kisi('yonetici')).id, sonuc: string[][] = [];
    for (const dizi of ['u10+6 u20+6 u30+6 Aonay', 'Aonay u10+6 u20+6 u30+6']) {
      const c = await t.kur(true, 0), iz = [await kos(c, dizi)];
      await t.tx((db) => partiKaliteDurumuYap(db, yonetici, { partiId: c.alt.parti, hedef: 'red', aciklama: 'ORN ret', satirlar: [{ konumId: c.alt.konum, statuId: null, kaliteDurumu: 'serbest', miktar: '6' }] }));
      sonuc.push([...iz, await t.hal(c), await kos(c, 'G')]);
    }
    assert.deepEqual(sonuc[0], sonuc[1]);
  });
});
