import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { tarOku } from './tar-oku.ts';

const KOK = fileURLToPath(new URL('../', import.meta.url));
const git = (...ek: string[]): Buffer => execFileSync('git', ek, { cwd: KOK, maxBuffer: 1024 * 1024 * 1024 });
// Kurulum paketine girmeyen kök klasörler ve dosya (soru 1051 a, ADR 0019).
const PAKET_DISI = ['.claude/', '.github/', 'CLAUDE.md', 'deneme/', 'ekran-testleri/', 'saat/', 'test-robotu/'];

// Paket `git archive` ile çıkar. Eksik kalan modül açılışı durdurmaz, adresleri canlıda 404 verir.
test('kurulum paketinden yalnız kökteki geliştirme dosyaları eksiktir', () => {
  const depoda = git('ls-tree', '-r', '-z', '--name-only', 'HEAD').toString('utf8').split('\0').filter((y) => y !== '');
  const pakette = new Set(tarOku(git('archive', '--worktree-attributes', '--format=tar.gz', 'HEAD')).filter((g) => g.tur === 'dosya').map((g) => g.yol));
  const disarida = (yol: string): boolean => PAKET_DISI.some((d) => (d.endsWith('/') ? yol.startsWith(d) : yol === d));
  assert.deepEqual(depoda.filter((y) => !pakette.has(y) && !disarida(y)), [], 'pakete girmeyen uygulama dosyası');
  assert.deepEqual(depoda.filter((y) => pakette.has(y) && disarida(y)), [], 'pakete giren geliştirme dosyası');
});
