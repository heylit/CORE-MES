import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { LotPayi } from './red-paylari-kurallar.ts';
import { duranHurda, tutulanSatirlar } from './tutulan-red-kurallar.ts';

const YER = { partiId: 1, statuId: 10 };
const x = (hareketId: number, miktar: number, yer: { partiId: number; statuId: number | null } = YER) => ({ hareketId, miktar: BigInt(miktar), ...yer });
describe('5383, 5565: uygunsuzluğun tuttuğu parçanın reddi (saf)', () => {
  test('hurdaya ayrılan, kırmızı satırdan sonra çıkanla azalır; önceki çıkış ve başka yerin çıkışı saymaz', () => {
    assert.equal(duranHurda([], [], YER), 0n);
    assert.equal(duranHurda([x(5, 3)], [], YER), 3n);
    assert.equal(duranHurda([x(5, 3)], [x(7, 2)], YER), 1n);
    assert.equal(duranHurda([x(5, 3)], [x(4, 2), x(5, 2)], YER), 3n);
    assert.equal(duranHurda([x(5, 3)], [x(7, 3, { partiId: 2, statuId: 10 }), x(7, 3, { partiId: 1, statuId: null })], YER), 3n);
    assert.equal(duranHurda([x(5, 3), x(9, 4)], [x(7, 8)], YER), 4n, 'fazla çıkış sonraki ayırmayı yemez');
    assert.equal(duranHurda([x(9, 4), x(5, 3)], [x(10, 1)], YER), 6n, 'sıra hareketten');
  });
  const pay = (miktar: number, uretimEmriId: number | null, yer = YER): LotPayi =>
    ({ tur: 'uygunsuzluk', sahip: 'k', onceki: 'serbest', neden: null, konumId: 5, miktar: BigInt(miktar), uretimEmriId, ...yer });
  const kirmizi = (emrinLotu: boolean, net: string) => ({ malzemeId: 3, emrinLotu, net, ...YER });
  const al = (...a: Parameters<typeof tutulanSatirlar>): [string, number | null][] => tutulanSatirlar(...a).map((s) => [s.miktar, s.pay.uretimEmriId]);
  test('emrin kendi lotunda payın hepsi, ortak lotta emrin serbest neti kadarı; emri yazılı pay o emrindir ve önce alınır', () => {
    assert.deepEqual(al([kirmizi(true, '0')], [pay(4000, null), pay(2000, 7)], [7], []), [['2', 7], ['4', null]]);
    assert.deepEqual(al([kirmizi(false, '3')], [pay(9000, null)], [7], []), [['3', null]]);
    assert.deepEqual(al([kirmizi(false, '3')], [pay(9000, null)], [7], [{ malzemeId: 3, miktar: '2', ...YER }]), [['1', null]], 'hâlâ serbest duran düşülür');
    assert.deepEqual(al([kirmizi(false, '0')], [pay(2000, 7), pay(5000, 8)], [7], []), [['2', 7]], 'başka işin payı alınmaz');
    assert.deepEqual(al([kirmizi(true, '0')], [pay(4000, null, { partiId: 2, statuId: 10 })], [7], []), []);
  });
});
