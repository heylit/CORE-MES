import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { AdliDeger, icerikFarki, kodAdi, type FarkBolumu } from './icerik-farki.ts';

const ADLAR = { a: 'Birinci', b: 'İkinci' };
const bolum = (alanlar: Record<string, unknown>, kimlik = 'x', yer: string | null = null): FarkBolumu => ({ kimlik, yer, alanlar });
const fark = (eski: FarkBolumu[], yeni: FarkBolumu[]) => icerikFarki(eski, yeni, ADLAR);
const sayi = (eski: unknown, yeni: unknown) => icerikFarki([bolum({ a: eski })], [bolum({ a: yeni })], ADLAR, ['a']).map((s) => [s.eski, s.yeni]);
const deger = (eski: unknown, yeni: unknown) => fark([bolum({ a: eski })], [bolum({ a: yeni })]).map((s) => [s.eski, s.yeni]);

describe('donmuş iki içeriğin farkı (4952)', () => {
  test('yalnız değişen alan, görünen adı ve yeriyle; adı bilinmeyen alan kaybolmaz', () => {
    assert.deepEqual(fark([bolum({ a: 1, b: 2, c: 3 }, 'x', 'Eski yer')], [bolum({ a: 1, b: 4, c: 5 }, 'x', 'Yeni yer')]), [
      { yer: 'Yeni yer', alan: 'İkinci', eski: '2', yeni: '4' }, { yer: 'Yeni yer', alan: 'c', eski: '3', yeni: '5' }]);
  });

  test('boş değer boştur: null, boş metin ve boş liste; alan eski içerikte hiç yoksa "Kayıtta yok", yenide yoksa boş', () => {
    assert.deepEqual([deger(null, 'x'), deger('x', ''), deger([], [1])], [[[null, 'x']], [['x', null]], [[null, '1']]]);
    assert.deepEqual(fark([bolum({})], [bolum({ a: 'x' })]), [{ yer: null, alan: 'Birinci', eski: 'Kayıtta yok', yeni: 'x' }]);
    assert.deepEqual(fark([bolum({ a: 'x' })], [bolum({})]), [{ yer: null, alan: 'Birinci', eski: 'x', yeni: null }]);
    assert.deepEqual(fark([bolum({})], [bolum({ a: null })]), [], 'eklenen boş alan fark değildir');
  });

  test('sayı alanı virgülle ve sondaki sıfırsız yazılır; tam sayının sıfırı ve sayı olmayan metin değişmez', () => {
    assert.deepEqual(sayi('2.50', '-10.0'), [['2,5', '-10']]);
    assert.deepEqual(sayi('100', 'ORN-10.50.H'), [['100', 'ORN-10.50.H']]);
    assert.deepEqual(deger(2.5, 100), [['2,5', '100']]);
  });

  test('metin sayıya benzese de yazıldığı gibi kalır', () => {
    assert.deepEqual(deger('1.1', '1.10'), [['1.1', '1.10']]);
    assert.deepEqual(deger('2026-12-24', 0), [['2026-12-24', '0']]);
    assert.deepEqual(deger(false, true), [['Hayır', 'Evet']]);
    assert.deepEqual(deger(['1.50', 'a'], [1.5]), [['1.50, a', '1,5']]);
  });

  test('nesnede anahtar sırası fark değildir, değeri farktır', () => {
    assert.deepEqual(deger({ x: 1, y: [{ p: 1, r: 2 }] }, { y: [{ r: 2, p: 1 }], x: 1 }), []);
    assert.equal(deger({ x: 1 }, { x: 2 }).length, 1);
  });

  test('adlı değer kimliğiyle karşılaştırılır, adıyla yazılır; bilinmeyen kod kendisiyle yazılır', () => {
    assert.deepEqual(deger(new AdliDeger(7, 'Eski ad'), new AdliDeger(7, 'Yeni ad')), []);
    assert.deepEqual(deger(new AdliDeger(7, 'Aynı ad'), new AdliDeger(8, 'Aynı ad')), [['Aynı ad', 'Aynı ad']]);
    assert.deepEqual(deger(kodAdi({ k: 'Kod adı' }, 'k'), kodAdi({ k: 'Kod adı' }, 'z')), [['Kod adı', 'z']]);
    assert.deepEqual([kodAdi({}, null), kodAdi({}, undefined)], [null, null]);
  });

  test('eklenen ve çıkarılan bölüm tek satırdır; bölümün sırası fark değildir, yinelenen kimlik sırasıyla eşlenir', () => {
    const [p, r] = [bolum({ a: 1 }, 'p', 'P'), bolum({ a: 2 }, 'r', 'R')];
    assert.deepEqual(fark([p], [r]), [{ yer: 'R', alan: 'Satır', eski: null, yeni: 'Eklendi' }, { yer: 'P', alan: 'Satır', eski: null, yeni: 'Çıkarıldı' }]);
    assert.deepEqual(fark([p, r], [r, p]), []);
    const [bir, iki] = [bolum({ a: 1 }, 't', 'T'), bolum({ a: 2 }, 't', 'T')];
    assert.deepEqual(fark([bir, iki], [bir, bolum({ a: 3 }, 't', 'T')]), [{ yer: 'T', alan: 'Birinci', eski: '2', yeni: '3' }]);
    assert.deepEqual(fark([bir], [bir, iki]), [{ yer: 'T', alan: 'Satır', eski: null, yeni: 'Eklendi' }]);
  });
});
