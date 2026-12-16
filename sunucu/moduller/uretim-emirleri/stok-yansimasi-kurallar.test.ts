import assert from 'node:assert/strict';
import { test } from 'node:test';
import { stokSiniriUyarisi, stokYansimasi } from './kurallar.ts';

// 4514 b: durum tabanlı stok yansıması (KURGU "Bütün yollar" tablosu). girmis: önceki yansıyan, sonuç: yeni yansıyan ve stoğa fark.
const y = (sinirla: boolean, sayilan: number, girmis: number, giren: number | null, hurda = 0) => stokYansimasi({ sinirla, sayilan, girmis, giren, hurda });

test('Uyarır: yansıyan sayılanı izler (bugünkü davranış), azalış da düşer', () => {
  assert.deepEqual(y(false, 18, 0, 13), { girmis: 18, fark: 18 });
  assert.deepEqual(y(false, 16, 18, 13), { girmis: 16, fark: -2 });
  assert.deepEqual(y(false, 18, 13, 13), { girmis: 18, fark: 5 }, 'Sınırlar\'dan dönüşte kalan girer');
});

test('Sınırlar: giren kadar; giren artınca kalan girer; öncülsüz adımda sınır yok', () => {
  assert.deepEqual(y(true, 18, 0, 13), { girmis: 13, fark: 13 });
  assert.deepEqual(y(true, 3, 0, 0), { girmis: 0, fark: 0 });
  assert.deepEqual(y(true, 18, 13, 18), { girmis: 18, fark: 5 });
  assert.deepEqual(y(true, 18, 0, null), { girmis: 18, fark: 18 });
});

test('Sınırlar: azalış yalnız sayılan yansıyanın altına inince düşer; giren azalınca düşmez (R2)', () => {
  assert.deepEqual(y(true, 16, 13, 13), { girmis: 13, fark: 0 });
  assert.deepEqual(y(true, 13, 13, 13), { girmis: 13, fark: 0 });
  assert.deepEqual(y(true, 12, 13, 13), { girmis: 12, fark: -1 });
  assert.deepEqual(y(true, 18, 13, 10), { girmis: 13, fark: 0 });
  assert.deepEqual(y(true, 17, 18, 13), { girmis: 17, fark: -1 }, 'Uyarır\'dan Sınırlar\'a dönüşte girmiş düşmez, yalnız sayımla');
});

test('Sınırlar: hurda girenden önce düşer; hurda sonradan gelirse yansıyan düşmez', () => {
  assert.deepEqual(y(true, 13, 0, 13, 2), { girmis: 11, fark: 11 });
  assert.deepEqual(y(true, 13, 13, 13, 2), { girmis: 13, fark: 0 });
  assert.deepEqual(y(true, 5, 0, 3, 9), { girmis: 0, fark: 0 });
});

test('uyarı yalnız stoğa girmeyen fark varsa', () => {
  assert.equal(stokSiniriUyarisi(13, 13, 20), null);
  assert.equal(stokSiniriUyarisi(18, 13, 20), 'OP 20: 5 adet stoğa girmedi (adıma gelenden fazla). Önceki adımın sayımı düzeltilince girer.');
});
