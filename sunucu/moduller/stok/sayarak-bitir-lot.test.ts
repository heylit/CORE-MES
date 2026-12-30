import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { emirSayim } from '../uretim-emirleri/disari.ts';
import { DUZ, ONCULLU } from './gec-karar-ortak.test.ts';
import type { Rota } from './malzemesiz-ilk-adim-ortak.test.ts';
import { sayarakBitirOrtami } from './sayarak-bitir-ortak.test.ts';

// İki operatör birlikte bitirir, istasyonda iki lot durur, işin operasyonları birbirinden bağımsızdır.
const DALLI: Rota = { ad: 'dallı', malzemesiz: [], adimlar: [{ op: 10, dal: 'A', ham: '5', oncul: [] }, { op: 20, dal: 'B', ham: '5', oncul: [] }, { op: 30, dal: 'A', oncul: [10] }, { op: 40, oncul: [30, 20] }] };

for (const lotlu of [true, false]) describe(`5479: birlikte bitirme ve iki lot, lot akışı ${lotlu ? 'açık' : 'kapalı'}`, { timeout: 280_000 }, () => {
  const t = sayarakBitirOrtami(`stok_sayarak_lot_${lotlu ? 'lotlu' : 'lotsuz'}`, lotlu);

  for (const r of [DUZ, ONCULLU]) test(`${r.ad} rota: aynı işin iki partisi ve ana iş aynı anda "Evet" der, üçü de yazılır`, async () => {
    const x = await t.isAc(r);
    await t.baslaSay(x.id, 10, 9);
    await t.bitir(x.id, 10);
    const kollar = [await t.kolAyir(x.id, 2, 3, 40), await t.kolAyir(x.id, 2, 2, 40)] as const;
    for (const [e, burada, sonra] of [[kollar[0], 1, 3], [kollar[1], 1, 2], [x.id, 2, 4]] as const) { await t.baslaSay(e, 20, burada); await t.baslaSay(e, 30, sonra); }
    const istekler = await Promise.all([t.kayitlar(kollar[0], 20, 2), t.kayitlar(kollar[1], 20, 1), t.kayitlar(x.id, 20, 2)]);
    const cevaplar = await Promise.all(istekler.map((g) => t.yolla(g)));
    assert.deepEqual(cevaplar.map((c) => [c.durum, c.govde.sonuc]), [[200, 'yazildi'], [200, 'yazildi'], [200, 'yazildi']], JSON.stringify(cevaplar.map((c) => c.govde)));
    assert.deepEqual([await t.hal(kollar[0], 20), await t.hal(kollar[1], 20), await t.hal(x.id, 20)],
      [{ durum: 'tamam', saglam: 3 }, { durum: 'tamam', saglam: 2 }, { durum: 'tamam', saglam: 4 }]);
    for (const e of [...kollar, x.id]) await t.bitir(e, 30);
    assert.deepEqual(await t.parcalar(x), { 'OP30 serbest': 9 });
    assert.equal(await t.eksiler(x), 0);
  });

  test('bağımsız operasyon öteki dalın saydığını sormaz', async () => {
    const x = await t.isAc(DALLI);
    await t.baslaSay(x.id, 10, 2);
    await t.baslaSay(x.id, 20, 9);
    assert.equal(await t.eksik(x.id, 10), null);
    await t.baslaSay(x.id, 30, 3);
    assert.deepEqual(await t.eksik(x.id, 10), { adet: 1, opNo: 30, sonrakinde: 3, burada: 2 });
    assert.equal(await t.eksik(x.id, 20), null);
  });
});

describe('5479: operasyonda iki lot varken "Evet"', { timeout: 280_000 }, () => {
  const t = sayarakBitirOrtami('stok_sayarak_iki_lot', true);
  const lotIdsi = async (e: number): Promise<number> => (await t.s().tek<{ id: number }>('SELECT id::int FROM stok_refakat_partisi WHERE uretim_emri_id = $1 AND lot_no IS NOT NULL ORDER BY id LIMIT 1', [e]))!.id;

  test('kart okutulmadan hiçbir şey yazılmaz ve iş bitmez; katılan partinin kartıyla sayılıp biter', async () => {
    const x = await t.isAc(DUZ);
    await t.baslaSay(x.id, 10, 9);
    await t.bitir(x.id, 10);
    const kol = await t.kolAyir(x.id, 2, 4, 30);
    for (const [e, adet] of [[kol, 4], [x.id, 5]] as const) { await t.baslaSay(e, 20, adet); await t.bitir(e, 20); }
    const ana = await lotIdsi(x.id), parti = await lotIdsi(kol);
    const kartla = async (op: number, adet: number, kart: number): Promise<void> => {
      const isEmriId = await t.adimId(x.id, op);
      await t.terminalden((db) => emirSayim(db, t.kim('operator'), x.id, { tur: 'saglam', adet, refakatPartisiId: kart }, { isEmriId, ilkParca: 'gerekmez' }));
    };
    await t.baslat(x.id, 30);
    await kartla(30, 5, ana);
    await t.baslat(x.id, 40);
    await kartla(40, 5, ana);
    await kartla(40, 4, parti);
    assert.equal((await t.eksik(x.id, 30))?.adet, 4);
    const once = await t.parcalar(x);
    const g = await t.kayitlar(x.id, 30, 4);
    const kartsiz = await t.yolla(g);
    assert.equal(kartsiz.durum, 409, JSON.stringify(kartsiz.govde));
    assert.match(kartsiz.govde.mesaj ?? '', /malzeme kartını okutarak yapın/);
    assert.deepEqual([await t.hal(x.id, 30), await t.parcalar(x)], [{ durum: 'calisiyor', saglam: 5 }, once]);
    const kartli = await t.yolla({ ...g, sayim: { ...g.sayim, refakatPartisiId: parti } });
    assert.deepEqual([kartli.durum, kartli.govde.sonuc], [200, 'yazildi'], JSON.stringify(kartli.govde));
    assert.deepEqual(await t.hal(x.id, 30), { durum: 'tamam', saglam: 9 });
    // Sonraki operasyonun kart okutularak sayılmış eksisi o operasyon bitince kapanır.
    await t.bitir(x.id, 40);
    assert.deepEqual(await t.parcalar(x), { 'ürün serbest': 9 });
    assert.equal(await t.eksiler(x), 0);
  });
});
