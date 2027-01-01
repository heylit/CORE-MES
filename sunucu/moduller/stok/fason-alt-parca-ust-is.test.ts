// 5839: fason dönüşünün kararı, parçayı karar beklerken saymış üst işin ürününe geçer. Yazım fason-alt-parca-ortak'tadır; s: üst işin iki
// operasyonu da sayar. Ürün: serbest/şartlı/bekler/red. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { fasonAltParcaOrtami } from './fason-alt-parca-ortak.test.ts';

const DIZILER: readonly (readonly [string, string])[] = [
  ['g10 d10 s10', '0/0/10/0'],
  ['g10 d10 s10 k0,0,10', '0/0/0/10'], ['g10 d10 s10 k10,0,0', '10/0/0/0'], ['g10 d10 s10 k6,0,4', '6/0/0/4'],
  ['g10 d10 s10 k0,10,0', '0/10/0/0'], ['g10 d10 s10 k3,3,4', '3/3/0/4'],
  ['g10 d10 s10 k5,0,0', '5/0/5/0'], ['g10 d10 s10 k5,0,0 k0,0,5', '5/0/0/5'],
  ['g10 d10 s4 k0,0,10', '0/0/0/4'], ['g10 d10 s4 k0,0,10 s6', '0/0/0/10'],
  ['g10 d10 k0,0,10 s10', '0/0/0/10'], ['g10 d10 k10,0,0 s10', '10/0/0/0'],
  ['g10 d10 u10?10 u20+10 k10,0,0', '0/0/10/0'], ['g10 d10 u10?10 u20+10 k10,0,0 Uonay', '10/0/0/0'], ['g10 d10 u10?10 u20+10 k0,0,10', '0/0/0/10'],
  ['g10 d6 s6 k0,0,6 d4 s4 k4,0,0', '4/0/0/6'],
  // Şartlı kabul iki karara bölünür: sayılırken şartlı girmiş parça, sonradan şartlı olanın yerine geçmez.
  ['g10 d10 k0,5,0 s10 k0,5,0', '0/10/0/0'], ['g10 d10 k0,3,0 s10 k4,3,0', '4/6/0/0'], ['g10 d10 k2,2,2 s10 k2,1,1', '4/3/0/3'], ['g10 d10 k0,5,0 u10+10 k0,5,0 u20+10', '0/10/0/0'],
];
describe('fason alt parçanın kararı üst işin ürününe', { timeout: 280_000 }, () => {
  const t = fasonAltParcaOrtami('fason_alt_ust');
  for (const lotlu of [true, false]) for (const [dizi, beklenen] of DIZILER) test(`${dizi}, lot akışı ${lotlu ? 'açık' : 'kapalı'}`, async () => {
    const c = await t.kur(lotlu), son = await t.kos(c, dizi);
    await t.sonuc(c, beklenen);
    assert.equal(son?.uyari, undefined);
  });
});
