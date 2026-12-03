import { describe, expect, test } from 'vitest';
import { degistir, gorunenler, gorunumBaslat, kipSec, yalnizBu } from './katmanlar.ts';

const K = [{ anahtar: 'balon' }, { anahtar: 'toplanti' }, { anahtar: 'ortu' }];

describe('katman görünümü (4184)', () => {
  test('açılışta tümü görünür; sonradan eklenen katman da tümde açılır', () => {
    const g = gorunumBaslat();
    expect(gorunenler(g, K)).toEqual(['balon', 'toplanti', 'ortu']);
    expect(gorunenler(g, [...K, { anahtar: 'yeni' }])).toContain('yeni');
  });
  test('yalnız kök kipinde hiçbir katman görünmez', () => {
    expect(gorunenler(kipSec(gorunumBaslat(), 'kok'), K)).toEqual([]);
  });
  test('tümdeyken bir katmanı kapatmak ötekileri açık bırakır', () => {
    const g = degistir(gorunumBaslat(), K, 'toplanti');
    expect(g.kip).toBe('secili');
    expect(gorunenler(g, K)).toEqual(['balon', 'ortu']);
    expect(gorunenler(degistir(g, K, 'toplanti'), K)).toEqual(['balon', 'toplanti', 'ortu']);
  });
  test('yalnız bu, tek katmanı açar; kökten seçtiklerime dönünce son seçim korunur', () => {
    const g = yalnizBu('ortu');
    expect(gorunenler(g, K)).toEqual(['ortu']);
    expect(gorunenler(kipSec(kipSec(g, 'kok'), 'secili'), K)).toEqual(['ortu']);
  });
  test('silinmiş katmanın anahtarı seçimde kalsa da görünmez', () => {
    expect(gorunenler({ kip: 'secili', secili: ['yok', 'balon'] }, K)).toEqual(['balon']);
  });
});
