import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';
import { kendiLotuYollari } from './kendi-lotu-ortak.test.ts';
import { ayirmadanDus, bizdenKarsilanan } from './kurallar.ts';

// 5594 ile 5459 birlikte: müşterinin lotu ne bizim malı korur ne de bizimkine yazılan ayırmaya karşılık sayılır. Veriler uydurmadır.
describe('stok: işin kendi lotu müşterinin malıysa (saf)', () => {
  test('kendi partisinden karşılanan ayırma düşmez; yalnız bizimkine taşan kısmı düşer', () => {
    const k = { toplam: 50n, sahipli: new Map([[1, 30n]]), ayrilanlar: [{ musteri: 1, miktar: 20n }, { musteri: 1, miktar: 25n }, { musteri: null, miktar: 25n }] };
    assert.deepEqual([...bizdenKarsilanan(k)], [[1, 15n]]);
    const sirali = [{ id: 1, musteri: null, miktar: 25n }, { id: 2, musteri: 1, miktar: 20n }, { id: 3, musteri: 1, miktar: 25n }];
    assert.deepEqual(ayirmadanDus(sirali, 20n, bizdenKarsilanan(k)).map((x) => [x.id, x.miktar]), [[3, 15n], [1, 5n]]);
  });
});

describe('stok: işin kendi lotu müşterinin malıysa (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const t = hataliElleOrtami('stok_kendi_lotu_musteri', { lotlu: true });
  const { bekle, goz, gonder, bekleyenIs, dagit, ayrilan, yanlisAyir, kabul, alir, oldu, depoda, neden, eksi, firma, musterisi, musteriLotuDepoda, s } = kendiLotuYollari(t);

  test("A'nın müşteri malı lotu bizim malı başka işten saklamaz; o müşterinin öteki işine de verilmez", async () => {
    const f = await firma();
    const a = await musteriLotuDepoda(f);
    const [ayni, b] = [await bekleyenIs(a.ham, 5, 1), await bekleyenIs(a.ham, 5, 2)];
    await musterisi(ayni.id, f);
    await dagit(a.ham);
    assert.deepEqual(await ayrilan(a.ham, a.id, ayni.id, b.id), [0, 0, 0], 'elde yalnız A için hazırlanan lot var');
    await kabul(a.ham, '45', null);
    await s().sorgu('DELETE FROM stok_rezerve WHERE malzeme_id = $1', [a.ham]);
    await s().sorgu('UPDATE uretim_emri SET oncelik = 3 WHERE id = $1', [ayni.id]);
    await dagit(a.ham);
    assert.deepEqual(await ayrilan(a.ham, a.id, ayni.id, b.id), [0, 0, 45], 'bizim 45 öncelikli işe ayrılır');
  });
  test("A'nın bizim lotu korunur, müşterinin serbest malı yalnız onun işine ayrılır", async () => {
    const f = await firma();
    const a = await depoda();
    await s().sorgu(`UPDATE malzeme_katalog_karti SET kayit = jsonb_set(kayit, '{g}', COALESCE(kayit -> 'g', '{}'::jsonb) || '{"tedarik": ["Satın alma", "Müşteri malzemesi"]}'::jsonb) WHERE no = $1`, [a.ham]);
    await kabul(a.ham, '45', f);
    const [b, onun] = [await bekleyenIs(a.ham, 5, 1), await bekleyenIs(a.ham, 5, 2)];
    await musterisi(onun.id, f);
    await dagit(a.ham);
    assert.deepEqual(await ayrilan(a.ham, a.id, b.id, onun.id), [0, 0, 45]);
  });
  test('A lotunu alınca bizimkinden karşılıksız ayırma düşer, kendi malından ayrılan müşterinin işi kalır', async () => {
    const [f, g] = [await firma(), await firma()];
    const a = await musteriLotuDepoda(f);
    await kabul(a.ham, '45', g);
    const b = await bekleyenIs(a.ham), onun = await bekleyenIs(a.ham);
    await musterisi(onun.id, g);
    // En son ayrılan önce düşer; g'nin işi sonra açılmış olsa da ayrılanının karşılığı kendi lotudur.
    await s().sorgu('DELETE FROM stok_rezerve WHERE malzeme_id = $1', [a.ham]);
    await yanlisAyir(a.ham, onun.id, 45);
    await yanlisAyir(a.ham, b.id, 45);
    oldu(await alir(a, '45'));
    assert.deepEqual(await ayrilan(a.ham, a.id, b.id, onun.id), [0, 0, 45]);
    assert.deepEqual((await neden(a.ham, b.id)).filter((x) => x.tur === 'kaldir').map((x) => x.m), [45]);
    assert.equal(await eksi(a.ham), 0);
  });
  test('Malzemesinin yarısını alan işin hem lotu hem kalan ayrılanı korunur', async () => {
    const a = await t.kur({ stok: '0', birAdet: '10' });
    await bekle(a.id, 1);
    await kabul(a.ham, '90');
    assert.deepEqual(await ayrilan(a.ham, a.id), [90]);
    oldu(await gonder(a, { kaynak: await goz(), hedef: a.konum, miktar: '45' }));
    const once = await ayrilan(a.ham, a.id);
    await s().sorgu('DELETE FROM stok_emir_rezerve_istegi WHERE uretim_emri_id = $1', [a.id]);
    const b = await bekleyenIs(a.ham);
    await dagit(a.ham);
    // Alınan yarının ayrılanı da sayılana kadar durur (5568).
    assert.deepEqual([once, await ayrilan(a.ham, a.id, b.id)], [[90], [90, 0]]);
  });
});
