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
  for (const [sira, sonuc] of ['Tamir', 'Hurda'].entries()) test(`emirsiz fasondan dönen parça uygunsuzken belge iptal edilir, red firmaya gider; kayıt kapanınca: ${sonuc}`, async () => {
    const kimlik = `ORN-NCR-DI${String(sira)}`;
    await yeniFreze();
    const kabulEt = async (yol: string, govde: object) => (await olur(istek<{ belge: { id: number } }>('yonetici', 'POST', `/stok${yol}`, govde))).belge.id;
    const a = await yerAc(`EK-NCR-4${String(sira)}`);
    await kabulEt('/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: yer.hm, miktar: '6', konumId: a }] });
    const parti = (await o().sahip.tek<{ p: number }>('SELECT parti_id AS p FROM stok_bakiye WHERE konum_id = $1', [a]))!.p;
    const firmaId = (await o().sahip.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) SELECT $1, 'tedarikci', min(id), true FROM kisi RETURNING id", [`ORN Fason ${String(sira)}`]))!.id;
    await o().sahip.sorgu("INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam, firma_id) VALUES ($1, 'fason', 40.1, 29.1, $2)", [`ORN Nokta ${String(sira)}`, firmaId]);
    await olur(yap('/emirsiz-fason', { malzemeId: yer.hm, partiId: parti, konumId: a, firmaId, miktar: '6', islem: 'ORN kaplama', tasima: 'firma' }));
    const fason = (await o().sahip.tek<{ id: number }>("SELECT id FROM stok_konum WHERE firma_id = $1 AND tur = 'fason'", [firmaId]))!.id;
    const stok = async () => (await o().sahip.sorgu<{ y: string; q: string; m: number }>("SELECT CASE WHEN konum_id = $2 THEN 'firma' ELSE 'depo' END AS y, kalite_durumu AS q, sum(miktar)::float8 AS m FROM stok_bakiye WHERE parti_id = $1 GROUP BY 1, 2 ORDER BY 1, 2", [parti, fason])).map((x) => `${x.y} ${x.q} ${String(x.m)}`);
    const donus = () => kabulEt('/mal-kabul', { tur: 'satin_alma', satirlar: [{ malzemeId: yer.hm, miktar: '6', konumId: a, partiId: parti, fason: { malzemeId: yer.hm, konumId: fason, partiId: parti } }] });
    const belge = await donus();
    await ac(kimlik, parti, 1);
    await kabulEt(`/mal-kabuller/${String(belge)}/duzelt`, { satirlar: [] });
    assert.deepEqual(await stok(), ['firma red 1', 'firma serbest 5']);
    if (sonuc === 'Hurda') await kapat(kimlik, sonuc, [{ partiId: parti, miktar: '0' }]); else await tamir(kimlik, 1);
    assert.deepEqual(await stok(), sonuc === 'Hurda' ? ['firma red 1', 'firma serbest 5'] : ['firma serbest 6']);
    await donus();
    assert.deepEqual(await stok(), sonuc === 'Hurda' ? ['depo red 1', 'depo serbest 5'] : ['depo serbest 6']);
  });
});
