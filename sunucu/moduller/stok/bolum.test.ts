import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bolumunTesti } from './bolum-ortak.test.ts';

test('bölümler bütün denemeleri birer kez koşar', () => {
  const adlar = ['a', 'b', 'c', 'd', 'e'], kosan: string[][] = [];
  for (const bolum of [0, 1, 2]) {
    const l: string[] = [];
    const dene = bolumunTesti(bolum, 3, (ad) => { l.push(ad); });
    for (const ad of adlar) dene(ad, () => undefined);
    kosan.push(l);
  }
  assert.deepEqual(kosan, [['a', 'd'], ['b', 'e'], ['c']]);
});
