import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { AileAdimi, AileHatalisi } from '../uretim-emirleri/disari.ts';
import { adimAsillari, adimToplamlari, aileFarklari, hesapEngeli, type GerekenHareket } from './gece-karsilastirma-kurallar.ts';

// 5202. Kimlikler ve miktarlar uydurmadır; miktar binde tam sayıdır.
const adim = (id: number, emirId: number, opNo: number, ek: Partial<AileAdimi> = {}): AileAdimi => ({
  id, emirId, opNo, sira: opNo / 10, tur: 'rota', kontrolDisi: false, altParca: false, sinirli: false, saglam: 0, hurda: 0, sayimlar: 0, onculler: null, ...ek,
});
const hatali = (isEmriId: number, kaliteId: number, ek: Partial<AileHatalisi> = {}): AileHatalisi => ({ isEmriId, kaliteId, reworkId: null, tekrarId: null, karar: null, ...ek });
const gereken = (malzemeId: number, statuId: number | null, net: bigint, ek: Partial<GerekenHareket> = {}): GerekenHareket => ({ malzemeId, statuId, net, birim: 5000n, kesirli: false, ...ek });
const yazilan = (malzemeId: number, statuId: number | null, net: bigint, elle = 0n) => ({ malzemeId, statuId, net, elle });

describe('adımın aslı (ham kayıttan)', () => {
  const emirler = [{ id: 1, ustId: null, bolunmeSira: null }, { id: 2, ustId: 1, bolunmeSira: 1.2 }];
  test('kalite ve rework adımının sağlamı sayılmaz, tekrar ve kabul hatalı adımındır', () => {
    const adimlar = [adim(11, 1, 10), adim(12, 1, 20), adim(13, 1, 21, { tur: 'ek' }), adim(14, 1, 22, { tur: 'rework' }), adim(15, 1, 23, { tur: 'rework' })];
    const y = (karar: string | null) => adimAsillari({ emirler, adimlar, hatalilar: [hatali(12, 13, { reworkId: 14, tekrarId: 15, karar })] });
    assert.deepEqual([13, 14, 15].map((id) => y('rework').get(id)), [{ opNo: 20, sayilan: false }, { opNo: 20, sayilan: false }, { opNo: 20, sayilan: true }]);
    assert.deepEqual(y('kabul').get(13), { opNo: 20, sayilan: true });
    assert.deepEqual(y('hurda').get(13), { opNo: 20, sayilan: false });
  });
  test('tekrarın tekrarı en baştaki adımdır; reworkün tekrarı sayılmaz', () => {
    const adimlar = [adim(11, 1, 10), adim(13, 1, 11, { tur: 'ek' }), adim(14, 1, 12, { tur: 'rework' }), adim(15, 1, 13, { tur: 'rework' }), adim(16, 1, 14, { tur: 'ek' }), adim(17, 1, 15, { tur: 'rework' }), adim(18, 1, 16, { tur: 'rework' })];
    const ilk = hatali(11, 13, { reworkId: 14, tekrarId: 15, karar: 'rework' });
    assert.deepEqual(adimAsillari({ emirler, adimlar, hatalilar: [ilk, hatali(15, 16, { reworkId: 17, tekrarId: 18, karar: 'rework' })] }).get(18), { opNo: 10, sayilan: true });
    assert.deepEqual(adimAsillari({ emirler, adimlar, hatalilar: [ilk, hatali(14, 16, { reworkId: 17, tekrarId: 18, karar: 'rework' })] }).get(18), { opNo: 10, sayilan: false });
  });
  test('partinin kopya adımının kaydı üst emirdedir', () => {
    const adimlar = [adim(11, 1, 10), adim(13, 1, 11, { tur: 'ek' }), adim(14, 1, 12, { tur: 'rework' }), adim(15, 1, 13, { tur: 'rework' }), adim(21, 2, 12, { tur: 'rework' }), adim(22, 2, 13, { tur: 'rework' })];
    const y = adimAsillari({ emirler, adimlar, hatalilar: [hatali(11, 13, { reworkId: 14, tekrarId: 15, karar: 'rework' })] });
    assert.deepEqual([y.get(21), y.get(22)], [{ opNo: 10, sayilan: false }, { opNo: 10, sayilan: true }]);
  });
  test('partiye elle eklenen adım, numarası üstün hatalı adımıyla aynı olsa da onun kopyası değildir', () => {
    const h = [hatali(11, 13, { reworkId: 14, tekrarId: 15, karar: 'rework' })], ust = (ilk: number) => [adim(11, 1, 10), adim(ilk, 1, 11, { tur: 'ek' }), adim(ilk + 1, 1, 12, { tur: 'rework' }), adim(ilk + 2, 1, 13, { tur: 'rework' })];
    const sonra = [...ust(23), adim(21, 2, 20), adim(22, 2, 13, { tur: 'rework' })];
    assert.deepEqual(adimAsillari({ emirler, adimlar: sonra, hatalilar: [hatali(11, 23, { reworkId: 24, tekrarId: 25, karar: 'rework' })] }).get(22), { opNo: 13, sayilan: true }, 'üstteki adım parti açıldıktan sonra eklendi');
    const once = [...ust(13), adim(21, 2, 20), adim(22, 2, 13, { tur: 'rework' })];
    assert.deepEqual(adimAsillari({ emirler: [emirler[0]!, { ...emirler[1]!, bolunmeSira: 2 }], adimlar: once, hatalilar: h }).get(22), { opNo: 13, sayilan: true }, 'üstteki adım bölünen yerden önce');
    assert.deepEqual(adimAsillari({ emirler, adimlar: once, hatalilar: h }).get(22), { opNo: 10, sayilan: true });
  });
  test('hurda her adımda aslınındır, aslı bulunamayan sayım toplam vermez', () => {
    const adimlar = [adim(11, 1, 10, { saglam: 3 }), adim(13, 1, 11, { tur: 'ek', hurda: 2, saglam: 1 })];
    const h = [hatali(11, 13, { karar: 'hurda' })];
    assert.deepEqual(adimToplamlari(adimlar, adimAsillari({ emirler, adimlar, hatalilar: h })), new Map([[10, { saglam: 3000n, hurda: 2000n }]]));
    assert.equal(adimToplamlari(adimlar, new Map()), null);
  });
});

