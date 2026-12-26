import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { ayarVeGecikme, gostergeler } from './kurallar.ts';
import { emirDonusu, emrinBitisi, kayitGerekir, plandakiDisIsler, sondakiDonus } from './fason-donusu-kurallar.ts';

const SAAT = 3_600_000;
describe('5217: sondaki dış işin dönüşü', () => {
  const son = { isEmriId: 9, oncullerIdleri: [1, 2], bitenIdleri: [] as number[], izi: '9:5:3', zincirdeGiden: false };
  const kayit = { isEmriId: 9, onculler: [1, 2], izi: '9:5:3', cikis: 10 * SAAT, donus: 50 * SAAT };
  const yerler = (l: Record<number, number>) => (id: number) => (l[id] === undefined ? null : l[id] * SAAT);
  // Gün sayısından çıkan hesap hep 1000. saattir.
  const f = (x: Partial<typeof son>, l: Record<number, number>, simdi = 0, k: typeof kayit | undefined = kayit) => {
    const d = sondakiDonus({ ...son, ...x }, k, yerler(l), simdi * SAAT, () => 1000 * SAAT);
    return d === null ? null : d / SAAT;
  };

  test('kayıtlı dönüş öncül çıkışı kaçırmadıkça değişmez, kaçırırsa o kadar kayar; öncülün yeri yoksa bilinmez', () => {
    assert.deepEqual([f({}, { 1: 3, 2: 10 }), f({}, { 1: 3, 2: 12 }), f({}, { 1: 3, 2: 9 }, 14), f({}, { 1: 3 })], [50, 52, 54, null]);
  });
  test('öncülün bitmesi kaydı eskitmez; yeni, değişen ya da kalkan öncül ve dış adım eskitir', () => {
    assert.deepEqual([f({ oncullerIdleri: [2], bitenIdleri: [1] }, { 2: 9 }), f({ oncullerIdleri: [], bitenIdleri: [1, 2] }, {}, 8), f({ oncullerIdleri: [], bitenIdleri: [1, 2] }, {}, 13)], [50, 50, 53]);
    assert.deepEqual([f({ oncullerIdleri: [2] }, { 2: 9 }), f({ oncullerIdleri: [1, 2, 3] }, { 1: 1, 2: 1, 3: 1 }), f({ izi: '9:6:3' }, { 1: 1, 2: 1 }), f({ izi: '9:5:3|8:5:1' }, { 1: 1, 2: 1 })], [1000, 1000, 1000, 1000]);
    assert.equal(sondakiDonus(son, undefined, yerler({ 1: 1, 2: 1 }), 0, () => 7), 7);
  });
  test('art arda iki fasonun ilki dönünce kayıt sürer, kalan kendi süresinden önce dönmez; ilk fason kaldırılırsa kayıt eskir', () => {
    const iki = { ...kayit, izi: '9:5:3|8:5:1' }, g = (biten: number[], hesap: number) => sondakiDonus({ ...son, oncullerIdleri: [], bitenIdleri: biten }, iki, yerler({}), 30 * SAAT, () => hesap * SAAT)! / SAAT;
    assert.deepEqual([g([1, 2, 8], 40), g([1, 2, 8], 60), g([1, 2], 40)], [50, 60, 40]);
  });
  test('firmaya gitmiş parça öncüle bakmaz, süresi geçtiyse şimdi döner', () => {
    assert.deepEqual([f({ zincirdeGiden: true }, {}), f({ zincirdeGiden: true }, {}, 60)], [50, 60]);
  });
  test('birden çok kolu dışarıda biten emirde en geç dönüş; biri bilinmiyorsa bilinmez', () => {
    assert.deepEqual([...emirDonusu([{ uretimEmriId: 1, donus: 5 }, { uretimEmriId: 1, donus: 3 }, { uretimEmriId: 2, donus: null }, { uretimEmriId: 2, donus: 7 }, { uretimEmriId: 3, donus: 1 }])], [[1, 5], [2, null], [3, 1]]);
  });
  test('plandaki dış iş: ardındaki bekleme dönüşe girer; iç iş, biten iş ve karşılığı olmayan iş alınmaz', () => {
    const op = (id: string, m: string, S: number, C: number, bitti = false) => ({ id, m, S, C, bitti });
    const ops = [op('1.10', '5', 0, 4), op('1.20', '@9', 16, 64), op('1.b20', '', 64, 72), op('2.20', '@9', 1, 2, true), op('3.20', '@9', 1, 2)];
    assert.deepEqual([...plandakiDisIsler({ ops, kimlik: { '1.10': 'A|10', '1.20': 'A|20', '1.b20': 'A|20', '2.20': 'B|20' } })], [['A|20', { S: 16, C: 72 }]]);
  });
  test('gün sayısından çıkan dönüş plandakiyle aynıysa kayıt gerekmez; siparişteki günde bir günden az fark saat farkıdır', () => {
    const h = (fark: number, siparisten: boolean) => kayitGerekir(100 * SAAT, { an: (100 + fark) * SAAT, siparisten });
    assert.deepEqual([h(0.2, false), h(1, false), h(23, true), h(24, true), kayitGerekir(1, null)], [false, true, false, true, true]);
  });
  test('emrin bitişi iç işlerin ve dönüşün en geçidir; yerleşmemiş işi ya da bilinmeyen dönüşü olan emrinki bilinmez', () => {
    const y = [{ isEmriId: 1, bitis: 10 }, { isEmriId: 1, bitis: 12 }, { isEmriId: 2, bitis: 8 }];
    assert.deepEqual([emrinBitisi({ isSayisi: 2 }, y), emrinBitisi({ isSayisi: 2, donusDk: 40 }, y), emrinBitisi({ isSayisi: 2, donusDk: 5 }, y)], [12, 40, 12]);
    assert.deepEqual([emrinBitisi({ isSayisi: 3, donusDk: 40 }, y), emrinBitisi({ isSayisi: 2, donusDk: null }, y), emrinBitisi({ isSayisi: 0 }, []), emrinBitisi({ isSayisi: 0, donusDk: 7 }, [])], [null, null, null, 7]);
  });
  test('göstergeler: geciken, zamanında, atölyede kalma, ceza ve ağırlıklı gecikme dönüşle hesaplanır', () => {
    const y = [1, 2].map((id) => ({ isEmriId: id, uretimEmriId: id, baslangic: 0, bitis: 600, anahtar: 'm:1', ad: 'ORN', istasyon: null, ayarDk: 0 }));
    const emirler = [{ id: 1, teslimDk: 2880, isSayisi: 1, donusDk: 4320 }, { id: 2, teslimDk: 2880, isSayisi: 1 }, { id: 3, teslimDk: 2880, isSayisi: 0, donusDk: 2880 }, { id: 4, teslimDk: 2880, isSayisi: 0, donusDk: 3000 }];
    let ceza: (number | null)[] = [];
    const g = gostergeler(y, emirler, 10_000, () => 1, {}, (l) => { ceza = l.map((x) => x.bit); return { tl: 1, bilinmeyen: 0 }; });
    assert.deepEqual([g.geciken, g.zamanindaYuzde, g.ortAtolyeGun, g.emirSayisi, g.isEmriSayisi, ceza], [2, 50, 1.7, 4, 2, [4320, 600, 2880, 3000]]);
    assert.equal(ayarVeGecikme(y, emirler.map((e) => ({ ...e, oncelik: 1, pay: 1 }))).agirlikliGecikmeSaat, (24 + 2) * 4);
  });
});
