import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { hataliParcaOrtami } from './hatali-parca-ortak.test.ts';

// 5451: tekrar işleme (rework) adımında hurda yazılan parça iş malzemesi satırında iki kez düşülmez. Veriler uydurmadır.
// Satır: [istasyonda, gereken, kalan adet, eksik mi].
describe('5451 tekrar işleme adımında hurda ve iş malzemesi', () => {
  const { baslat, bitir, terminal, karar, hatali, hurda, bekleyenlereMakine, makineEkle, hazirla, isMalzemesi, isMalzemesiIste, istek, surum, istasyon, o } = hataliParcaOrtami();
  for (const statulu of [[10, 20, 30], []]) for (const yer of ['rework', 'tekrar'] as const) for (const [adet, hurdaAdet] of [[1, 1], [2, 2], [2, 1]] as const)
  test(`${statulu.length ? 'hâl açan' : 'hâl açmayan'} rota, OP 10'da ${String(adet)} hatalı, kolun ${yer} adımında ${String(hurdaAdet)} hurda`, async () => {
    const x = await hazirla({ adim: 3, statulu, miktar: '2', stok: '20', teslim: '20' });
    await baslat(x.e);
    const satir = () => isMalzemesi(x.a.id, x.e, 10);
    const h = await hatali(x.e, adet);
    const once = await satir();
    assert.deepEqual(once, [20 - 2 * adet, 20 - 2 * adet, 10 - adet, false]);
    await karar(h.kayit, 'rework');
    await bekleyenlereMakine(h.kol, await makineEkle(x.a.id));
    await baslat(h.kol);
    if (yer === 'tekrar') { await terminal(h.kol, { tur: 'saglam', adet }); await bitir(h.kol, adet); await baslat(h.kol); }
    assert.equal((await hurda(h.kol, hurdaAdet)).durum, 200);
    assert.deepEqual(await satir(), once, 'hurda ana işin malzemesini azaltmaz');
    if (hurdaAdet < adet) await terminal(h.kol, { tur: 'saglam', adet: adet - hurdaAdet });
    await bitir(h.kol, adet - hurdaAdet);
    assert.deepEqual(await satir(), once, 'kolun adımı bitince de');
    await terminal(x.e, { tur: 'saglam', adet: 9 - adet });
    assert.deepEqual(await satir(), [2, 2, 1, false], 'son parçanın malzemesi istasyonda');
    assert.equal((await isMalzemesiIste(x.a.id, x.e, 10, x.hm, null)).durum, 400);
  });
  for (const statulu of [[10, 20, 30], []]) for (const [ikinciKarar, yer] of [['hurda', ''], ['rework', 'rework'], ['rework', 'tekrar'], ['kabul', '']] as const)
  test(`${statulu.length ? 'hâl açan' : 'hâl açmayan'} rota, rework adımında ikisi de yeniden hatalı, karar ${ikinciKarar}${yer ? `, sonra ${yer} adımında hurda` : ''}`, async () => {
    const x = await hazirla({ adim: 3, statulu, miktar: '2', stok: '20', teslim: '20' });
    await baslat(x.e);
    const satir = () => isMalzemesi(x.a.id, x.e, 10);
    const ilk = await hatali(x.e, 2);
    const once = await satir();
    await karar(ilk.kayit, 'rework');
    await bekleyenlereMakine(ilk.kol, await makineEkle(x.a.id));
    await baslat(ilk.kol);
    const ikinci = await hatali(ilk.kol, 2);
    assert.deepEqual(await satir(), once);
    await karar(ikinci.kayit, ikinciKarar);
    assert.deepEqual(await satir(), once, 'karar ana işin malzemesini azaltmaz');
    if (yer) {
      await bekleyenlereMakine(ikinci.kol, await makineEkle(x.a.id));
      await baslat(ikinci.kol);
      if (yer === 'tekrar') { await terminal(ikinci.kol, { tur: 'saglam', adet: 2 }); await bitir(ikinci.kol, 2); await baslat(ikinci.kol); }
      assert.equal((await hurda(ikinci.kol, 1)).durum, 200);
      assert.deepEqual(await satir(), once);
    }
    await terminal(x.e, { tur: 'saglam', adet: 7 });
    assert.deepEqual(await satir(), [2, 2, 1, false], 'son parçanın malzemesi istasyonda');
  });
  test('rework başka istasyonda: oradaki hurda bu istasyonun rafını eksiltmez', async () => {
    const x = await hazirla({ adim: 3, statulu: [10, 20, 30], miktar: '2', stok: '20', teslim: '20' });
    await baslat(x.e);
    const h = await hatali(x.e, 2);
    const once = await isMalzemesi(x.a.id, x.e, 10);
    await karar(h.kayit, 'rework');
    await bekleyenlereMakine(h.kol, await makineEkle((await istasyon()).id));
    await baslat(h.kol);
    assert.equal((await hurda(h.kol, 1)).durum, 200);
    assert.deepEqual(await isMalzemesi(x.a.id, x.e, 10), once);
  });
  test('kol rework adımından önce partilere dağıtılır: her partinin rework hurdası bir kez düşer', async () => {
    const x = await hazirla({ adim: 3, statulu: [10, 20, 30], miktar: '2', stok: '20', teslim: '20' });
    await baslat(x.e);
    const h = await hatali(x.e, 3);
    const once = await isMalzemesi(x.a.id, x.e, 10);
    await karar(h.kayit, 'rework');
    const yaz = async (yol: string, govde: object) => { const c = await istek<{ mesaj?: string }>('planlama_proje', 'POST', `/adimli-emirler/${String(h.kol)}/${yol}`, { ...govde, surum: await surum(h.kol) }); assert.equal(c.durum, 200, JSON.stringify(c.govde)); };
    await yaz('birlesme-plani', { birlesmeOpNo: null });
    await yaz('partilere-dagit', { partiler: [{ adet: 1 }, { adet: 2 }] });
    const partiler = (await o().vt.sorgu<{ id: number }>('SELECT id FROM uretim_emri WHERE ust_emir_id = $1 ORDER BY id', [h.kol])).map((r) => r.id);
    assert.equal(partiler.length, 2);
    for (const p of partiler) {
      await bekleyenlereMakine(p, await makineEkle(x.a.id));
      await baslat(p);
      assert.equal((await hurda(p, 1)).durum, 200);
      assert.deepEqual(await isMalzemesi(x.a.id, x.e, 10), once);
    }
    await terminal(partiler[1]!, { tur: 'saglam', adet: 1 });
    assert.deepEqual(await isMalzemesi(x.a.id, x.e, 10), once, 'rework adımının sağlamı malzeme düşürmez');
  });
});