describe('hesap engeli', () => {
  const temel = {
    aciklamalar: ['Üretim sayımı'], malzemeler: new Set([1, 9]), yazilan: [{ malzemeId: 1, statuId: null, net: -5000n }],
    adimlar: [{ opNo: 10, onculler: [] }, { opNo: 20, onculler: [10] }], toplamlar: new Map([[10, { saglam: 1000n, hurda: 0n }]]),
  };
  test('tanınmayan hareket, atlanan adım ve rotada olmayan malzeme hesabı durdurur', () => {
    assert.equal(hesapEngeli(temel), null);
    assert.equal(hesapEngeli({ ...temel, aciklamalar: ['Üretim sayımı', 'Yeni bir yol'] }), 'taninmayan-hareket');
    assert.equal(hesapEngeli({ ...temel, toplamlar: new Map([[20, { saglam: 0n, hurda: 1000n }]]) }), 'atlanan-adim');
    assert.equal(hesapEngeli({ ...temel, yazilan: [{ malzemeId: 2, statuId: null, net: -1n }] }), 'malzeme-degisti');
    assert.equal(hesapEngeli({ ...temel, yazilan: [{ malzemeId: 2, statuId: null, net: 0n }] }), null);
  });
});

describe('aile farkları', () => {
  const g = [gereken(1, null, -20000n), gereken(1, 7, 5000n), gereken(9, null, 3000n, { birim: 1000n })];
  test('eşitse satır yok; eksik, fazla ve hiç yazılmamış hareket iki yönde de görünür', () => {
    assert.deepEqual(aileFarklari({ gereken: g, yazilan: [yazilan(1, null, -20000n), yazilan(1, 7, 5000n), yazilan(9, null, 3000n)], sayimlar: 4, kapali: false }), []);
    assert.deepEqual(aileFarklari({ gereken: g, yazilan: [yazilan(1, null, -25000n), yazilan(1, 7, 10000n), yazilan(1, 8, 1000n)], sayimlar: 4, kapali: false }), [
      { malzemeId: 1, statuId: null, gereken: -20000n, yazilan: -25000n, fark: -5000n },
      { malzemeId: 1, statuId: 7, gereken: 5000n, yazilan: 10000n, fark: 5000n },
      { malzemeId: 9, statuId: null, gereken: 3000n, yazilan: 0n, fark: -3000n },
      { malzemeId: 1, statuId: 8, gereken: 0n, yazilan: 1000n, fark: 1000n },
    ]);
  });
  test('yuvarlama payı sayım sayısıyla büyür, bir parçaya ulaşmaz', () => {
    const k = [gereken(1, null, -5000n, { birim: 1667n, kesirli: true })];
    const y = (net: bigint, sayimlar: number) => aileFarklari({ gereken: k, yazilan: [yazilan(1, null, net)], sayimlar, kapali: true }).length;
    assert.deepEqual([y(-5002n, 1), y(-5003n, 1), y(-5006n, 3), y(-5007n, 3)], [0, 1, 0, 1]);
    assert.deepEqual([y(-6666n, 100_000), y(-6667n, 100_000)], [0, 1]);
    assert.equal(aileFarklari({ gereken: [gereken(1, null, -5000n)], yazilan: [yazilan(1, null, -5001n)], sayimlar: 9, kapali: true }).length, 1, 'tam miktarda pay yok');
  });
  test('elle verilen açık işte aralıktır, biten işte hammaddeden tam düşer; ara hâl eksiye inmez', () => {
    const y = (ham: bigint, ara: bigint, kapali: boolean) => aileFarklari({ gereken: g.slice(0, 2), yazilan: [yazilan(1, null, ham, 10000n), yazilan(1, 7, ara)], sayimlar: 4, kapali }).map((f) => [f.statuId, f.fark]);
    assert.deepEqual(y(-10000n, 0n, true), []);
    assert.deepEqual(y(-20000n, 5000n, false), []);
    assert.deepEqual(y(-20000n, 5000n, true), [[null, -10000n]]);
    assert.deepEqual(y(-25000n, -5000n, false), [[null, -5000n], [7, -5000n]]);
    assert.deepEqual(y(-5000n, 10000n, false), [[null, 5000n], [7, 5000n]]);
  });
});
