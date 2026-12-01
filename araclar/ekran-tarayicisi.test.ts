import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';
import { playwrightKoku, secimSatiri, tarayiciSec } from './ekran-tarayicisi.ts';
import type { TarayiciOrtami } from './ekran-tarayicisi.ts';

const KOK = '/pw';

function ortam(dosyalar: readonly string[], env: NodeJS.ProcessEnv = {}, platform: NodeJS.Platform = 'linux'): TarayiciOrtami {
  const kume = new Set(dosyalar);
  return {
    env,
    platform,
    ev: '/ev',
    kok: KOK,
    revizyon: '1194',
    var: (y) => kume.has(y),
    klasorler: (y) => (y === KOK ? [...new Set(dosyalar.filter((d) => d.startsWith(`${KOK}/`)).map((d) => d.slice(KOK.length + 1).split('/')[0]!))] : []),
  };
}

test('Playwright\'ın beklediği revizyon kuruluysa yol verilmez, Playwright kendininkini açar', () => {
  assert.deepEqual(tarayiciSec(ortam([join(KOK, 'chromium_headless_shell-1194')])), { yol: null, kaynak: 'playwright' });
});

test('beklenen revizyon yoksa kökteki en yeni başsız Chromium, o da yoksa tam Chromium seçilir (bulut oturumu)', () => {
  const eski = join(KOK, 'chromium_headless_shell-1100', 'chrome-headless-shell-linux64', 'chrome-headless-shell');
  const yeni = join(KOK, 'chromium_headless_shell-1243', 'chrome-headless-shell-linux64', 'chrome-headless-shell');
  const tam = join(KOK, 'chromium-1243', 'chrome-linux64', 'chrome');
  assert.deepEqual(tarayiciSec(ortam([eski, yeni, tam])), { yol: yeni, kaynak: 'bulunan' });
  assert.deepEqual(tarayiciSec(ortam([tam])), { yol: tam, kaynak: 'bulunan' });
});

test('kökte yoksa sistemdeki Chrome ya da Edge bulunur (Windows)', () => {
  const edge = join('C:/PF86', 'Microsoft', 'Edge', 'Application', 'msedge.exe');
  assert.deepEqual(tarayiciSec(ortam([edge], { 'ProgramFiles(x86)': 'C:/PF86' }, 'win32')), { yol: edge, kaynak: 'bulunan' });
});

test('TMIV2_EKRAN_TARAYICI önce gelir; gösterdiği yol yoksa açık hata, sessiz geçiş yok', () => {
  const pw = join(KOK, 'chromium_headless_shell-1194');
  assert.deepEqual(tarayiciSec(ortam([pw, '/x/chrome'], { TMIV2_EKRAN_TARAYICI: ' /x/chrome ' })), { yol: '/x/chrome', kaynak: 'ortam' });
  const s = tarayiciSec(ortam([pw], { TMIV2_EKRAN_TARAYICI: '/yok/chrome' }));
  assert.ok('hata' in s && s.hata.includes('/yok/chrome'));
});

test('hiç tarayıcı yoksa hata satırı KIRMIZI ve yol gösterir', () => {
  const s = tarayiciSec(ortam([]));
  assert.ok('hata' in s);
  assert.match(secimSatiri(s), /^KIRMIZI ekran: .*chromium_headless_shell-1194.*TMIV2_EKRAN_TARAYICI/);
});

test('playwrightKoku: PLAYWRIGHT_BROWSERS_PATH, 0 değeri ve platform varsayılanları', () => {
  assert.equal(playwrightKoku({ PLAYWRIGHT_BROWSERS_PATH: '/opt/pw' }, 'linux', '/ev', '/d'), '/opt/pw');
  assert.equal(playwrightKoku({ PLAYWRIGHT_BROWSERS_PATH: '0' }, 'linux', '/ev', '/d'), join('/d', 'node_modules', 'playwright-core', '.local-browsers'));
  assert.equal(playwrightKoku({}, 'linux', '/ev', '/d'), join('/ev', '.cache', 'ms-playwright'));
  assert.equal(playwrightKoku({ LOCALAPPDATA: 'C:/L' }, 'win32', '/ev', '/d'), join('C:/L', 'ms-playwright'));
});
