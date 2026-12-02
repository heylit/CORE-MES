import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mesaiDisiSatirlari, muafRolIdleri } from './kurallar.ts';

test('mesai dışı girişler kişi başına tek satırda sayılır; kaydet ve engelle karışırsa engelle', () => {
  assert.deepEqual(mesaiDisiSatirlari([
    { kip: 'kaydet', kisiId: 7 }, { kip: 'engelle', kisiId: 7 }, { kip: 'kaydet', kisiId: 7 }, { kip: 'kaydet', kisiId: 9 },
  ]), [{ kisiId: 7, kip: 'engelle', sayi: 3 }, { kisiId: 9, kip: 'kaydet', sayi: 1 }]);
  assert.deepEqual(mesaiDisiSatirlari([]), []);
});

test('muaf rol kodları rol kimliklerine çevrilir; bilinmeyen kod yok sayılır', () => {
  const roller = [{ id: 1, kod: 'yonetici' }, { id: 4, kod: 'mudur' }, { id: 6, kod: 'operator' }];
  assert.deepEqual(muafRolIdleri(['mudur', 'orn-yok'], roller), [4]);
  assert.deepEqual(muafRolIdleri([], roller), []);
});
