import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { LotPayi } from './red-paylari-kurallar.ts';
import { type CekilmisPay, duranHurda, geriVerilecekPaylar, oteKaydinSaydigi, tutulanSatirlar } from './tutulan-red-kurallar.ts';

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
  const cekilmis = (sahip: string, miktar: number, uretimEmriId: number | null = null, yer = YER): CekilmisPay => ({ sahip, uretimEmriId, miktar: BigInt(miktar), ...yer });
  test('ret kalkınca dönen pay: uygunsuzluk ve iş başına çekilenden önce dönen düşülür; duran yetmezse son paydan başlanır', () => {
    const al = (...a: Parameters<typeof geriVerilecekPaylar>) => geriVerilecekPaylar(...a).map((p) => [p.sahip, p.uretimEmriId, Number(p.miktar)]);
    assert.deepEqual(al([cekilmis('a', 3), cekilmis('a', 2), cekilmis('b', 4, 7)], [cekilmis('a', 1)], YER, 99n), [['b', 7, 4], ['a', null, 4]]);
    assert.deepEqual(al([cekilmis('a', 3), cekilmis('b', 4)], [], YER, 5n), [['b', null, 4], ['a', null, 1]]);
    assert.deepEqual(al([cekilmis('a', 3)], [cekilmis('a', 3)], YER, 5n), []);
    assert.deepEqual(al([cekilmis('a', 3, null, { partiId: 2, statuId: 10 })], [], YER, 5n), []);
  });
  test('5565: "Hurda" kaydının saydığı, öteki uygunsuzluktan çekilenden çok tutulmaz; aynı parçayı sayan iki kayıttan büyüğü geçer', () => {
    const say = (sahip: string | null, hareketId: number, miktar: number) => ({ ...x(hareketId, miktar), sahip });
    const al = (...a: Parameters<typeof oteKaydinSaydigi>) => oteKaydinSaydigi(...a).map((p) => [p.hareketId, Number(p.miktar)]);
    assert.deepEqual(al([say('a', 5, 8)], [cekilmis('a', 6)], [], []), [[5, 6]]);
    assert.deepEqual(al([say('a', 5, 3), say('a', 7, 4)], [cekilmis('a', 6)], [cekilmis('a', 1)], []), [[7, 4]]);
    assert.deepEqual(al([say('a', 5, 3), say('b', 6, 2)], [cekilmis('a', 6), cekilmis('b', 6)], [], []), [[5, 3], [6, 2]]);
    assert.deepEqual(al([say('a', 5, 5)], [cekilmis('a', 6)], [], [cekilmis('a', 2)]), [[5, 3]], 'kapanışta tutulup duran, sayılandandır');
    assert.deepEqual(al([say('a', 5, 3)], [cekilmis('a', 6)], [], [cekilmis('a', 3), cekilmis('b', 9)]), []);
    assert.deepEqual(al([say(null, 5, 3), say('b', 6, 2)], [cekilmis('a', 6)], [], []), [], 'lot reddiyle sayılan ayrı okunur; çekilmemiş kayıttan tutulmaz');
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
    assert.deepEqual(al([kirmizi(false, '3')], [pay(5000, 8)], [7], []), [], 'net dursa da başka işin yazılı payı alınmaz');
    assert.deepEqual(al([kirmizi(true, '0')], [pay(4000, null, { partiId: 2, statuId: 10 })], [7], []), []);
  });
});
