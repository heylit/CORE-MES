import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { gecerliBirimFiyat } from './kurallar.ts';

// 4675: malzemenin tek birim fiyatı. Tutarlar uydurmadır.
describe('4675: geçerli birim fiyat (saf)', () => {
  const KUR = new Map([['TRY', '1'], ['EUR', '50.5']]);
  test('Finans maliyeti kg fiyatının yerine geçer; yoksa kg fiyatı; ikisi de yoksa bilinmiyor', () => {
    assert.deepEqual(gecerliBirimFiyat({ birimMaliyet: '80.0000', paraBirimi: 'TRY' }, KUR, '100'), { tryBirimFiyati: '80.0000', kaynak: 'finans' });
    assert.deepEqual(gecerliBirimFiyat({ birimMaliyet: '80.0000', paraBirimi: 'TRY' }, KUR, null), { tryBirimFiyati: '80.0000', kaynak: 'finans' });
    assert.deepEqual(gecerliBirimFiyat(undefined, KUR, '100'), { tryBirimFiyati: '100', kaynak: 'satin-alma' });
    assert.deepEqual(gecerliBirimFiyat(undefined, KUR, null), { tryBirimFiyati: null, kaynak: null });
  });
  test('sıfır Finans maliyeti girilmiş fiyattır, kg fiyatına düşmez', () => {
    assert.deepEqual(gecerliBirimFiyat({ birimMaliyet: '0.0000', paraBirimi: 'TRY' }, KUR, '100'), { tryBirimFiyati: '0.0000', kaynak: 'finans' });
  });
  test('dövizli Finans maliyeti günün kuruyla TL olur; kuru yoksa kg fiyatına düşer, o da yoksa bilinmiyor', () => {
    assert.deepEqual(gecerliBirimFiyat({ birimMaliyet: '2.0000', paraBirimi: 'EUR' }, KUR, '100'), { tryBirimFiyati: '101', kaynak: 'finans' });
    assert.deepEqual(gecerliBirimFiyat({ birimMaliyet: '2.0000', paraBirimi: 'USD' }, KUR, '100'), { tryBirimFiyati: '100', kaynak: 'satin-alma' });
    assert.deepEqual(gecerliBirimFiyat({ birimMaliyet: '2.0000', paraBirimi: 'USD' }, KUR, null), { tryBirimFiyati: null, kaynak: null });
  });
  test('4897: son alış üçüncü basamaktır, günüyle döner; Finans (sıfır dahil) ve kg fiyatı öne geçer; TL karşılığı yoksa bilinmez', () => {
    const alis = { tryBirimFiyat: '40', gun: '2026-10-05' };
    const son = { tryBirimFiyati: '40', kaynak: 'son-alis', alisGunu: '2026-10-05' };
    assert.deepEqual(gecerliBirimFiyat(undefined, KUR, null, alis), son);
    assert.deepEqual(gecerliBirimFiyat({ birimMaliyet: '2.0000', paraBirimi: 'USD' }, KUR, null, alis), son);
    assert.deepEqual(gecerliBirimFiyat(undefined, KUR, '45', alis), { tryBirimFiyati: '45', kaynak: 'satin-alma' });
    assert.deepEqual(gecerliBirimFiyat({ birimMaliyet: '0.0000', paraBirimi: 'TRY' }, KUR, null, alis), { tryBirimFiyati: '0.0000', kaynak: 'finans' });
    assert.deepEqual(gecerliBirimFiyat(undefined, KUR, null, { ...alis, tryBirimFiyat: null }), { tryBirimFiyati: null, kaynak: null });
  });
});
