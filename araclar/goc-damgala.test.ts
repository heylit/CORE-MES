import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { adlariDegistir, argumanlar, damgaPlani, damgala } from './goc-damgala.ts';

const AN = new Date(Date.UTC(2026, 10, 30, 10, 0, 0));

test('damgaPlani (3994 a): dal göçü ana dalın son göçünden eskiyse hepsi şimdiki damgayla, sırası korunarak yenilenir', () => {
  const taban = ['20261129100000_a.sql', '20261130090000_b.sql'];
  assert.deepEqual(damgaPlani(['20261130080000_x.sql', '20261130080100_y.sql'], taban, AN), [
    { eski: '20261130080000_x.sql', yeni: '20261130100000_x.sql' },
    { eski: '20261130080100_y.sql', yeni: '20261130100001_y.sql' },
  ]);
  assert.deepEqual(damgaPlani(['20261130095000_x.sql'], taban, AN), [], 'damga yeni: değişmez');
  // Saat ana dalın son göçünün gerisindeyse yeni damga o göçün hemen sonrasıdır.
  assert.deepEqual(damgaPlani(['20261130080000_x.sql'], ['20261130120000_c.sql'], AN), [{ eski: '20261130080000_x.sql', yeni: '20261130120001_x.sql' }]);
});

test('adlariDegistir: göçün uzantılı ve uzantısız adı değişir, başka ad değişmez', () => {
  const plan = [{ eski: '20261130080000_x.sql', yeni: '20261130100000_x.sql' }];
  assert.equal(adlariDegistir("goc('20261130080000_x.sql'); kayit('20261130080000_x'); '20261130080000_y.sql'", plan),
    "goc('20261130100000_x.sql'); kayit('20261130100000_x'); '20261130080000_y.sql'");
  // Aynı damgalı, adı bununla başlayan başka göç değişmez (Risk N1).
  assert.equal(adlariDegistir("'20261130080000_x_y.sql' '20261130080000_x.sql'", plan), "'20261130080000_x_y.sql' '20261130100000_x.sql'");
});

test('argumanlar: varsayılan taban origin/main; --dene; tanınmayan argüman kullanım hatası', () => {
  assert.deepEqual(argumanlar([]), { taban: 'origin/main', dene: false });
  assert.deepEqual(argumanlar(['--taban', 'main', '--dene']), { taban: 'main', dene: true });
  for (const a of [['--taban'], ['--fazla'], ['main']]) assert.throws(() => argumanlar(a), /Kullanım/);
});

test('damgala: gerçek git deposunda göç yeniden adlandırılır, onu anan test güncellenir, ayrı commit; --dene dokunmaz', (t) => {
  const kok = mkdtempSync(join(tmpdir(), 'goc-damgala-'));
  t.after(() => rmSync(kok, { recursive: true, force: true }));
  const git = (...a: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@yerel', ...a], { cwd: kok, encoding: 'utf8' }).trim();
  const yaz = (yol: string, metin: string) => { mkdirSync(join(kok, yol, '..'), { recursive: true }); writeFileSync(join(kok, yol), metin); };
  git('init', '-q', '-b', 'main');
  // Araç kendi commit'ini atar; CI koşucusunda genel git kimliği yoktur.
  git('config', 'user.name', 't');
  git('config', 'user.email', 't@yerel');
  yaz('sunucu/gocler/20261129100000_a.sql', 'SELECT 1;\n');
  yaz('sunucu/moduller/m/m.test.ts', "// eski\n");
  git('add', '-A');
  git('commit', '-q', '-m', 'taban');
  git('checkout', '-q', '-b', 'is');
  yaz('sunucu/gocler/20261130080000_x.sql', 'SELECT 2;\n');
  yaz('sunucu/moduller/m/m.test.ts', "goc('20261130080000_x.sql');\n");
  git('add', '-A');
  git('commit', '-q', '-m', 'is');
  git('checkout', '-q', 'main');
  yaz('sunucu/gocler/20261130090000_b.sql', 'SELECT 3;\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'ana dal ilerledi');
  git('checkout', '-q', 'is');
  const onayli = git('rev-parse', 'HEAD');

  const deneme = damgala(kok, 'main', AN, true);
  assert.equal(deneme.plan.length, 1);
  assert.ok(existsSync(join(kok, 'sunucu/gocler/20261130080000_x.sql')), '--dene dosyaya dokunmaz');

  // Commit edilmemiş değişiklik varken dokunmaz.
  yaz('sunucu/moduller/m/m.test.ts', "goc('20261130080000_x.sql'); // kirli\n");
  assert.throws(() => damgala(kok, 'main', AN, false), /temiz değil/);
  assert.ok(existsSync(join(kok, 'sunucu/gocler/20261130080000_x.sql')), 'kirli ağaçta dosyaya dokunulmaz');
  git('checkout', '-q', '--', 'sunucu/moduller/m/m.test.ts');

  const s = damgala(kok, 'main', AN, false);
  assert.deepEqual(s.plan, [{ eski: '20261130080000_x.sql', yeni: '20261130100000_x.sql' }]);
  assert.deepEqual(s.degisenDosyalar, ['sunucu/moduller/m/m.test.ts']);
  assert.ok(existsSync(join(kok, 'sunucu/gocler/20261130100000_x.sql')));
  assert.ok(!existsSync(join(kok, 'sunucu/gocler/20261130080000_x.sql')));
  assert.equal(readFileSync(join(kok, 'sunucu/moduller/m/m.test.ts'), 'utf8'), "goc('20261130100000_x.sql');\n");
  assert.equal(git('rev-parse', 'HEAD~1'), onayli, 'onaylı commit olduğu gibi kalır, damga ayrı commit');
  assert.match(git('log', '-1', '--format=%B'), /20261130080000_x\.sql -> 20261130100000_x\.sql/);
  assert.equal(git('status', '--porcelain'), '');
  // İkinci koşu bir şey yapmaz.
  assert.deepEqual(damgala(kok, 'main', AN, false).plan, []);
});
