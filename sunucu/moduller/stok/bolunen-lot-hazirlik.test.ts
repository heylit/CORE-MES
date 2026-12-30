import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import { bolunenLotOrtami } from './bolunen-lot-ortak.test.ts';
import { DUZ } from './gec-karar-ortak.test.ts';

// Malzemesi depoda hazırlanmış iş partilere bölünür: hazırlıkta duran lot bölünmez, oradan elle çıkınca partiler paylarını alır.
describe('5500: hazırlıkta bekleyen lot', { timeout: 280_000 }, () => {
  const t = bolunenLotOrtami('stok_bolunen_hazirlik');
  const olur = async <T = object>(yol: string, govde: object): Promise<T> => {
    const c = await t.istek<T>('yonetici', 'POST', yol, govde);
    assert.equal(c.durum, 200, `${yol} ${JSON.stringify(c.govde)}`);
    return c.govde;
  };
  const yer = async (): Promise<number> => (await t.s().tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, ad, tur) SELECT min(id), $1, 'ORN zemin', 'depo_zemini' FROM stok_depo RETURNING id", [`BLH-${randomUUID().slice(0, 6).toUpperCase()}`]))!.id;
  type Toplama = { toplama: { id: number; surum: number }; adimlar: { id: number }[] };
  const hazirla = async () => {
    const x = await t.isAcMiktarla(DUZ, '0');
    t.adla(x.id, 'ana');
    const [depo, hazirlik, zemin] = [await yer(), await yer(), await yer()];
    await olur('/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: x.ham, miktar: '45', konumId: depo }] });
    const istasyonId = (await t.s().tek<{ id: number }>('SELECT istasyon_id::int AS id FROM uretim_emri WHERE id = $1', [x.id]))!.id;
    const { istek } = await olur<{ istek: { id: number } }>('/stok/malzeme-istekleri/ac', { malzemeId: x.ham, miktar: '45', istasyonId, uretimEmriId: x.id, not: null, kaynakKimligi: randomUUID() });
    const liste = await olur<Toplama>('/stok/toplamalar', { ad: 'ORN hazirlik', kalemler: [], istekIdler: [istek.id], hedef: { konumId: hazirlik } });
    let { surum } = liste.toplama;
    for (const a of liste.adimlar) surum = (await olur<Toplama>(`/stok/toplamalar/${String(liste.toplama.id)}/adimlar/${String(a.id)}/topla`, { surum })).toplama.surum;
    await olur(`/stok/toplamalar/${String(liste.toplama.id)}/kapat`, { surum, durum: 'bitti' });
    const satir = (await t.s().tek<{ id: number; parti: number }>('SELECT id::int, parti_id::int AS parti FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND miktar > 0', [x.ham, hazirlik]))!;
    await t.dagit(x, x.id, [5, 4]);
    assert.deepEqual(await t.tablo(x), { 'ana ham': 9 }, 'hazırlıkta bölünmez');
    return { x, hazirlik, zemin, satir };
  };
  test('hazırlıktan elle taşınınca partiler payını alır', async () => {
    const { x, hazirlik, zemin, satir } = await hazirla();
    await olur('/stok/tasima', { malzemeId: x.ham, kaynakKonumId: hazirlik, partiId: satir.parti, hedefKonumId: zemin, miktar: '45', aciklama: null });
    assert.deepEqual(await t.tablo(x), { 'p1 ham': 5, 'p2 ham': 4 });
  });
  test('hazırlıktan "Rafa yerleştir" ile çıkınca partiler payını alır', async () => {
    const { x, zemin, satir } = await hazirla();
    await olur('/stok/rafa-yerlestir', { bakiyeId: satir.id, hedefKonumId: zemin, miktar: '45' });
    assert.deepEqual(await t.tablo(x), { 'p1 ham': 5, 'p2 ham': 4 });
  });
});
