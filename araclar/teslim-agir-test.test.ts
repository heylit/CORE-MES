import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { agirTestSatirlari, dosyaSureMetni, grupSiniri, sureleriOku, sureRaporuEkle } from './teslim-agir-test.ts';

test('grupSiniri (5336): grubun kendi satırındaki sınır; içteki denemenin sınırı ve adla yazılan sınır sayılmaz', () => {
  const kaynak = [
    "for (const b of [0, 1]) describe(`a ${b}`, { timeout: 240_000 }, () => {", "  test('x', { timeout: 20_000 }, () => {});", '});',
    "describe('b', () => {", "  test('x', { timeout: 20_000 }, () => {});", '});',
    'describe(', "  'c (d)',", '  { timeout: 60000 },', '  function () {});',
    "describe('d', { timeout: SURE }, () => {});",
  ].join('\n');
  assert.deepEqual([1, 4, 7, 11].map((s) => grupSiniri(kaynak, s)), [240_000, null, 60_000, null]);
  const okla = "export const takim = (): void => void describe('e', { timeout: 180_000 }, () => {});";
  assert.equal(grupSiniri(okla, 1, okla.indexOf('describe') + 1), 180_000, 'çağrıdan önceki ok işareti sayılmaz');
});

test('agirTestSatirlari (5336): yalnız değişen dosya; grup kendi sınırının dörtte birini, sınırsız dosya toplamda 120 saniyeyi aşınca; en uzunu önce', () => {
  const kaynaklar: Record<string, string> = { sinirli: "describe('a', { timeout: 240_000 }, () => {});", sinirsiz: "test('a', () => {});\ntest('b', () => {});", eski: '' };
  const sureler = [
    { dosya: 'sinirli', satir: 1, sutun: 1, ms: 60_000 }, { dosya: 'sinirli', satir: 1, sutun: 1, ms: 61_000 },
    { dosya: 'sinirsiz', satir: 1, sutun: 1, ms: 70_000 }, { dosya: 'sinirsiz', satir: 2, sutun: 1, ms: 51_000 }, { dosya: 'eski', satir: 1, sutun: 1, ms: 900_000 },
  ];
  const l = agirTestSatirlari(sureler, ['sinirli', 'sinirsiz', 'kosmayan'], (d) => kaynaklar[d]!);
  assert.equal(l.length, 2);
  assert.match(l[0]!, /^UYARI {3}ağır test: sinirsiz yerelde 121 sn, süre sınırı yazılmamış\. /);
  assert.match(l[1]!, /^UYARI {3}ağır test: sinirli:1 yerelde 61 sn, kendi sınırı 240 sn\. /);
  assert.equal(dosyaSureMetni(sureler), 'eski\t900\nsinirli\t121\nsinirsiz\t121\n');
});

test('sureRaporuEkle (5336): node koşusu grup sürelerini hedefe yazar, düşen denemenin adı çıktıda kalır; test olmayan komut değişmez', (t) => {
  const kok = fileURLToPath(new URL('../', import.meta.url));
  const klasor = mkdtempSync(join(tmpdir(), 'tmiv2-agir-'));
  t.after(() => { rmSync(klasor, { recursive: true, force: true }); });
  const dosya = join(klasor, 'a.test.ts');
  const hedef = join(klasor, 'sure.jsonl');
  writeFileSync(dosya, "import { describe, test } from 'node:test';\nfor (const n of [1]) describe(`grup ${String(n)}`, { timeout: 5_000 }, () => { test('gecen', () => {}); });\ntest('dusen', () => { throw new Error('x'); });\n");
  const [komut = '', ...argv] = sureRaporuEkle(['node', '--test', dosya], hedef);
  const r = spawnSync(komut, argv, { cwd: kok, encoding: 'utf8', env: { ...process.env, NODE_TEST_CONTEXT: undefined } });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /✖ dusen/);
  const metin = readFileSync(hedef, 'utf8');
  assert.deepEqual(sureleriOku(metin).map((s) => [s.dosya.endsWith('a.test.ts'), s.satir, s.sutun]), [[true, 2, 22], [true, 3, 1]]);
  assert.equal(sureleriOku(metin.trimEnd()).length, 1, 'yarım kalan son satır atlanır');
  assert.deepEqual(sureRaporuEkle(['vitest', 'run'], hedef), ['vitest', 'run']);
});
