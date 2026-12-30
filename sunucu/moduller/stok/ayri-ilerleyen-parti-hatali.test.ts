import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { ayriIlerleyenOrtami, BEKLER, DALLI, IKI_ADIMLI, ONCULLU } from './ayri-ilerleyen-ortak.test.ts';
import { hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';

describe('5532: ayrı ilerleyen partinin bütün parçası hatalı', { timeout: 280_000 }, () => {
  const t = ayriIlerleyenOrtami(hataliElleOrtami('stok_ayri_ilerleyen_parti_hatali'));
  const { partili } = t;
  // 25'in arkasına giren ek operasyonlar öteki dalın 27'sini atlar.
  // Kabul edilen parti hemen ana işe katılır, sonradan ayrı ilerleyecek kol kalmaz.
  for (const [karar, once] of [['rework', true], ['rework', false], ['kabul', true]] as const) {
    test(`dallı rota, partinin 4 parçası da hatalı, ${karar}, "Ayrı ilerler" ${once ? 'önce' : 'sonra'}: öteki dal 9 yapılır, parti bekler, hiçbir parça kaybolmaz`, async () => {
      const { k, kol } = await partili(DALLI, 20, 30);
      if (once) await t.plan(kol);
      await t.say(kol, 4, 20);
      const h = await t.hataliylaKolsuz(kol, 4);
      assert.deepEqual((await t.adimlari(kol)).filter((x) => x.tur !== 'rota').map((x) => x.op), [26, 28, 29]);
      await t.karar(h, karar);
      if (!once) await t.plan(kol);
      await t.makineVer(kol, true);
      assert.equal((await t.hedefleri(k.id))[27], 9);
      assert.deepEqual(await t.ihtiyac([k.id, kol], k.ikinci), [18, 0]);
      await assert.rejects(t.hepsi(kol), BEKLER);
      await t.hepsi(k.id);
      await t.hepsi(kol);
      await t.temiz(k);
    });
  }
  // 25 ile 30 arasında üç boş numara yoktur, ek operasyon öteki dalın numarasını alır: hedef, ihtiyaç ve bekleme yine rota adımından okunur.
  test('ek operasyonun numarası öteki dalınkiyle aynı: öteki dalın hedefi 9 kalır, parti bekler', async () => {
    const { k, kol } = await partili(IKI_ADIMLI, 20, 30);
    await t.plan(kol);
    await t.say(kol, 4, 20);
    await t.karar(await t.hataliylaKolsuz(kol, 4), 'rework');
    await t.makineVer(kol, true);
    assert.deepEqual((await t.adimlari(kol)).filter((x) => x.tur !== 'rota').map((x) => x.op), [26, 27, 28]);
    const hedef = await t.hedefleri(k.id);
    assert.deepEqual([hedef[27], hedef[28]], [9, 9]);
    assert.deepEqual(await t.ihtiyac([k.id, kol], k.ikinci), [18, 0]);
    await assert.rejects(t.hepsi(kol), BEKLER);
  });
  // Kolun son operasyonu 25, katılacağı 30: ek operasyon 30 numarasını almaz.
  for (const once of [true, false]) test(`katılacak partinin son operasyonunda 4 parçası da hatalı, rework, öteki dal ${once ? 'önce' : 'sonra'}: ek operasyon katılma operasyonuyla karışmaz`, async () => {
    const { k, kol } = await partili(IKI_ADIMLI, 20, 30);
    await t.say(kol, 4, 20);
    await t.karar(await t.hataliylaKolsuz(kol, 4), 'rework');
    await t.makineVer(kol, true);
    assert.deepEqual((await t.adimlari(kol)).filter((x) => x.tur !== 'rota').map((x) => x.op), [31, 32, 33]);
    if (once) await t.say(k.id, 9, 27, 28);
    await t.hepsi(kol);
    await t.hepsi(k.id);
    await t.temiz(k);
  });
  test('öncüllü rota, partinin 4 parçası da hatalı, rework, sonra "Ayrı ilerler": parça ek operasyondan gelir, hiçbiri kaybolmaz', async () => {
    const { k, kol } = await partili(ONCULLU, 20, 40);
    await t.say(kol, 4, 20);
    await t.karar(await t.hataliylaKolsuz(kol, 4), 'rework');
    await t.plan(kol);
    await t.makineVer(kol, true);
    await t.hepsi(kol);
    assert.equal((await t.stokta(k)).ürün, 4);
    await t.hepsi(k.id);
    await t.temiz(k);
  });
});
