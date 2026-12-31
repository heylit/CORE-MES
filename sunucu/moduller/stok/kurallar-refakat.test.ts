import assert from 'node:assert/strict';
import { test } from 'node:test';
import { geriCevirmeKaliteleri } from './kurallar.ts';

type Hal = 'serbest' | 'sartli' | 'karar_bekliyor';
const ileri = (kalite: Hal, adet: number) => ({ ileri: true, kalite, miktar: BigInt(adet) * 1000n }), geri = (kalite: Hal, adet: number) => ({ ...ileri(kalite, adet), ileri: false });
test('1214 geri çevirme kalitesi: en yeni ileri çevirmeden, önceden geri çevrilen düşülerek; kayıt yetmezse varsayılan', () => {
  const l = [ileri('karar_bekliyor', 2), ileri('serbest', 3)];
  assert.deepEqual(geriCevirmeKaliteleri(l, 4000n, 'red'), [{ kalite: 'serbest', miktar: 3000n }, { kalite: 'karar_bekliyor', miktar: 1000n }]);
  assert.deepEqual(geriCevirmeKaliteleri([...l, geri('serbest', 3)], 2000n, 'red'), [{ kalite: 'karar_bekliyor', miktar: 2000n }], 'en yeni 3 önce geri çevrilmiş');
  assert.deepEqual(geriCevirmeKaliteleri([...l, geri('serbest', 3), geri('karar_bekliyor', 1)], 3000n, 'red'), [{ kalite: 'karar_bekliyor', miktar: 1000n }, { kalite: 'red', miktar: 2000n }]);
  assert.deepEqual(geriCevirmeKaliteleri([], 1000n, 'serbest'), [{ kalite: 'serbest', miktar: 1000n }]);
});
test('5558 azaltılıp yeniden artırılan sayımda dönen, son sayılan parçadır; önceki dönüşler kendi kalitesinden düşer', () => {
  const l = [ileri('serbest', 6), ileri('sartli', 1), geri('sartli', 1), geri('serbest', 6), ileri('sartli', 1)];
  assert.deepEqual(geriCevirmeKaliteleri(l, 1000n, 'karar_bekliyor'), [{ kalite: 'sartli', miktar: 1000n }]);
  // Aradaki dönüş daha yeni çevrilen şartlıyı kapatmaz.
  assert.deepEqual(geriCevirmeKaliteleri([ileri('serbest', 2), ileri('sartli', 1), geri('serbest', 1)], 2000n, 'red'), [{ kalite: 'sartli', miktar: 1000n }, { kalite: 'serbest', miktar: 1000n }]);
  // Dönüş başka kaliteyle yazılmışsa en yeniyi kapatır.
  assert.deepEqual(geriCevirmeKaliteleri([ileri('serbest', 2), ileri('sartli', 1), geri('karar_bekliyor', 1)], 2000n, 'red'), [{ kalite: 'serbest', miktar: 2000n }]);
});
