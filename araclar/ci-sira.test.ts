import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ciSiraAdimlari, parcaninAdimlari, parcaOku, SIRA_DOSYA_SINIRI, yalnizIstemciMi } from './ci-sira.ts';
import { ESLIK_TABLOSU } from './teslim-eslik.ts';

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

test('parcaninAdimlari: iki parçanın birleşimi bütün Node dosyalarıdır, hiçbiri iki kez koşmaz; vitest kendi bölmesini alır', () => {
  const dosyalar = ['sunucu/moduller/stok/kurallar.ts', 'istemci/src/moduller/plan/Plan.tsx', 'istemci/src/moduller/stok/Stok.tsx'];
  const tam = ciSiraAdimlari(dosyalar, () => true, 7, bul);
  const parcalar = ['1/2', '2/2'].map((p) => parcaninAdimlari(tam, parcaOku(p)).flatMap((a) => a.cagrilar));
  const node = (c: string[][]): string[] => c.filter((x) => x.includes('--test')).map((x) => x.at(-1) ?? '');
  assert.deepEqual(parcalar.map((c) => node(c).length), [2, 1]);
  assert.deepEqual(parcalar.flatMap(node).sort(), node(tam.flatMap((a) => a.cagrilar)).sort());
  const vitest = tam.flatMap((a) => a.cagrilar).filter((x) => !x.includes('--test'));
  assert.equal(vitest.length, 2);
  for (const [i, c] of parcalar.entries()) {
    assert.deepEqual(c.filter((x) => !x.includes('--test')), vitest.map((x) => [...x, `--shard=${String(i + 1)}/2`]));
  }
  assert.ok(vitest.every((x) => x.includes('--passWithNoTests')), 'tek test dosyalı modülün boş parçası düşmez');
});

test('parcaninAdimlari: Node dosyaları adımlar arasında sayılır, tek dosyalı adımlar aynı makinede toplanmaz', () => {
  const adimlar = ['a', 'b', 'c', 'd'].map((d) => ({ ad: d, cagrilar: [['node', '--test', d]] }));
  assert.deepEqual(['1/2', '2/2'].map((p) => parcaninAdimlari(adimlar, parcaOku(p)).map((a) => a.ad)), [['a · parça 1/2', 'c · parça 1/2'], ['b · parça 2/2', 'd · parça 2/2']]);
});

test('parcaninAdimlari (5243): boş parçayı geçiremeyen vitest çağrısı bölünmez, ilk parçada bir kez koşar; Node sayacı kaymaz', () => {
  const tek = ['vitest', 'run', 'a.test.ts'];
  const grup = ['vitest', 'run', '--passWithNoTests', 'src/moduller/stok/'];
  const adimlar = [{ ad: 'n1', cagrilar: [['node', '--test', 'x']] }, { ad: 'tek', cagrilar: [tek] }, { ad: 'grup', cagrilar: [grup] }, { ad: 'n2', cagrilar: [['node', '--test', 'y']] }];
  const [ilk, ikinci] = ['1/2', '2/2'].map((p) => parcaninAdimlari(adimlar, parcaOku(p)));
  assert.deepEqual(ilk?.map((a) => a.cagrilar), [[['node', '--test', 'x']], [tek], [[...grup, '--shard=1/2']]]);
  assert.deepEqual(ikinci?.map((a) => a.cagrilar), [[[...grup, '--shard=2/2']], [['node', '--test', 'y']]]);
});

test('parcaninAdimlari (5243): eşlik tablosundaki her vitest satırı iki parçanın yalnız birinde, bölünmeden koşar', () => {
  const vitest = ESLIK_TABLOSU.filter((e) => e.argv.includes('vitest'));
  assert.ok(vitest.length > 0);
  for (const e of vitest) {
    const tam = ciSiraAdimlari([e.ornek.yol], () => true, 7, () => []);
    const cagrilar = ['1/2', '2/2'].map((p) => parcaninAdimlari(tam, parcaOku(p)).flatMap((a) => a.cagrilar).filter((c) => c.includes(e.argv.at(-1) ?? '')));
    assert.deepEqual(cagrilar.map((c) => c.length), [1, 0], e.hedef);
    assert.ok(!cagrilar.flat(2).some((x) => x.startsWith('--shard')), e.hedef);
  }
});

test('parcaOku: bölmesiz çağrı bütün adımları koşar; bozuk parça hata verir', () => {
  const tam = ciSiraAdimlari(['sunucu/moduller/stok/kurallar.ts'], () => true, 7, bul);
  assert.equal(parcaOku(undefined), null);
  assert.deepEqual(parcaninAdimlari(tam, null), tam);
  assert.deepEqual(parcaOku('2/2'), { sira: 2, toplam: 2 });
  for (const d of ['0/2', '3/2', 'istemci', '1', '']) assert.throws(() => parcaOku(d), /Bilinmeyen parça/, d);
});
