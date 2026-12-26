import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { birimlerinBiraktigi, type SatirHareketi } from './birakilan-kurallar.ts';

const h = (miktar: number, g: Partial<SatirHareketi> = {}): SatirHareketi => ({ id: null, birim: 1, miktar: BigInt(miktar), geriAlma: false, geriAlinan: null, karsi: null, ...g });
const URUN = { karsi: '10' };
const sonuc = (...l: SatirHareketi[]): [number, number][] => [...birimlerinBiraktigi(l)].map(([b, m]): [number, number] => [b, Number(m)]).sort((a, b) => a[0] - b[0]);

describe('5218: işin satırda bıraktığı parça', () => {
  test('önce ortak stoktan kullanılan, sonradan gelenden düşmez', () => { assert.deepEqual(sonuc(h(-3), h(2)), [[1, 2]]); });
  test('gelenden sonra kullanılan düşer', () => { assert.deepEqual(sonuc(h(-3), h(2), h(-1)), [[1, 1]]); });
  for (const [ad, bag] of [['bağlı', true], ['bağsız', false]] as const) {
    const geri = (m: number): SatirHareketi => h(m, bag ? { geriAlma: true, geriAlinan: '1' } : URUN);
    const cikis = h(-3, { id: '1', ...URUN });
    test(`ortaktan kullanıp geri verenin bıraktığı yoktur (${ad})`, () => {
      assert.deepEqual(sonuc(cikis, geri(3)), []);
      assert.deepEqual(sonuc(cikis, h(2), geri(3)), [[1, 2]]);
      assert.deepEqual(sonuc(cikis, geri(3), h(2)), [[1, 2]]);
    });
    test(`tek çıkışta önce ortaktan alınan döner (${ad})`, () => {
      assert.deepEqual(sonuc(h(1), cikis, geri(2)), []);
      assert.deepEqual(sonuc(h(1), cikis, geri(3)), [[1, 1]]);
    });
  }
  test('bağsız geri dönüş son çıkıştan başlar', () => {
    assert.deepEqual(sonuc(h(-3, URUN), h(2), h(-2, URUN), h(2, URUN)), [[1, 2]]);
    assert.deepEqual(sonuc(h(-3, URUN), h(2), h(-2, URUN), h(3, URUN)), [[1, 2]]);
  });
  test('bağlı geri alma, son çıkışı değil bağlı olduğunu geri alır', () => {
    assert.deepEqual(sonuc(h(-3, { id: '1' }), h(2), h(-2, { id: '2' }), h(3, { geriAlma: true, geriAlinan: '1' })), []);
  });
  test('başka hâlden giren, üretimdir: bırakılan sayılır', () => {
    assert.deepEqual(sonuc(h(5, { karsi: '0' })), [[1, 5]]);
    assert.deepEqual(sonuc(h(5, { karsi: '0' }), h(-2, { karsi: '20' }), h(1, { karsi: '0' })), [[1, 4]]);
  });
  test('gelişin geri alınması bırakılandan düşer', () => { assert.deepEqual(sonuc(h(2, { id: '1' }), h(-2, { geriAlma: true, geriAlinan: '1' })), []); });
  test('kardeşin önce ortaktan kullandığı düşmez, sonra fazladan aldığı düşer ve azaltınca döner', () => {
    const kardes = (m: number): SatirHareketi => h(m, { birim: 2, ...URUN });
    assert.deepEqual(sonuc(kardes(-3), h(2)), [[1, 2]]);
    assert.deepEqual(sonuc(h(2), kardes(-1)), [[1, 1]]);
    assert.deepEqual(sonuc(h(2), kardes(-1), kardes(1)), [[1, 2]]);
  });
  test('kardeşin fazlası önce en eski bırakılandan düşer; kendi bıraktığı varken kimseninkini almaz', () => {
    assert.deepEqual(sonuc(h(2, { birim: 3 }), h(2), h(-3, { birim: 2 })), [[1, 1]]);
    assert.deepEqual(sonuc(h(2), h(1, { birim: 2 }), h(-1, { birim: 2 })), [[1, 2]]);
  });
  test('sayılıp azaltılan parça sıradaki yerini korur: üçüncünün fazlası yine en eskiden düşer', () => {
    const iki = (m: number): SatirHareketi => h(m, { birim: 2, ...URUN });
    const kalan = sonuc(h(4), h(2, { birim: 2 }), h(-4, { birim: 3 }));
    assert.deepEqual(kalan, [[2, 2]]);
    assert.deepEqual(sonuc(h(4), h(2, { birim: 2 }), iki(-1), iki(1), h(-4, { birim: 3 })), kalan);
    assert.deepEqual(sonuc(h(4), h(2, { birim: 2 }), iki(-2), iki(2), h(-4, { birim: 3 })), kalan);
  });
  test('bağsız giriş, başka hâle ya da başka birimin yaptığı çıkışı geri almaz', () => {
    assert.deepEqual(sonuc(h(-3, { karsi: '20' }), h(2, { karsi: '0' })), [[1, 2]]);
    assert.deepEqual(sonuc(h(-3, { birim: 2, ...URUN }), h(2, URUN)), [[1, 2]]);
  });
  test('kesirli kiloda artan binde kalmaz', () => { assert.deepEqual(sonuc(h(-1000), h(333), h(333), h(334), h(-333)), [[1, 667]]); });
});
