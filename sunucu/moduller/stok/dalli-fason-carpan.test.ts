import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { fasonOrtami, type FasonIsi } from './elle-payi-fason-ortak.test.ts';
import type { DalAdimi } from './elle-payi-ortak.test.ts';

// 5064: dalın içindeki fason adımı dal çarpanıyla. Mamul başına A dalında 3 parça, 3 parçaya 2 kg; 3 mamul, 9 parça, 6 kg.
const rota = (fasonCarpani = 3, ilkCarpan = 3, ham = '2'): DalAdimi[] => [
  { op: 5, dal: 'B', oncul: [], ikinci: '1' }, { op: 10, dal: 'A', oncul: [], ham, carpan: ilkCarpan }, { op: 15, dal: 'A', carpan: fasonCarpani, oncul: [10] }, { op: 30, oncul: [5, 15] },
];

describe('5064 dalın içindeki fasonda dal çarpanı (gerçek PostgreSQL)', () => {
  const t = fasonOrtami('stok_dalli_fason_carpan');
  const { o, say, gidis, donusYazildi, gidisDuzelt, firmada, istasyonda, tamamla, denkMi } = t;
  const kurSay = async (g: { adimlar?: DalAdimi[]; adet?: number; stok?: string; parca?: number } = {}): Promise<FasonIsi> => {
    const x = await t.isKur({ adimlar: g.adimlar ?? rota(), fasonOp: 15, adet: g.adet ?? 3, stok: g.stok ?? '6' });
    await say(x.k.id, g.parca ?? 9, 0, 10);
    return x;
  };
  const bitir = async (x: FasonIsi): Promise<void> => {
    assert.deepEqual([await firmada(x), await istasyonda(x)], [[], []]);
    assert.equal(await tamamla(x), 200);
  };
  test('9 parça 3 + 6 gider, 3 + 6 döner; her seferinde kendi malzemesi', async () => {
    const x = await kurSay();
    assert.equal(await gidis(x, 3), 0);
    assert.deepEqual([await firmada(x), await istasyonda(x)], [[[10, 2]], [[10, 4]]]);
    assert.equal(await gidis(x, 6), 0);
    assert.deepEqual([await firmada(x), await istasyonda(x)], [[[10, 6]], []]);
    await donusYazildi(x, 3);
    assert.deepEqual(await firmada(x), [[10, 4]]);
    await donusYazildi(x, 6);
    await bitir(x);
  });
  test('9 parça tek seferde', async () => {
    const x = await kurSay();
    assert.equal(await gidis(x, 9), 0);
    assert.deepEqual(await firmada(x), [[10, 6]]);
    await donusYazildi(x, 9);
    await bitir(x);
  });
  test('kesirli birim: 3 parçaya 2 kg, 30 mamul; 90 parça 40 + 50 gider, son parça da gider', async () => {
    const x = await kurSay({ adet: 30, stok: '60', parca: 90 });
    assert.equal(await gidis(x, 40), 0);
    assert.equal(await gidis(x, 50), 0);
    assert.deepEqual([await firmada(x), await istasyonda(x)], [[[10, 60]], []]);
    for (const n of [1, 7, 10, 9, 10, 10, 10, 10, 10, 10, 3]) await donusYazildi(x, n);
    await bitir(x);
  });
  test('parça fasonda üçe bölünür: önceki adımın 3 parçasından 9 parça; 1 + 1 + 7 gider, 2 + 7 döner', async () => {
    const x = await kurSay({ adimlar: rota(3, 1, '50'), stok: '150', parca: 3 });
    for (const n of [1, 1, 7]) assert.equal(await gidis(x, n), 0);
    assert.deepEqual([await firmada(x), await istasyonda(x)], [[[10, 150]], []]);
    await donusYazildi(x, 2);
    // Dönen miktarın tamamı fasonun hâline geçer; bindelik adet yuvarlaması önceki hâlde parça bırakmaz.
    assert.deepEqual((await t.stokOzeti(x)).map((s) => [s[1], s[3]]).sort(), [[10, 116.666], [15, 33.334]]);
    await donusYazildi(x, 7);
    await bitir(x);
    assert.deepEqual((await t.stokOzeti(x)).map((s) => [s[1], s[3]]), [[15, 150]]);
  });
  test('üç parça fasonda birleşir: 9 parçadan 3; 1 + 2 gider, döner', async () => {
    const x = await kurSay({ adimlar: rota(1, 3) });
    assert.equal(await gidis(x, 1), 0);
    assert.deepEqual(await firmada(x), [[10, 2]]);
    assert.equal(await gidis(x, 2), 0);
    await donusYazildi(x, 3);
    await bitir(x);
  });
  test('gidiş 6\'dan 3\'e düzeltilir: 3 parçanın malzemesi istasyona döner', async () => {
    const x = await kurSay();
    await gidis(x, 6);
    assert.equal((await gidisDuzelt(x, 3)).durum, 200);
    assert.deepEqual([await firmada(x), await istasyonda(x)], [[[10, 2]], [[10, 4]]]);
    await gidis(x, 6);
    await donusYazildi(x, 9);
    await bitir(x);
  });
  test('iş sonuna kadar: dönen parça birleştirmede tükenir, stokta artık kalmaz', async () => {
    const x = await kurSay();
    await say(x.k.id, 3, 0, 5);
    await gidis(x, 4); await gidis(x, 5);
    await donusYazildi(x, 9);
    assert.equal(await tamamla(x), 200);
    await t.istasyonaAl(x);
    await say(x.k.id, 3, 0, 30);
    await denkMi(x.k);
  });
  for (const elle of ['1', '2', '6']) test(`hammaddenin ${elle} kg'ı elle verilmiş: 9 parçanın hepsi 3 + 6 gider, döner`, async () => {
    const x = await t.isKur({ adimlar: rota(), fasonOp: 15, adet: 3, stok: '6' });
    await t.verildi(x.k, elle);
    await say(x.k.id, 9, 0, 10);
    assert.deepEqual([await gidis(x, 3), await gidis(x, 6)], [0, 0]);
    assert.deepEqual(await firmada(x), [[10, 6]]);
    await donusYazildi(x, 9);
    await bitir(x);
  });
  test('hammaddenin 2 kg\'ı elle verilmiş, bir parça hurda: hurda kendi payını (2/3 kg) tüketir, 8 parçanın hepsi gider', async () => {
    const x = await t.isKur({ adimlar: rota(), fasonOp: 15, adet: 3, stok: '6' });
    await t.verildi(x.k, '2');
    await say(x.k.id, 8, 1, 10);
    assert.equal(await gidis(x, 8), 0);
    assert.deepEqual((await firmada(x)).map(([s, m]) => [s, Math.round(m! * 100) / 100]), [[10, 5.33]]);
  });
  test('hammaddenin hepsi elle verilmiş, fasondan önceki adımda üç parça bire iner: 3 parçanın hepsi gider, döner', async () => {
    const x = await t.isKur({ adimlar: [rota()[0]!, { op: 10, dal: 'A', oncul: [], ham: '5', carpan: 3 }, { op: 12, dal: 'A', oncul: [10] }, { op: 15, dal: 'A', oncul: [12] }, rota()[3]!], fasonOp: 15, adet: 3, stok: '15' });
    await t.verildi(x.k, '15');
    await say(x.k.id, 9, 0, 10); await say(x.k.id, 3, 0, 12);
    assert.deepEqual([await gidis(x, 1), await gidis(x, 2)], [0, 0]);
    assert.deepEqual(await firmada(x), [[12, 15]]);
    await donusYazildi(x, 3);
    await bitir(x);
  });
  test('hammaddenin hepsi elle verilmiş, dönen 4 parçanın biri hasarlı: hasar kendi payını tüketir, kalan 5 parça gider', async () => {
    const x = await t.isKur({ adimlar: rota(), fasonOp: 15, adet: 3, stok: '6' });
    await t.verildi(x.k, '6');
    await say(x.k.id, 9, 0, 10);
    assert.equal(await gidis(x, 4), 0);
    assert.equal((await t.donus(x, 3, { fasonIsi: { isEmriId: x.isEmriId, hasarAdet: 1 } })).durum, 200);
    assert.equal(await gidis(x, 5), 0);
  });
  // Düzeltmeden önce üç parçayla altı kilo birden gitmiş gibi.
  const fazlaGitmis = async (): Promise<FasonIsi> => {
    const x = await kurSay();
    await gidis(x, 3);
    await o().sahip.tx(async (db) => {
      await db.sorgu('ALTER TABLE stok_hareketi DISABLE TRIGGER stok_hareketi_degismez');
      await db.sorgu("UPDATE stok_hareketi SET miktar = 6 WHERE malzeme_id = $1 AND aciklama LIKE 'Fason gönderimi%'", [x.k.ham]);
      await db.sorgu('ALTER TABLE stok_hareketi ENABLE TRIGGER stok_hareketi_degismez');
      await db.sorgu('DELETE FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND miktar = 4', [x.k.ham, x.k.konum]);
      await db.sorgu('UPDATE stok_bakiye SET miktar = 6 WHERE malzeme_id = $1 AND miktar = 2', [x.k.ham]);
    });
    assert.deepEqual([await firmada(x), await istasyonda(x)], [[[10, 6]], []]);
    return x;
  };
  test('önceden fazla gitmiş açık gidiş: kalan gidiş eksik sayılır; dönüşler kendi miktarıyla döner, iş kapanınca firmada artık kalmaz', async () => {
    const x = await fazlaGitmis();
    assert.equal(await gidis(x, 6), 6);
    assert.deepEqual(await firmada(x), [[10, 6]]);
    await donusYazildi(x, 3);
    assert.deepEqual(await firmada(x), [[10, 4]]);
    await donusYazildi(x, 6);
    await bitir(x);
  });
  test('önceden fazla gitmiş gidiş sıfıra düzeltilir: yalnız üç parçanın miktarı döner, fazlası firmada görünür kalır', async () => {
    const x = await fazlaGitmis();
    assert.equal((await gidisDuzelt(x, 0)).durum, 200);
    assert.deepEqual([await firmada(x), await istasyonda(x)], [[[10, 4]], [[10, 2]]]);
  });
});
