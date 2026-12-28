import assert from 'node:assert/strict';
import { test } from 'node:test';
import { geriCevirmeKaliteleri } from './kurallar.ts';

test('1214 geri çevirme kalitesi: en yeni ileri çevirmeden, önceden geri çevrilen düşülerek; kayıt yetmezse varsayılan', () => {
  const ileri = [{ miktar: 3000n, kaynakKalite: 'serbest' as const }, { miktar: 2000n, kaynakKalite: 'karar_bekliyor' as const }];
  assert.deepEqual(geriCevirmeKaliteleri(ileri, 0n, 4000n, 'red'), [{ kalite: 'serbest', miktar: 3000n }, { kalite: 'karar_bekliyor', miktar: 1000n }]);
  assert.deepEqual(geriCevirmeKaliteleri(ileri, 3000n, 2000n, 'red'), [{ kalite: 'karar_bekliyor', miktar: 2000n }], 'en yeni 3 önce geri çevrilmiş');
  assert.deepEqual(geriCevirmeKaliteleri(ileri, 4000n, 3000n, 'red'), [{ kalite: 'karar_bekliyor', miktar: 1000n }, { kalite: 'red', miktar: 2000n }]);
  assert.deepEqual(geriCevirmeKaliteleri([], 0n, 1000n, 'serbest'), [{ kalite: 'serbest', miktar: 1000n }]);
});
