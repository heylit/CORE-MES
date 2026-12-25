import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ciSiraAdimlari, SIRA_DOSYA_SINIRI, SIRA_TARAFLARI, tarafinAdimlari, tarafOku, yalnizIstemciMi } from './ci-sira.ts';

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

test('ciSiraAdimlari (4243-4): yalnız istemci değişince sunucu testi yok; Node dosyası sınırı tohumun sırasından', () => {
  const istemci = ['istemci/src/moduller/stok/Stok.tsx', 'ekran-testleri/stok.spec.ts'];
  assert.equal(yalnizIstemciMi(istemci), true);
  assert.equal(yalnizIstemciMi([...istemci, 'sunucu/moduller/stok/kurallar.ts']), false);
  assert.equal(yalnizIstemciMi([]), false);
  assert.deepEqual(ciSiraAdimlari(istemci, () => true, 7, bul).map((a) => a.ad), ['test:modul stok (istemci) · rastgele sıra (tohum 7)']);
  const tam = ciSiraAdimlari(['sunucu/moduller/stok/kurallar.ts'], () => true, 7, bul);
  const kesik = ciSiraAdimlari(['sunucu/moduller/stok/kurallar.ts'], () => true, 7, bul, 2);
  assert.equal(kesik[0]?.cagrilar.length, 2);
  assert.deepEqual(kesik[0]?.cagrilar, tam[0]?.cagrilar.slice(0, 2), 'sınır karışık sıranın başını alır');
  assert.match(kesik[0]?.ad ?? '', /3 dosyadan 2$/);
  assert.equal(ciSiraAdimlari(['sunucu/moduller/stok/kurallar.ts'], () => true, 7, bul, 0).length, 1, 'istemci adımı sınırdan etkilenmez');
});

test('ciSiraAdimlari (4339): koşu başına en çok 40 Node dosyası', () => {
  assert.equal(SIRA_DOSYA_SINIRI, 40);
  const cok = Array.from({ length: 100 }, (_, i) => `sunucu/moduller/stok/t${String(i).padStart(3, '0')}.test.ts`);
  const adimlar = ciSiraAdimlari(['sunucu/moduller/stok/kurallar.ts'], () => true, 7, (d) => (d.startsWith('sunucu/moduller/stok/') ? cok : []));
  assert.equal(adimlar[0]?.cagrilar.length, 40);
  assert.match(adimlar[0]?.ad ?? '', /100 dosyadan 40$/);
});

test('tarafinAdimlari: iki tarafın birleşimi bütün adımlardır, hiçbiri iki kez koşmaz; bilinmeyen taraf hata verir', () => {
  const dosyalar = ['sunucu/moduller/stok/kurallar.ts', 'istemci/src/moduller/plan/Plan.tsx', 'istemci/src/moduller/stok/Stok.tsx'];
  const tam = ciSiraAdimlari(dosyalar, () => true, 7, bul);
  const [sunucu = [], istemci = []] = SIRA_TARAFLARI.map((t) => tarafinAdimlari(tam, t).map((a) => a.ad));
  assert.ok(sunucu.length > 0 && sunucu.every((a) => a.includes('(sunucu)')), sunucu.join());
  assert.ok(istemci.length > 1 && istemci.every((a) => a.includes('(istemci)')), istemci.join());
  assert.deepEqual([...sunucu, ...istemci].sort(), tam.map((a) => a.ad).sort());
  assert.deepEqual(tarafinAdimlari(tam, null), tam);
  assert.equal(tarafOku(undefined), null);
  assert.equal(tarafOku('istemci'), 'istemci');
  assert.throws(() => tarafOku('ikisi'), /Bilinmeyen taraf/);
});
