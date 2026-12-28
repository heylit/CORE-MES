import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { uygunsuzlukKarariOrtami } from './uygunsuzluk-karari-ortak.test.ts';

// Retin gösterdiği yol: parçayı Kalite Merkezi bırakır, sonra taşıma düzeltilir. Veriler uydurmadır.
describe('stok: reddedilen parçanın taşıması Kalite Merkezi kararından sonra düzelir (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const { ac, istek, kapat, o, olur, tamir, yeniFreze, yer } = uygunsuzlukKarariOrtami('stok_eksi_kalite_ncr');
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
  for (const [sira, once] of [null, 'Hurda', 'Tedarikçiye iade', 'Yeniden işle', 'fire'].entries()) test(`kabulün 3 ü uygunsuzken belge aynı lotta düzeltilir; iptal: ${once ?? 'kayıt açık, sonra kapanır'}`, async () => {
    const kimlik = `ORN-NCR-KD${String(sira)}`;
    await yeniFreze();
    const a = await yerAc(`EK-NCR-3${String(sira)}`);
    const kabul = async (yol: string, satirlar: object[]) => (await olur(istek<{ belge: { id: number } }>('yonetici', 'POST', `/stok${yol}`, { tur: 'diger', satirlar }))).belge.id;
    let belge = await kabul('/mal-kabul', [{ malzemeId: yer.hm, miktar: '10', konumId: a }]);
    const parti = (await o().sahip.tek<{ p: number }>('SELECT parti_id AS p FROM stok_bakiye WHERE konum_id = $1', [a]))!.p;
    const stok = async () => (await o().sahip.sorgu<{ q: string; m: number }>('SELECT kalite_durumu AS q, sum(miktar)::float8 AS m FROM stok_bakiye WHERE parti_id = $1 GROUP BY 1 ORDER BY 1', [parti])).map((x) => [x.q, x.m]);
    await ac(kimlik, parti, 3);
    belge = await kabul(`/mal-kabuller/${String(belge)}/duzelt`, [{ malzemeId: yer.hm, miktar: '8', konumId: a }]);
    assert.deepEqual(await stok(), [['red', 3], ['serbest', 5]]);
    if (once === 'fire') {
      const kirmizi = (await o().sahip.tek<{ k: number; p: number }>("SELECT konum_id AS k, parti_id AS p FROM stok_bakiye WHERE malzeme_id = $1 AND kalite_durumu = 'red' AND miktar > 0", [yer.hm]))!;
      await olur(yap('/cikis', { malzemeId: yer.hm, konumId: kirmizi.k, partiId: kirmizi.p, kaliteDurumu: 'red', cikisNedeni: 'fire', miktar: '3', aciklama: null }));
    } else if (once !== null) await kapat(kimlik, once, [{ partiId: parti, miktar: '0' }]);
    const r = await yap(`/mal-kabuller/${String(belge)}/duzelt`, { satirlar: [] });
    if (once === 'fire') {
      assert.equal(r.durum, 409);
      assert.match(r.govde.mesaj!, /çıkışını .* geri alın/);
      return;
    }
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    assert.deepEqual(await stok(), []);
    if (once === null) await kapat(kimlik, 'Hurda');
  });
});
