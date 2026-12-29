import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { emirBaslat } from '../uretim-emirleri/disari.ts';
import type { DalAdimi, Dizi } from './elle-payi-ortak.test.ts';
import { ayriIlerleyenOrtami, BEKLER, bOnde, DALLI, IKI_ADIMLI, ONCULLU } from './ayri-ilerleyen-ortak.test.ts';
import { hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';

// Araya giren kalite ve rework operasyonu, kendi dalında önündeki rota operasyonu kiminse onundur: parti onu beklemez, hedefi partinin adediyle
// büyümez; öteki daldaysa 9 parçanın hepsi için yapılır.
describe('5532: ayrı ilerleyen parti varken hatalı parça', { timeout: 280_000 }, () => {
  const t = ayriIlerleyenOrtami(hataliElleOrtami('stok_ayri_ilerleyen_hatali'));
  const ekleri = async (e: number): Promise<number[]> => { const h = await t.hedefleri(e); return (await t.adimlari(e)).filter((a) => a.tur !== 'rota').map((a) => h[a.op]!); };
  const kur = async (rota: DalAdimi[], op: number, katil: number): Promise<{ k: Dizi; kol: number }> => {
    const k = await t.isAc(rota);
    await t.say(k.id, 9, 10);
    return { k, kol: await t.ayir(k.id, op, 4, katil) };
  };
  for (const [ad, rota, katil] of [['dallı', DALLI, 25], ['öncüllü', ONCULLU, 40]] as const) for (const karar of ['rework', 'kabul'] as const) for (const kolOnce of [true, false]) {
    test(`${ad} rota, ana işin 5 parçasının hepsi hatalı, ${karar}, ${kolOnce ? 'parti' : 'ana iş'} önce: araya giren operasyonun hedefi 5`, async () => {
      const { k, kol } = await kur(rota, 20, katil);
      await t.plan(kol);
      if (rota === DALLI) await t.say(k.id, 9, 27);
      const h = await t.hataliylaKolsuz(k.id, 5);
      await t.karar(h, karar);
      assert.deepEqual([...new Set(await ekleri(k.id))], [5]);
      for (const e of kolOnce ? [kol, k.id] : [k.id, kol]) await t.hepsi(e);
      await t.temiz(k);
    });
  }
  // 25'in arkasına giren ek operasyonlar öteki dalın 27'sini atlar.
  // Kabul edilen parti hemen ana işe katılır, sonradan ayrı ilerleyecek kol kalmaz.
  for (const [karar, once] of [['rework', true], ['rework', false], ['kabul', true]] as const) {
    test(`dallı rota, partinin 4 parçası da hatalı, ${karar}, "Ayrı ilerler" ${once ? 'önce' : 'sonra'}: öteki dal 9 yapılır, parti bekler, hiçbir parça kaybolmaz`, async () => {
      const { k, kol } = await kur(DALLI, 20, 30);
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
    const { k, kol } = await kur(IKI_ADIMLI, 20, 30);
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
    const { k, kol } = await kur(IKI_ADIMLI, 20, 30);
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
    const { k, kol } = await kur(ONCULLU, 20, 40);
    await t.say(kol, 4, 20);
    await t.karar(await t.hataliylaKolsuz(kol, 4), 'rework');
    await t.plan(kol);
    await t.makineVer(kol, true);
    await t.hepsi(kol);
    assert.equal((await t.stokta(k)).ürün, 4);
    await t.hepsi(k.id);
    await t.temiz(k);
  });
  // Öteki dal ana işte bütün parça için yapılır; orada ayrılan 9 parçanın ek operasyonları da öyledir.
  for (const [ad, rota] of [['birleşme dalsız', bOnde(null)], ['birleşme A dalında', bOnde('A')], ['birleşme B dalında', bOnde('B')], ['malzemenin dalı adsız', bOnde(null, null)]] as const) {
    for (const karar of ['rework', 'kabul'] as const) test(`B dalından bölünür, ${ad}, öteki dalda 9 parçanın hepsi hatalı, ${karar}: ek operasyon 9 yapılır, parti bekler`, async () => {
      const { k, kol } = await kur(rota, 12, 30);
      await t.makineVer(k.id);
      const isEmri = (await t.adimlari(k.id)).find((a) => a.op === 15)!.id;
      await t.tx((db) => emirBaslat(db, t.kim('operator'), k.id, undefined, undefined, isEmri));
      const h = await t.hatali(k.id, 9);
      await t.karar(h, karar);
      await t.plan(kol);
      await t.makineVer(k.id, true);
      assert.deepEqual([...new Set(await ekleri(k.id))], [9]);
      await t.say(kol, 4, 12);
      await assert.rejects(t.say(kol, 4, 30), BEKLER);
      await t.hepsi(k.id);
      await t.hepsi(kol);
      await t.temiz(k);
    });
  }
  for (const karar of ['kabul', 'sartli_kabul', 'rework', 'hurda'] as const) for (const once of [true, false]) {
    test(`hatalı parçanın kolu ayrı ilerler, karar ${once ? 'önce' : 'sonra'}, ${karar}: öteki dal 9 yapılır, ara parça kalmaz`, async () => {
      const k = await t.isAc(DALLI);
      await t.say(k.id, 9, 10);
      const [h] = await t.hataliylaBitir(k.id, 8, 1);
      if (once) await t.karar(h!, karar);
      // Kararı kabul olan parça hemen ana işe döner, hurdanın kolu kapanır: ayrı ilerleyecek kol kalmaz.
      if (!once || karar === 'rework') await t.plan(h!.kol);
      assert.equal((await t.hedefleri(k.id))[27], 9);
      if (!once) await t.karar(h!, karar);
      await t.say(k.id, 9, 27);
      if (karar !== 'hurda') await t.hepsi(h!.kol);
      await t.hepsi(k.id);
      const son = await t.stokta(k);
      assert.deepEqual(Object.keys(son).filter((x) => !x.startsWith('ürün') && !(karar === 'hurda' && x === 'ikinci OP27')), [], JSON.stringify(son));
      assert.equal(Object.entries(son).filter(([x]) => x.startsWith('ürün')).reduce((n, [, a]) => n + a, 0), karar === 'hurda' ? 8 : 9);
    });
  }
});
