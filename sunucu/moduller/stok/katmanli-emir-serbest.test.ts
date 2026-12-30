import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { testAcilisKontrolModeli } from '../uretim-emirleri/disari.ts';
import { yeniIseSerbest } from './disari.ts';
import { katmanliOrtam, type K } from './katmanli-emir-ortak.test.ts';

// 5666 (T3, T6, T7): ikinci siparişin görebileceği serbest stok, fason adımlı alt parça ve stoktan beklenen parçası gelmemiş montaj.
describe('çok katmanlı emir: serbest stok, fason ve eksik parça (lot akışı açık)', { timeout: 280_000 }, () => {
  const t = katmanliOrtam('stok_katman_s', true);
  const { katmanKur: kur, takvimeDagit, ver, koy, hal, eksi, olur } = t;
  const sh = () => t.o().sahip;
  const serbest = async (m: number) => (await t.tx((db) => yeniIseSerbest(db, [m], {}))).get(m)!.serbest;

  test('birinci işin ihtiyacı ayrılmış, istasyona verilmiş ya da sayılmışken ikinci işe kalan aynıdır', async () => {
    const k: K = await kur(9, true);
    await sh().sorgu("UPDATE uretim_emri SET durum = 'planli' WHERE id = $1", [k.id]);
    const goz = await t.depoGozu();
    await olur(t.istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: k.alt[0], miktar: '20', konumId: goz }] }));
    const l = [await serbest(k.alt[0])];
    await sh().sorgu('INSERT INTO stok_rezerve (malzeme_id, uretim_emri_id, miktar) VALUES ($1, $2, 4)', [k.alt[0], k.id]);
    l.push(await serbest(k.alt[0]));
    await sh().sorgu('DELETE FROM stok_rezerve WHERE malzeme_id = $1', [k.alt[0]]);
    await sh().sorgu('UPDATE stok_bakiye SET miktar = 16 WHERE malzeme_id = $1', [k.alt[0]]);
    await koy(k, k.id, k.alt[0], 4);
    l.push(await serbest(k.alt[0]));
    await sh().sorgu('UPDATE stok_bakiye SET miktar = 11 WHERE malzeme_id = $1 AND miktar = 16', [k.alt[0]]);
    await koy(k, k.id, k.alt[0], 5);
    await koy(k, k.id, k.ham[1], 18);
    l.push(await serbest(k.alt[0]));
    for (const op of [2010, 2020]) await t.say(k.id, 18, 0, op);
    await t.say(k.id, 9, 0, 10);
    l.push(await serbest(k.alt[0]));
    assert.deepEqual(l, [11, 11, 11, 11, 11]);
  });

  test('siparişi için üretilip sevk bekleyen parça serbest sayılmaz; üretildikçe düşer, gönderilince iki kez düşülmez', async () => {
    const k = await kur(9);
    const [a, b] = await takvimeDagit(k, [3, 6]);
    const goz = await t.depoGozu();
    await olur(t.istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: k.urun, miktar: '5', konumId: goz }] }));
    const bak = async () => { const x = (await t.tx((db) => yeniIseSerbest(db, [k.urun], {}))).get(k.urun)!; return [x.serbest, x.bekleyen]; };
    const uret = async (e: number, q: number): Promise<void> => {
      await ver(k, e, q);
      for (const [op, n] of [[1010, q], [1020, q], [2010, q * 2], [2020, q * 2]] as const) await t.say(e, n, 0, op);
      await t.say(e, q, 0, 10); await t.say(e, q, 0, 20);
    };
    assert.deepEqual(await bak(), [5, 0], 'üretilmemiş kalem stoktan beklemez');
    await uret(a, 3);
    assert.deepEqual(await bak(), [5, 3]);
    await uret(b, 6);
    assert.deepEqual(await bak(), [5, 9]);
    // Biten partinin sevk kalemi kendiliğinden açılmıştır; depodan çıkışı yazılır.
    await sh().sorgu("UPDATE sevkiyat_bekleyen SET adet = 3, tasima = 'firma', serbest_zamani = now(), depo_zamani = now(), depo_kisi_id = $2 WHERE kaynak = 'urun' AND uretim_emri_id = $1", [a, t.yonetici()]);
    await sh().sorgu('UPDATE stok_bakiye SET miktar = miktar - 3 WHERE malzeme_id = $1 AND miktar = 5', [k.urun]);
    assert.deepEqual(await bak(), [5, 6]);
  });

  test('stoktan beklenen parça gelmeden montaj sayılmaz, ileti parçayı söyler; gelince sürer', async () => {
    const k = await kur(9, true);
    await koy(k, k.id, k.ham[1], 18);
    for (const op of [2010, 2020]) await t.say(k.id, 18, 0, op);
    const kod = (await sh().tek<{ k: string }>("SELECT onek || lpad(sira_no::text, 5, '0') AS k FROM malzeme_katalog_karti WHERE no = $1", [k.alt[0]]))!.k;
    await assert.rejects(t.say(k.id, 9, 0, 10), (h: Error) => { assert.match(h.message, new RegExp(`${kod}.* yetmiyor; 1 eksik`)); return true; });
    await koy(k, k.id, k.alt[0], 9);
    await t.sayimYaz(k.id, 9);
    await t.bitir(k.id);
    await t.say(k.id, 9, 0, 20);
    assert.equal(await eksi(k), 0);
  });

  test('alt parçanın son operasyonu fasonda: iki parti ayrı gider ve döner, montaj dönüşten önce sayılmaz', async () => {
    const firma = (await sh().tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ('Deneme Fason', 'tedarikci', $1, true) RETURNING id", [t.yonetici()]))!.id;
    await sh().sorgu("INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam, firma_id) VALUES ('Deneme Nokta', 'fason', 40.1, 29.1, $1)", [firma]);
    testAcilisKontrolModeli('rota');
    const k = await kur(9, false, 'yarimamul', firma).finally(() => testAcilisKontrolModeli('karantina'));
    const [a, b] = await takvimeDagit(k, [3, 6]);
    await ver(k, a, 3); await ver(k, b, 6);
    for (const [e, q] of [[a, 3], [b, 6]] as const) { await t.say(e, q, 0, 1010); await t.say(e, q, 0, 1020); await t.say(e, q * 2, 0, 2010); }
    const fason = async (e: number) => (await sh().tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 2020', [e]))!.id;
    const gonder = async (e: number, adet: number) => t.istek<{ mesaj?: string }>('yonetici', 'POST', `/adimli-emirler/${String(e)}/is-emirleri/${String(await fason(e))}/fason-gidis`, { adet });
    assert.equal((await gonder(a, 7)).durum, 409, 'üründe 2 adet: 3 ürünlük partiden en çok 6 gider');
    await olur(gonder(a, 6)); await olur(gonder(b, 12));
    // basla ilk parçayı da sayar; sayım, dönmemiş alt parça yüzünden reddedilir.
    await assert.rejects(t.basla(a, 10), /yetmiyor; 2 eksik/);
    // Dönen parça mal kabulden montajın istasyonuna taşınır.
    const don = async (e: number, adet: number): Promise<void> => {
      const siparisSatirId = await t.hizmetSiparisi(firma);
      await sh().sorgu('UPDATE satin_alma_siparis_satiri SET miktar = $2 WHERE id = $1', [siparisSatirId, adet]);
      await olur(t.istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'satin_alma', satirlar: [{ malzemeId: k.alt[1], miktar: String(adet), fasonIsi: { isEmriId: await fason(e) }, siparisSatirId }] }));
      await sh().sorgu(`UPDATE stok_bakiye b SET konum_id = (SELECT id FROM stok_konum WHERE istasyon_id = $2) FROM stok_konum k
        WHERE k.id = b.konum_id AND k.kod LIKE '%KABUL' AND b.malzeme_id = $1 AND b.miktar <> 0`, [k.alt[1], k.ist]);
      await olur(t.istek('yonetici', 'POST', `/adimli-emirler/${String(e)}/is-emirleri/${String(await fason(e))}/fason-tamamla`));
    };
    await don(a, 6);
    await t.sayimYaz(a, 3); await t.bitir(a); await t.say(a, 3, 0, 20);
    await assert.rejects(t.basla(b, 10), /yetmiyor; 2 eksik/, 'öteki partinin dönüşü bu partiye yetmez');
    await don(b, 12);
    await t.sayimYaz(b, 6); await t.bitir(b); await t.say(b, 6, 0, 20);
    const h = await hal(k);
    assert.deepEqual([h.alt1, h.alt2, h.ham1, h.ham2, await eksi(k)], [[], [], [], [], 0]);
  });
});
