import assert from 'node:assert/strict';
import { test } from 'node:test';
import { raciUyumsuzluklari } from './kurallar.ts';

// 4100 a: matris sistem yetkileriyle karşılaştırılır, hiçbir şeyi engellemez. R ya da A verilen rolde faaliyete bağlı işlemlerden
// en az biri olmalı (yoksa yetkisiz); işlemi olan rolün harfi yoksa harfsiz. C ve I iş yapmaz, yetki aranmaz.
const roller = [1, 2, 3, 4];
const yetki = new Map([[1, new Set(['satin-alma.onayla'])], [2, new Set(['satin-alma.oku'])], [3, new Set(['finans.onay'])]]);
const faaliyet = { id: 10, aktif: true, islemler: ['satin-alma.onayla', 'finans.onay'] };

test('R/A verilip yetkisi olmayan rol yetkisiz, yetkisi olup harfi olmayan rol harfsiz; C/I yetki aramaz', () => {
  const sonuc = raciUyumsuzluklari([faaliyet], roller, yetki, [
    { faaliyetId: 10, rolId: 1, harf: 'A' },
    { faaliyetId: 10, rolId: 2, harf: 'R' },
    { faaliyetId: 10, rolId: 4, harf: 'C' },
  ]);
  assert.deepEqual(sonuc, [{ faaliyetId: 10, rolId: 2, tur: 'yetkisiz' }, { faaliyetId: 10, rolId: 3, tur: 'harfsiz' }]);
});

test('bağlı işlemlerden biri yeter; A da R gibi denetlenir', () => {
  const sonuc = raciUyumsuzluklari([faaliyet], [3, 2], yetki, [{ faaliyetId: 10, rolId: 3, harf: 'R' }, { faaliyetId: 10, rolId: 2, harf: 'A' }]);
  assert.deepEqual(sonuc, [{ faaliyetId: 10, rolId: 2, tur: 'yetkisiz' }]);
});

test('işlem bağı olmayan ya da pasif faaliyet karşılaştırılmaz; kapsamda boşaltılmış hücre harfsiz sayılır', () => {
  const hucre = [{ faaliyetId: 10, rolId: 2, harf: 'R' as const }];
  assert.deepEqual(raciUyumsuzluklari([{ ...faaliyet, islemler: [] }], roller, yetki, hucre), []);
  assert.deepEqual(raciUyumsuzluklari([{ ...faaliyet, aktif: false }], roller, yetki, hucre), []);
  assert.deepEqual(raciUyumsuzluklari([faaliyet], [1], yetki, [{ faaliyetId: 10, rolId: 1, harf: null }]), [{ faaliyetId: 10, rolId: 1, tur: 'harfsiz' }]);
});
