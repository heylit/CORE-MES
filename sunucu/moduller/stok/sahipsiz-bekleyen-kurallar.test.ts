import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { KararNeti, KararTasimasi } from './kurallar.ts';
import type { KararYeri } from './red-paylari-kurallar.ts';
import { sahipsizBekleyen } from './sahipsiz-bekleyen-kurallar.ts';

// 5405: kararı verilen iş 1, başka iş 9; lot 7. Göz 5 işin ürettiği yer, 6 başka göz, 8 karantina.
const satir = (konumId: number, bekleyen: number, g: Partial<KararYeri> = {}): KararYeri => ({ konumId, partiId: 7, partiEmriId: null, miktar: String(bekleyen), serbest: String(bekleyen), bekleyen: BigInt(bekleyen) * 1000n, ...g });
const net = (konumId: number, uretimEmriId: number, adet: number, yerinde = true): KararNeti => ({ konumId, partiId: 7, uretimEmriId, net: String(adet), yurutulen: '0', yolda: '0', yerinde });
const tasima = (konumId: number, hedefKonumId: number): KararTasimasi => ({ konumId, partiId: 7, hedefKonumId, hedefPartiId: 7, uretimEmriId: null });
const bul = (satirlar: KararYeri[], netler: KararNeti[], istenen: number, tasimalar: KararTasimasi[] = []): number[][] =>
  sahipsizBekleyen({ satirlar, netler, tasimalar }, { is: 1, karantina: new Set([8]), istenen: BigInt(istenen) * 1000n }).map((a) => [a.konumId, Number(a.alinan) / 1000]);

describe('5405 işin payında bulunamayan bekleyenin sahipsizden alınanı', () => {
  test('işlerin payı düşülür, istenenden çoğu alınmaz; payı eksi olan iş başkasınınkini büyütmez', () => {
    assert.deepEqual(bul([satir(5, 10)], [net(5, 1, 1), net(5, 9, 4)], 3), [[5, 3]]);
    assert.deepEqual(bul([satir(5, 10)], [net(5, 1, 1), net(5, 9, 7)], 3), [[5, 2]]);
    assert.deepEqual(bul([satir(5, 5)], [net(5, 1, 1), net(5, 9, 4)], 3), []);
    assert.deepEqual(bul([satir(5, 5)], [net(5, 1, -6), net(5, 9, 4)], 3), [[5, 1]]);
  });
  test('karantinadaki ve işin üretmediği satırdaki parça alınmaz', () => {
    assert.deepEqual(bul([satir(8, 4), satir(5, 2)], [net(8, 1, 0), net(5, 1, 0)], 5), [[5, 2]]);
    assert.deepEqual(bul([satir(6, 4)], [net(5, 1, 0), net(6, 9, 0)], 3), []);
    assert.deepEqual(bul([satir(6, 4)], [net(6, 1, 0, false)], 3), []);
  });
  test('yoldaki teslime ayrılan ve uygunsuzluktaki kadarı alınmaz', () => {
    assert.deepEqual(bul([satir(5, 6, { serbest: '2' })], [net(5, 1, 0)], 5), [[5, 2]]);
    assert.deepEqual(bul([satir(5, 6, { bekleyen: 1000n })], [net(5, 1, 0)], 5), [[5, 1]]);
  });
  test('başka işin adsız taşınıp bu satıra gelmiş kadarı bırakılır; ara gözden geçmişse de. Gelmeyen eksik düşülmez', () => {
    const satirlar = [satir(5, 5), satir(6, 0)], netler = [net(5, 1, 0), net(6, 9, 3)];
    assert.deepEqual(bul(satirlar, netler, 5, [tasima(6, 5)]), [[5, 2]]);
    assert.deepEqual(bul(satirlar, netler, 5, [tasima(6, 4), tasima(4, 5)]), [[5, 2]]);
    assert.deepEqual(bul(satirlar, netler, 5), [[5, 5]]);
  });
});
