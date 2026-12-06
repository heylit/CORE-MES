import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ciSiraAdimlari } from './ci-sira.ts';

const bul = (desen: string): string[] => (desen.startsWith('sunucu/moduller/stok/') ? ['sunucu/moduller/stok/a.test.ts', 'sunucu/moduller/stok/b.test.ts', 'sunucu/moduller/stok/c.test.ts'] : []);

test('ciSiraAdimlari (4237): değişen modülün iki tarafı karışık sırayla; stylelint ve komşu girmez; aynı tohum aynı sıra', () => {
  const dosyalar = ['sunucu/moduller/stok/kurallar.ts', 'istemci/src/moduller/stok/Stok.tsx', 'istemci/src/moduller/stok/stok.css'];
  const adimlar = ciSiraAdimlari(dosyalar, () => true, 7, bul);
  assert.deepEqual(adimlar.map((a) => a.ad), ['test:modul stok (sunucu) · rastgele sıra (tohum 7)', 'test:modul stok (istemci) · rastgele sıra (tohum 7)']);
  const [sunucu, istemci] = adimlar;
  assert.equal(sunucu?.cagrilar.length, 3, 'Node testi dosya başına bir çağrı');
  assert.deepEqual([...(sunucu?.cagrilar.map((c) => c.at(-1)) ?? [])].sort(), ['sunucu/moduller/stok/a.test.ts', 'sunucu/moduller/stok/b.test.ts', 'sunucu/moduller/stok/c.test.ts']);
  assert.ok(istemci?.cagrilar[0]?.includes('--sequence.shuffle'));
  assert.ok(istemci?.cagrilar[0]?.includes('--sequence.seed=7'));
  assert.deepEqual(ciSiraAdimlari(dosyalar, () => true, 7, bul), adimlar, 'tohum aynıysa sıra aynı');
  assert.ok(!adimlar.some((a) => a.ad.includes('komşu') || a.ad.includes('stylelint')));
});

test('ciSiraAdimlari: modül ve test dışı değişiklikte adım yok', () => {
  assert.deepEqual(ciSiraAdimlari(['belgeler/a.md', 'istemci/src/ortak/x.css'], () => true, 1, bul), []);
});
