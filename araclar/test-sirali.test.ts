import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const KOK = fileURLToPath(new URL('../', import.meta.url));

// Koşucu kendi sürecinde, geçici dosyalarla koşar; veritabanı istemez.
function kos(dosyalar: Record<string, string>, liste: string[], rapor = 'tap', eszamanli = '1'): { kod: number | null; cikti: string; uyari: string; sureler: Record<string, number>; iz: string } {
  const klasor = mkdtempSync(join(tmpdir(), 'tmiv2-sirali-'));
  try {
    for (const [ad, icerik] of Object.entries(dosyalar)) writeFileSync(join(klasor, ad), `import { appendFileSync } from 'node:fs';\nimport { describe, test } from 'node:test';\nappendFileSync('iz.txt', '${ad} ' + process.execArgv.includes('--no-warnings') + '\\n');\n${icerik}\n`);
    writeFileSync(join(klasor, 'liste.txt'), `${liste.join('\n')}\n`);
    const { NODE_TEST_CONTEXT: _, ...ortam } = process.env;
    const r = spawnSync(process.execPath, ['--no-warnings', join(KOK, 'araclar/test-sirali.ts'), rapor, 'uyari.txt'], {
      cwd: klasor, encoding: 'utf8', env: { ...ortam, TMIV2_TEST_DOSYALARI: 'liste.txt', TMIV2_TEST_ESZAMANLI: eszamanli, TMIV2_TEST_SURE_DOSYASI: 'sure.json' },
    });
    const oku = (ad: string): string => (existsSync(join(klasor, ad)) ? readFileSync(join(klasor, ad), 'utf8') : '');
    return { kod: r.status, cikti: `${r.stdout}${r.stderr}`, uyari: oku('uyari.txt'), sureler: JSON.parse(oku('sure.json') || '{}') as Record<string, number>, iz: oku('iz.txt') };
  } finally {
    rmSync(klasor, { recursive: true, force: true });
  }
}
const GECEN = "test('geçen', () => {});";

describe('sıralı test koşucusu (5331)', () => {
  test('dosyalar ada göre değil listedeki sırayla başlar, sürecin bayraklarını alır; yeşilde 0 ile biter ve her dosyanın süresi yazılır', () => {
    const r = kos({ 'a.test.mjs': GECEN, 'b.test.mjs': GECEN, 'c.test.mjs': GECEN }, ['c.test.mjs', 'a.test.mjs', 'b.test.mjs']);
    assert.equal(r.iz, 'c.test.mjs true\na.test.mjs true\nb.test.mjs true\n');
    assert.equal(r.kod, 0, r.cikti);
    assert.match(r.cikti, /^# pass 3$/m);
    assert.match(r.cikti, /^# skipped 0$/m, 'Windows işi bu satırı arar');
    assert.match(r.cikti, /^# todo 0$/m);
    assert.equal(Object.keys(r.sureler).length, 3);
    assert.equal(r.uyari, '');
  });

  test('düşen, yüklenemeyen ve bulunamayan dosya kırmızıdır; kalan dosyalar yine koşar', () => {
    for (const [ad, icerik] of [['düşen', "describe('takım', () => { test('düşen', () => { throw new Error('ORN neden'); }); });"], ['yüklenemeyen', "await import('./yok.mjs');"]] as const) {
      const r = kos({ 'a.test.mjs': icerik, 'b.test.mjs': GECEN }, ['a.test.mjs', 'b.test.mjs']);
      assert.equal(r.kod, 1, ad);
      assert.match(r.cikti, /^# pass 1$/m, ad);
      assert.match(r.uyari, /^::error /m, ad);
    }
    assert.equal(kos({ 'b.test.mjs': GECEN }, ['yok.test.mjs', 'b.test.mjs']).kod, 1);
  });

  test('her dosya ayrı süreçte koşar; biten ve düşen dosya, daha önce başlayan uzun dosya beklenmeden yazılır', () => {
    const surec = "appendFileSync('iz.txt', process.pid + '\\n');";
    const r = kos({ 'uzun.test.mjs': `${surec} test('uzun', () => new Promise((b) => { setTimeout(b, 1500); }));`, 'kisa.test.mjs': `${surec} test('düşen', () => { throw new Error('ORN'); });` },
      ['uzun.test.mjs', 'kisa.test.mjs'], 'tap', '2');
    assert.equal(new Set(r.iz.split('\n').filter((x) => /^\d+$/.test(x))).size, 2);
    assert.deepEqual(r.cikti.match(/^(bitti|DÜŞTÜ): \S+/gm), ['DÜŞTÜ: kisa.test.mjs', 'bitti: uzun.test.mjs']);
  });

  test('dosyalar derlenmiş modülleri koşuya özgü tek klasörde paylaşır; klasör koşu bitince kalmaz, sonraki koşu yenisini açar', () => {
    const yaz = "import { getCompileCacheDir } from 'node:module';\nappendFileSync('iz.txt', `klasor ${getCompileCacheDir()}\\n`);\n" + GECEN;
    const klasorler = () => {
      const r = kos({ 'a.test.mjs': yaz, 'b.test.mjs': yaz }, ['a.test.mjs', 'b.test.mjs']);
      assert.equal(r.kod, 0, r.cikti);
      return [...r.iz.matchAll(/^klasor (.+)$/gm)].map((m) => m[1]!);
    };
    const ilk = klasorler(), ikinci = klasorler();
    assert.equal(ilk.length, 2);
    assert.match(ilk[0]!, /tmiv2-derleme-/);
    assert.equal(ilk[0], ilk[1]);
    assert.notEqual(ilk[0], ikinci[0]);
    for (const k of [ilk[0]!, ikinci[0]!]) assert.ok(!existsSync(k), k);
  });

  test('karantinadaki ad atlanır, ötekiler koşar', () => {
    const kosucu = JSON.stringify(new URL('./test-sirali.ts', import.meta.url).href);
    const klasor = mkdtempSync(join(tmpdir(), 'tmiv2-sirali-'));
    try {
      writeFileSync(join(klasor, 'a.test.mjs'), "import { test } from 'node:test';\ntest('kararsız', () => { throw new Error('ORN'); });\ntest('kararsız iki', () => {});\n");
      writeFileSync(join(klasor, 'baslat.mjs'), `const { siraliKos } = await import(${kosucu});\nprocess.exitCode = (await siraliKos(['a.test.mjs'], 1, 'tap', null, [/^kararsız$/])) ? 0 : 1;\n`);
      const { NODE_TEST_CONTEXT: _, ...ortam } = process.env;
      const s = spawnSync(process.execPath, ['baslat.mjs'], { cwd: klasor, encoding: 'utf8', env: ortam });
      assert.equal(s.status, 0, s.stdout + s.stderr);
      assert.match(s.stdout, /^# pass 1$/m);
    } finally {
      rmSync(klasor, { recursive: true, force: true });
    }
  });

  test('spec çıktısı da verilir; bilinmeyen rapor ve boş liste durdurur', () => {
    const r = kos({ 'a.test.mjs': GECEN }, ['a.test.mjs'], 'spec');
    assert.match(r.cikti, /✔ geçen/);
    assert.equal(r.kod, 0);
    assert.equal(kos({ 'a.test.mjs': GECEN }, ['a.test.mjs'], 'baska').kod, 1);
    assert.equal(kos({}, []).kod, 1);
  });
});
