import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { uygunsuzlukKarariOrtami } from './uygunsuzluk-karari-ortak.test.ts';

// Retin gösterdiği yol: parçayı Kalite Merkezi bırakır, sonra taşıma düzeltilir. Veriler uydurmadır.
describe('stok: reddedilen parçanın taşıması Kalite Merkezi kararından sonra düzelir (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const { ac, istek, o, olur, tamir, yeniFreze, yer } = uygunsuzlukKarariOrtami('stok_eksi_kalite_ncr');
  interface C { mesaj?: string; hareketIdler?: number[] }
  const yap = (yol: string, govde: object) => istek<C>('yonetici', 'POST', `/stok${yol}`, govde);
  const yerAc = async (kod: string): Promise<number> => (await o().sahip.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, $1, 'ara_alan' FROM stok_depo WHERE kod = 'ANA' RETURNING id", [kod]))!.id;

  test('5 taşındı ve 5 i reddedildi, gerçekte 4 taşınmıştı: bir parça serbest bırakılınca miktar 4 e düzeltilir', async () => {
    await yeniFreze();
    const [a, b] = [await yerAc('EK-NCR-1'), await yerAc('EK-NCR-2')];
    await olur(yap('/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: yer.hm, miktar: '5', konumId: a }] }));
    const parti = (await o().sahip.tek<{ p: number }>('SELECT parti_id AS p FROM stok_bakiye WHERE konum_id = $1', [a]))!.p;
    const h = (await olur(yap('/tasima', { malzemeId: yer.hm, kaynakKonumId: a, hedefKonumId: b, partiId: parti, miktar: '5', aciklama: null }))).hareketIdler!.at(-1)!;
    const stok = async (konumId: number) => (await o().sahip.sorgu<{ q: string; m: number }>('SELECT kalite_durumu AS q, miktar::float8 AS m FROM stok_bakiye WHERE konum_id = $1 AND parti_id = $2 ORDER BY 1', [konumId, parti])).map((x) => [x.q, x.m]);
    await ac('ORN-NCR-EK', parti);
    assert.deepEqual(await stok(b), [['red', 5]]);
    const duzelt = () => yap(`/hareketler/${String(h)}/akis-duzelt`, { eylem: 'miktar', miktar: '4', neden: 'ORN yanlış', eksiOnay: true });
    const r = await duzelt();
    assert.equal(r.durum, 422, JSON.stringify(r.govde));
    assert.match(r.govde.mesaj!, /5 adet reddedildi.*Kalite Merkezi/);
    await tamir('ORN-NCR-EK', 1);
    assert.deepEqual(await stok(b), [['red', 4], ['serbest', 1]]);
    await olur(duzelt());
    assert.deepEqual([await stok(a), await stok(b)], [[['serbest', 1]], [['red', 4]]]);
  });
});
