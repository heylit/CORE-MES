// 4877 D3c: sınır dışı ölçümün "doğru" denmesiyle parça kalite kararına ayrılır; sayım ve stok birlikte değişir (KURGU K satırları). Veriler uydurmadır.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { olcumAyirmasiOrtami } from './olcum-ayirmasi-ortak.test.ts';

describe('sınır dışı ölçümde parça ayırma (4877 D3c; gerçek PostgreSQL)', () => {
  const { alindi, ayrinti, basla, bitir, cevapla, dogru, dus, emirAc, gonder, isEmriNo, istek, kalite, karar, liste, makineEkle, o, olc, olur, onizle, ret, say, sayim, yer, yeniFreze } = olcumAyirmasiOrtami('olcum_ayirma');
  // OP 10'da `adet` parça sayılmış iş.
  const sayilan = async (adet: number) => { await yeniFreze(); const e = await emirAc(35); await basla(e.id); await say(e.id, adet); return e; };
  const bekleyenler = async (id: number): Promise<number> => (await ayrinti(id)).acik;

  test('K1: 10. parça uygun, 30da sınır dışı; aradaki 20 parça ayrılır, sayım ve stok birlikte değişir', async () => {
    await yeniFreze();
    const e = await emirAc(35);
    await basla(e.id);
    await say(e.id, 10);
    await olc(e, true);
    await say(e.id, 12);
    await say(e.id, 8);
    // K21: makine durmaz; işin durumu, terminal olayları ve bildirimler aynı kalır.
    const calisma = async () => o().vt.tek(
      `SELECT (SELECT durum FROM uretim_emirleri_is_emri WHERE id = $1) AS durum, (SELECT count(*)::int FROM uretim_olayi) AS olay, (SELECT count(*)::int FROM emir_adimi_olayi) AS adim,
              (SELECT count(*)::int FROM bildirim_kaydi) AS bildirim`, [await isEmriNo(e.id, 10)]);
    const olcum = await olc(e, false);
    const once = await calisma();
    const a = await dogru(olcum);
    assert.deepEqual(await calisma(), once);
    assert.deepEqual([a.ayrilacak, a.kalan, a.neden, a.baskaMakine, a.yerler.map((y) => y.adet)], [20, [], null, false, [20]]);
    assert.deepEqual([await sayim(e), await kalite()], [[10, 0, 20, 0, 0], [10, 20, 0]]);
    const [satir, ...baska] = await liste(e);
    assert.deepEqual([baska.length, satir!.acik, satir!.sonradanSayilan, satir!.opNo, satir!.balonNo, satir!.neden, satir!.kalan], [0, 20, 0, 10, 1, null, []]);
  });

  test('K2: aralık ölçülen balonundur; hiç uygunu olmayan balonda makinenin ilk sayımından başlar', async () => {
    const e = await sayilan(20);
    await olc(e, true, { balon: 1 });
    await say(e.id, 10);
    assert.equal((await dogru(await olc(e, false, { balon: 2 }))).ayrilacak, 30);
    assert.deepEqual([await sayim(e), await kalite()], [[0, 0, 30, 0, 0], [0, 30, 0]]);
  });

  test('K3: uygun ölçümle aynı andaki toplu sayım bütünüyle ayrılır; başka makinenin sayımı ayrılmaz ve söylenir (K29)', async () => {
    const e = await sayilan(5);
    await say(e.id, 10);
    const an = (await o().vt.tek<{ z: string }>("SELECT to_json(max(zaman)) #>> '{}' AS z FROM uretim_sayimi WHERE emir_id = $1", [e.id]))!.z;
    await olc(e, true, { an });
    await say(e.id, 3);
    await o().sahip.sorgu(`INSERT INTO uretim_sayimi (emir_id, is_emri_id, istasyon_id, kisi_id, tur, adet, duzeltme, makine_id)
      SELECT emir_id, is_emri_id, istasyon_id, kisi_id, tur, 0 + 1, false, $2 FROM uretim_sayimi WHERE emir_id = $1 ORDER BY id LIMIT 1`, [e.id, await makineEkle(e.ist.id)]);
    const g = await onizle(await olc(e, false));
    assert.deepEqual([g.ayrilacak, g.baskaMakine], [13, true]);
  });

  test('K4, K5: sonraki adımın kullandığı ve yoldaki parça ayrılmaz, yeriyle söylenir', async () => {
    const e = await sayilan(20);
    await bitir(e.id);
    await alindi(await gonder(e, 15), 15);
    await basla(e.id);
    await say(e.id, 15);
    await gonder(e, 2);
    const a = await dogru(await olc(e, false));
    assert.deepEqual([a.ayrilacak, a.kalan], [3, [{ yer: 'sonraki-adim', adet: 15 }, { yer: 'yolda', adet: 2 }]]);
    assert.deepEqual([await sayim(e), await kalite(e.ist.konum)], [[17, 0, 3, 0, 0], [2, 3, 0]]);
    const [satir] = await liste(e);
    assert.deepEqual([satir!.acik, satir!.kalan], [3, a.kalan]);
    const kapanis = await o().vt.tek<{ n: number }>('SELECT saglam_adet AS n FROM uretim_emirleri_is_emri WHERE id = $1', [await isEmriNo(e.id, 10)]);
    assert.equal(kapanis!.n, 17, 'K42: bitmiş adımın kapanış adedi ayrılan kadar düşer');
    await olur(karar(a.id, { karar: 'saglam', adet: 3 }));
    assert.equal((await o().vt.tek<{ n: number }>('SELECT saglam_adet AS n FROM uretim_emirleri_is_emri WHERE id = $1', [await isEmriNo(e.id, 10)]))!.n, 20);
    assert.deepEqual([await sayim(e), await kalite(e.ist.konum)], [[20, 0, 0, 0, 0], [5, 0, 0]]);
    assert.deepEqual((await liste(e)).map((x) => [x.acik, x.kalan]), [[0, a.kalan]], 'ayrılamayanlar kapatılana dek satır kalır');
    await olur(karar(a.id, { karar: 'incelendi', gerekce: 'ORN bulundu, ölçüldü' }));
    assert.deepEqual(await liste(e), []);
    await ret(karar(a.id, { karar: 'incelendi', gerekce: 'ORN' }), 409, /Kapatılacak ayrılmamış parça yok/);
  });

  test('K22d: sonraki istasyonun teslim aldığı, işlemediği parça orada ayrılır', async () => {
    const e = await sayilan(10);
    await alindi(await gonder(e, 7), 7);
    const a = await dogru(await olc(e, false));
    assert.deepEqual([a.ayrilacak, a.kalan, a.yerler.map((y) => y.adet).sort()], [10, [], [3, 7]]);
    assert.deepEqual([await kalite(e.ist.konum), await kalite(yer.freze.konum)], [[0, 3, 0], [0, 7, 0]]);
  });

  test('K7, K14: ikinci balon ve ardışık ölçüm yalnız yeni sayılanı ayırır; sağlam denen aynı balonda yeniden ayrılmaz', async () => {
    const e = await sayilan(8);
    const a = await dogru(await olc(e, false, { balon: 1 }));
    const b = await dogru(await olc(e, false, { balon: 2 }));
    assert.deepEqual([a.ayrilacak, b.ayrilacak, b.neden], [8, 0, 'parcaYok']);
    assert.deepEqual(await sayim(e), [0, 0, 8, 0, 0]);
    await olur(karar(a.id, { karar: 'saglam', adet: 8 }));
    await olc(e, true, { balon: 1 });
    await olc(e, true, { balon: 2 });
    await say(e.id, 4);
    assert.deepEqual(await sayim(e), [12, 0, 0, 0, 0], 'uygun ölçümden sonraki sayım sağlamdır');
    assert.equal((await onizle(await olc(e, false, { balon: 1 }))).ayrilacak, 4);
    const son = await sayilan(6);
    const x = await dogru(await olc(son, false));
    await olur(karar(x.id, { karar: 'saglam', adet: 6 }));
    assert.equal((await onizle(await olc(son, false))).ayrilacak, 0);
    assert.equal((await onizle(await olc(son, false, { balon: 2 }))).ayrilacak, 6, 'başka ölçünün şüphesi başkadır');
  });

  test('K32, K34, K47: uygun ölçüme dek sayılan ayrılana eklenir; başka balon açıksa bekler, öteki makine beklemez', async () => {
    const e = await sayilan(8);
    const a = await dogru(await olc(e, false, { balon: 1 }));
    await say(e.id, 5);
    assert.deepEqual([await sayim(e), await kalite()], [[0, 0, 13, 0, 0], [0, 13, 0]]);
    assert.deepEqual((await liste(e)).map((x) => [x.acik, x.sonradanSayilan]), [[13, 5]]);
    const b = await dogru(await olc(e, false, { balon: 2 }));
    await olc(e, true, { balon: 1 });
    await say(e.id, 2);
    assert.deepEqual([await bekleyenler(a.id), await bekleyenler(b.id)], [13, 2], 'öteki balonun uygunu gelmedi');
    await olc(e, true, { balon: 2 });
    await say(e.id, 5);
    assert.deepEqual(await sayim(e), [5, 0, 15, 0, 0]);
    const f = await sayilan(3);
    const c = await dogru(await olc(f, false));
    await olur(karar(c.id, { karar: 'saglam', adet: 3 }));
    assert.deepEqual(await liste(f), []);
    await say(f.id, 5);
    assert.deepEqual((await liste(f)).map((x) => [x.acik, x.sonradanSayilan]), [[5, 5]], 'K47: uygun ölçüm gelmeden sayılan geri gelir');
  });

  test('K11, K33: makinesi ya da işi yazılmamış ölçüm nedeniyle açık kalır, seçilince ayrılır; sayılmadan ölçülen parça sayılınca ayrılır', async () => {
    const e = await sayilan(6);
    const makinesiz = await dogru(await olc(e, false, { makine: null }));
    assert.deepEqual([makinesiz.ayrilacak, makinesiz.neden], [0, 'makine']);
    const d = await ayrinti(makinesiz.id);
    assert.deepEqual(d.adimlar.map((i) => [i.opNo, i.makineler.map((m) => m.id)]), [[10, [e.ist.makine]]]);
    const isEmriId = await isEmriNo(e.id, 10);
    const yol = `/kalite-merkezi/ayirmalar/${String(makinesiz.id)}`;
    const g = await olur(istek<{ ayrilacak: number; kalan: [] }>('yonetici', 'GET', `${yol}/onizleme?makineId=${String(e.ist.makine)}`));
    assert.equal(g.ayrilacak, 6);
    await ret(istek('yonetici', 'POST', `${yol}/yeniden-ayir`, { gorulen: { ayrilacak: 0, kalan: [] } }), 409, /iş emri ve makinesi seçilmeli/);
    await olur(istek('yonetici', 'POST', `${yol}/yeniden-ayir`, { isEmriId, makineId: e.ist.makine, gorulen: { ayrilacak: 6, kalan: [] } }));
    assert.deepEqual([await sayim(e), (await liste(e)).map((x) => [x.acik, x.neden])], [[0, 0, 6, 0, 0], [[6, null]]]);
    const issiz = await dogru(await olc(e, false, { isEmri: null }));
    assert.equal(issiz.neden, 'isEmri');
    await yeniFreze();
    const f = await emirAc(10);
    await basla(f.id);
    const once = await dogru(await olc(f, false));
    assert.deepEqual([once.ayrilacak, once.neden, (await liste(f)).length], [0, 'parcaYok', 1]);
    await say(f.id, 1);
    assert.deepEqual([await sayim(f), await kalite()], [[0, 0, 1, 0, 0], [0, 1, 0]]);
    await olur(karar(once.id, { karar: 'saglam', adet: 1 }));
    assert.deepEqual(await liste(f), []);
  });

  test('K12, K15: karar adetlidir; açığı aşan ve ikinci karar reddedilir, iki kişi aynı anda açığı aşamaz', async () => {
    const e = await sayilan(8);
    const a = await dogru(await olc(e, false));
    await olur(karar(a.id, { karar: 'saglam', adet: 5 }));
    assert.deepEqual([await sayim(e), await kalite()], [[5, 0, 3, 0, 0], [5, 3, 0]]);
    await ret(karar(a.id, { karar: 'saglam', adet: 4 }), 409, /Karar bekleyen 3 adet var; 4 adede/);
    const h = await olur(karar(a.id, { karar: 'hatali', adet: 2, hurdaNedeniKodu: 'ORN-HN' }));
    assert.deepEqual([h.karar, h.acik, h.ncr, h.hedefEmir !== null], ['hatali', 1, null, true]);
    assert.deepEqual(await sayim(e), [5, 0, 1, 0, 0]);
    const kayit = await o().vt.tek<{ adet: number; toplam: number }>('SELECT max(adet)::int AS adet, count(*)::int AS toplam FROM uretim_emirleri_hatali_kaydi WHERE uretim_emri_id = $1', [e.id]);
    assert.deepEqual([kayit!.adet, kayit!.toplam], [2, 1]);
    const kendi = await o().vt.tek<{ n: number }>("SELECT sum(miktar)::float AS n FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id IS NULL AND kalite_durumu = 'karar_bekliyor'", [yer.hm]);
    assert.deepEqual([await kalite(), kendi!.n], [[5, 1, 0], 2], 'hatalı kaydın 2 parçası kararını kendi kaydında bekler');
    const ikisi = await Promise.all([karar(a.id, { karar: 'saglam', adet: 1 }), karar(a.id, { karar: 'saglam', adet: 1 })]);
    assert.deepEqual(ikisi.map((x) => x.durum).sort(), [200, 409]);
    assert.deepEqual(await sayim(e), [6, 0, 0, 0, 0]);
    assert.deepEqual((await ayrinti(a.id)).kararlar.map((k) => [k.karar, k.adet]), [['saglam', 5], ['hatali', 2], ['saglam', 1]]);
  });

  test('K13b, K37: adım bitmişken hatalı parça redde geçer, uygunsuzluk açılır; ilerlemiş parça reddedilmez', async () => {
    const e = await sayilan(8);
    const a = await dogru(await olc(e, false));
    await bitir(e.id);
    assert.equal((await ayrinti(a.id)).hataliYolu, 'red');
    const r = await olur(karar(a.id, { karar: 'hatali', adet: 3, hurdaNedeniKodu: 'ORN-HN', gerekce: 'ORN çap küçük' }));
    assert.deepEqual([r.karar, r.acik, r.hedefEmir], ['red', 5, null]);
    assert.deepEqual([await sayim(e), await kalite()], [[0, 0, 5, 3, 0], [0, 5, 3]]);
    const ncr = await o().vt.sorgu<{ govde: Record<string, unknown>; bagli: number }>(
      `SELECT b.govde, (SELECT count(*)::int FROM kalite_merkezi_karantina k WHERE k.ncr_kimlik = b.kimlik) AS bagli FROM kalite_merkezi_belge b WHERE b.koleksiyon = 'ncr' AND b.kimlik = $1`, [r.ncr!.kimlik]);
    assert.deepEqual([ncr.length, ncr[0]!.govde.miktar, ncr[0]!.govde.durum, ncr[0]!.govde.emir, ncr[0]!.govde.lot, ncr[0]!.bagli], [1, 3, 'Açık', '', '', 1]);
    assert.match(String(ncr[0]!.govde.tanim), /OP 10, balon 1, 3 adet.*ORN çap küçük/);
  });

  test('K16, K18, K20: operatör ayrılandan düşemez; adım uyarıyla biter', async () => {
    const e = await sayilan(8);
    const a = await dogru(await olc(e, false));
    await olc(e, true);
    await say(e.id, 2);
    await assert.rejects(dus(e.id, 3), /8 parça kalite kararı bekliyor; hatalıyı kalite ayırır/);
    await dus(e.id, 1);
    await ret(istek('operator', 'POST', `/uretim-emirleri/${String(e.id)}/hatali`, { hurdaNedeniKodu: 'ORN-HN', adet: 2, saglamdan: true }), 409, /8 parça kalite kararı bekliyor/);
    assert.deepEqual([await sayim(e), await bekleyenler(a.id)], [[1, 0, 8, 0, 0], 8]);
    await bitir(e.id);
    assert.equal((await liste(e)).length, 1);
  });

  test('K25, K26, K27: kararı yalnız onay yetkisi verir; ön izlemeden sonra değişen adet cevabı da yazdırmaz; eski cevap ayırma başlatmaz', async () => {
    const e = await sayilan(8);
    const olcum = await olc(e, false);
    const g = await onizle(olcum);
    await say(e.id, 2);
    await ret(cevapla(olcum, g), 409, /Ayrılacak parça değişti/);
    await ret(istek('yonetici', 'POST', `/kalite-merkezi/olcum-cevaplari/${String(olcum)}`, { cevap: 'dogru' }), 409, /Ayrılacak parça değişti/);
    assert.equal(await o().vt.tek('SELECT 1 AS n FROM kalite_merkezi_olcum_cevabi WHERE olcum_id = $1', [olcum]), null);
    const a = await dogru(olcum);
    assert.equal(a.ayrilacak, 10);
    assert.equal((await karar(a.id, { karar: 'saglam', adet: 1 }, 'operator')).durum, 403);
    const f = await sayilan(4);
    const eski = await olc(f, false);
    await o().sahip.sorgu("INSERT INTO kalite_merkezi_olcum_cevabi (olcum_id, cevap, kisi_id) SELECT id, 'dogru', kisi_id FROM kalite_merkezi_olcum WHERE id = $1", [eski]);
    assert.deepEqual([await liste(f), await sayim(f)], [[], [4, 0, 0, 0, 0]]);
  });
});
