import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { dosyaBulucu, karistir, karisikAdim, karisikKos, siraTohumlari } from './teslim-sira.ts';

test('karistir: aynı tohum aynı sırayı, başka tohum başka sırayı verir; öğe kaybolmaz', () => {
  const dizi = Array.from({ length: 12 }, (_, i) => i);
  assert.deepEqual(karistir(dizi, 7), karistir(dizi, 7));
  assert.notDeepEqual(karistir(dizi, 7), karistir(dizi, 8));
  assert.deepEqual([...karistir(dizi, 7)].sort((a, b) => a - b), dizi);
  assert.deepEqual(dizi, Array.from({ length: 12 }, (_, i) => i), 'girdi değişmez');
});

test('siraTohumlari: ortamdaki tohumlar okunur, yoksa iki tohum üretilir, bozuk değer reddedilir', () => {
  assert.deepEqual(siraTohumlari('5, 9'), [5, 9]);
  let n = 0;
  assert.deepEqual(siraTohumlari(undefined, () => (n += 1)), [1, 2]);
  assert.throws(() => siraTohumlari('a'), /tam sayı/);
});

test('karisikAdim: vitest karıştırma seçeneği alır; Node testi dosya başına bir çağrı, karışık sırayla; tip adımı karışmaz', () => {
  const vitest = karisikAdim({ ad: 'test:modul stok (istemci)', argv: ['vitest', 'run', '--config', 'istemci/vite.config.ts', 'src/moduller/stok/'] }, 3, () => []);
  assert.equal(vitest?.cagrilar.length, 1);
  assert.deepEqual(vitest?.cagrilar[0]?.slice(-2), ['--sequence.shuffle', '--sequence.seed=3']);
  assert.match(vitest?.ad ?? '', /tohum 3/);
  const dosyalar = ['sunucu/moduller/stok/a.test.ts', 'sunucu/moduller/stok/b.test.ts', 'sunucu/moduller/stok/c.test.ts', 'sunucu/moduller/stok/d.test.ts'];
  const node = karisikAdim({ ad: 'test:modul stok (sunucu)', argv: ['node', '--import', './x.ts', '--test', 'sunucu/moduller/stok/**/*.test.ts'] }, 3, () => [...dosyalar].reverse());
  assert.deepEqual(node?.cagrilar, karistir(dosyalar, 3).map((d) => ['node', '--import', './x.ts', '--test', d]));
  assert.equal(karisikAdim({ ad: 'tip denetimi (sunucu)', argv: ['node', 'tsc', '-p', 'sunucu'] }, 3, () => []), null);
  assert.equal(karisikAdim({ ad: 'boş', argv: ['node', '--test', 'yok/**/*.test.ts'] }, 3, () => []), null);
});

test('karisikKos: ilk kırmızı çağrıda durur, düşen dosyayı ve çıktının sonunu yazar; hepsi geçerse adım başına tek satır', () => {
  const kosulan: string[] = [];
  const adimlar = [{ ad: 'A', cagrilar: [['node', '--test', 'a1'], ['node', '--test', 'a2']] }, { ad: 'B', cagrilar: [['node', '--test', 'b1']] }];
  const gecen = karisikKos(adimlar, (c) => { kosulan.push(c.at(-1) ?? ''); return { tamam: true, cikti: '' }; }, () => []);
  assert.deepEqual(gecen, { gecti: true, satirlar: ['GEÇTİ   A (2 dosya sırayla)', 'GEÇTİ   B'] });
  assert.deepEqual(kosulan, ['a1', 'a2', 'b1']);
  kosulan.length = 0;
  const dusen = karisikKos(adimlar, (c) => { kosulan.push(c.at(-1) ?? ''); return { tamam: c.at(-1) !== 'a1', cikti: 'x\nnot ok 1 - y' }; }, (c) => c.split('\n').slice(-1));
  assert.deepEqual(dusen, { gecti: false, satirlar: ['KIRMIZI A (2 dosya sırayla)', '    düşen çağrı: a1', '    not ok 1 - y'] });
  assert.deepEqual(kosulan, ['a1'], 'kırmızıdan sonra koşu durur');
});

// Test1 4156: Node, tek çağrıdaki dosya listesini kendisi sıralar; dosya başına çağrıyla verilen sıra gerçekten uygulanır mı.
test('Node dosyaları karisikAdim sırasıyla gerçekten koşar (dosyalar koştukları sırayı kayda yazar)', () => {
  const kok = mkdtempSync(join(tmpdir(), 'teslim-sira-'));
  try {
    const kayit = join(kok, 'sira.txt');
    const adlar = ['a', 'b', 'c', 'd', 'e', 'f'];
    for (const ad of adlar) {
      writeFileSync(join(kok, `${ad}.test.mjs`), `import { appendFileSync } from 'node:fs';\nimport { test } from 'node:test';\ntest('${ad}', () => { appendFileSync(${JSON.stringify(kayit)}, '${ad}\\n'); });\n`);
    }
    const adim = karisikAdim({ ad: 'deneme', argv: [process.execPath, '--test', '*.test.mjs'] }, 11, dosyaBulucu(kok));
    assert.ok(adim);
    const beklenen = adim.cagrilar.map((c) => (c.at(-1) ?? '').replace('.test.mjs', ''));
    assert.notDeepEqual(beklenen, adlar, 'tohum 11 düz sırayı vermemeli');
    const sonuc = karisikKos([adim], (c) => {
      // Üst test koşucusunun ortamı alt koşucuyu yalnız raporlayan kipe sokar; temiz ortamla koşar.
      const env = { ...process.env };
      delete env.NODE_TEST_CONTEXT;
      const r = spawnSync(c[0] ?? '', c.slice(1), { cwd: kok, encoding: 'utf8', env });
      return { tamam: r.status === 0, cikti: `${r.stdout}${r.stderr}` };
    }, (c) => c.split('\n').slice(-3));
    assert.equal(sonuc.gecti, true, sonuc.satirlar.join('\n'));
    assert.deepEqual(readFileSync(kayit, 'utf8').trim().split('\n'), beklenen);
  } finally {
    rmSync(kok, { recursive: true, force: true });
  }
});
