import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, globSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  kilitAl, kilitBirak, kilitCanli, kosuArgv, modulTestKomutlari, sunucuTestDosyalari, surecDamgasi, YANINDA_DOSYASI, yanindaBasla, yanindaEkle, yanindaSatiri, yanindaSayisi,
  yandakiDenemeler, yandakileriUyar, type VtKilidi,
} from './test-modul.ts';

const kok = fileURLToPath(new URL('../', import.meta.url));

// Kabuksuz koşuda desen olduğu gibi node'a gider: tırnaklı desen hiçbir dosyayla eşleşmez ve koşu sıfır testle yeşil biterdi.
test('sunucu test deseni kabuksuz koşuda modülün test dosyalarıyla eşleşir', () => {
  const sunucu = modulTestKomutlari('saglik').find((k) => k.taraf === 'sunucu');
  const desen = sunucu?.argumanlar.at(-1) ?? '';
  assert.doesNotMatch(desen, /["']/);
  assert.equal(globSync(desen, { cwd: kok }).length > 0, true, desen);
});

test('modül testi iki platformda da node ile kabuksuz koşar; istemci komutu kurulu vitest giriş dosyasıdır', () => {
  for (const k of modulTestKomutlari('saglik')) {
    const argv = kosuArgv(k, kok);
    assert.equal(argv[0], process.execPath, k.taraf);
    assert.equal(argv.some((a) => a === 'npx' || a.endsWith('.cmd')), false, argv.join(' '));
    if (k.taraf === 'istemci') assert.equal(existsSync(argv[1] ?? ''), true, argv.join(' '));
    else assert.equal(argv[1], '--import', argv.join(' '));
  }
});

test('sunucu deseni modülün bütün test dosyalarını, alt klasörler dahil, bulur; eşleşmeyen desen boş döner', () => {
  const sunucu = modulTestKomutlari('uretim-emirleri').find((k) => k.taraf === 'sunucu');
  assert.ok(sunucu);
  const dosyalar = sunucuTestDosyalari(sunucu, kok).map((d) => d.replaceAll('\\', '/'));
  assert.equal(dosyalar.includes('sunucu/moduller/uretim-emirleri/kurallar.test.ts'), true, dosyalar.join(' '));
  assert.equal(dosyalar.includes('sunucu/moduller/uretim-emirleri/arama/arama.test.ts'), true, dosyalar.join(' '));
  assert.deepEqual(sunucuTestDosyalari({ ...sunucu, argumanlar: [...sunucu.argumanlar.slice(0, -1), "'sunucu/moduller/uretim-emirleri/**/*.test.ts'"] }, kok), []);
});

// 5102 (D37). Kilit klasörü her denemede kendi geçici klasörüdür: makinede süren gerçek --vt denemeyi, deneme de onu görmez.
const BASLANGIC = '2020-01-01T00:00:00.000Z';
function kur(t: TestContext): { kilit: string; teslim: string; yabanci: () => number; yaz: (k: Partial<VtKilidi> & { pid: number }) => string } {
  const kok2 = mkdtempSync(join(tmpdir(), 'tmiv2-kilit-deneme-'));
  const [kilit, teslim] = [join(kok2, 'kilit'), join(kok2, 'teslim')];
  mkdirSync(kilit);
  mkdirSync(teslim);
  t.after(() => { rmSync(kok2, { recursive: true, force: true }); });
  // Bu denemenin atası olmayan, yaşayan süreç: uzun denemenin yerine geçer.
  const yabanci = (): number => {
    const s = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
    t.after(() => { s.kill('SIGKILL'); });
    return s.pid!;
  };
  const yaz = (k: Partial<VtKilidi> & { pid: number }): string => {
    const yol = join(kilit, `${String(k.pid)}.json`);
    writeFileSync(yol, JSON.stringify({ damga: surecDamgasi(k.pid), baslangic: BASLANGIC, klasor: teslim, ...k }));
    return yol;
  };
  return { kilit, teslim, yabanci, yaz };
}

test('kilit (D37): süren deneme görülür; ölü süreç, başka sürece geçmiş numara ve bozuk dosya görülmez ve silinir', async (t) => {
  const { kilit, yabanci, yaz } = kur(t);
  const canli = yabanci();
  yaz({ pid: canli });
  const olu = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
  const oluYol = yaz({ pid: olu.pid! });
  assert.deepEqual(yandakiDenemeler(kilit).map((k) => k.pid).sort(), [canli, olu.pid!].sort());
  // Öldürülen denemenin finally'si koşmaz.
  await new Promise((coz) => { olu.once('exit', coz); olu.kill('SIGKILL'); });
  const baska = yaz({ pid: yabanci(), damga: '1' });
  writeFileSync(join(kilit, 'bozuk.json'), '{');
  assert.deepEqual(yandakiDenemeler(kilit).map((k) => k.pid), [canli]);
  assert.deepEqual([oluYol, baska, join(kilit, 'bozuk.json')].map((y) => existsSync(y)), [false, false, false]);
  assert.deepEqual(yandakiDenemeler(join(kilit, 'yok')), []);
});

test('kilit (D37): başlangıç damgası okunamayan sistemde yaşayan süreç 24 saat canlı sayılır', (t) => {
  const { yabanci } = kur(t);
  const k: VtKilidi = { pid: yabanci(), damga: null, baslangic: '2026-12-29T00:00:00.000Z', klasor: 'x' };
  assert.equal(kilitCanli(k, Date.parse('2026-12-29T23:59:00Z')), true);
  assert.equal(kilitCanli(k, Date.parse('2026-12-30T00:01:00Z')), false);
});

test('kilit (D37): denemenin kendisi ve üst süreci yanındaki test sayılmaz; bırakılan kilit görülmez', (t) => {
  const { kilit, teslim, yaz } = kur(t);
  assert.equal(kilitAl(teslim, BASLANGIC, kilit), true);
  yaz({ pid: process.ppid });
  assert.deepEqual(yandakileriUyar('test:modul saglik', kilit, () => { assert.fail('kendi kendini uyardı'); }), []);
  assert.equal(yanindaSayisi(teslim), 0);
  kilitBirak(kilit);
  assert.equal(existsSync(join(kilit, `${String(process.pid)}.json`)), false);
});

test('yanında (D37): uyarı teslimin adını yazar, satır eklenir; klasör silinmişse uyarı yine yazılır, hata çıkmaz', (t) => {
  const { kilit, teslim, yabanci, yaz } = kur(t);
  const pid = yabanci();
  yaz({ pid });
  const uyarilar: string[] = [];
  yandakileriUyar('test:modul saglik', kilit, (s) => { uyarilar.push(s); });
  assert.match(uyarilar[0] ?? '', /uzun deneme sürüyor: teslim, \d+ dakikadır/);
  assert.equal(yanindaSayisi(teslim), 1);
  rmSync(teslim, { recursive: true });
  yandakileriUyar('test:modul saglik', kilit, (s) => { uyarilar.push(s); });
  assert.equal(uyarilar.length, 2);
  assert.equal(existsSync(teslim), false);
});

test('yanında (D37): aynı anda eklenen satırlar bölünmez', async (t) => {
  const { teslim } = kur(t);
  const kod = `import { yanindaEkle } from ${JSON.stringify(new URL('./test-modul.ts', import.meta.url).href)}; for (let i = 0; i < 50; i += 1) yanindaEkle(process.argv[1], 'test:modul saglik');`;
  await Promise.all([1, 2, 3].map(() => new Promise((coz) => { spawn(process.execPath, ['--input-type=module', '-e', kod, teslim], { stdio: 'inherit' }).once('close', coz); })));
  const satirlar = readFileSync(join(teslim, YANINDA_DOSYASI), 'utf8').split('\n').filter(Boolean);
  assert.equal(satirlar.length, 150);
  assert.deepEqual(satirlar.filter((s) => !/^\d{4}-\d\d-\d\dT[\d:.]+Z\ttest:modul saglik$/.test(s)), []);
});

test('yanında (D37): sürdürülen parça öncekinin satırlarını sayar, baştan başlayan saymaz; satır metni', (t) => {
  const { teslim } = kur(t);
  assert.equal(yanindaSayisi(teslim), 0);
  yanindaEkle(teslim, 'test:modul a');
  yanindaEkle(teslim, '--vt b');
  assert.equal(yanindaSayisi(teslim), 2);
  yanindaBasla(teslim, '9999-01-01T00:00:00.000Z');
  assert.equal(yanindaSayisi(teslim), 0);
  // İşaretten önce yazılmış ama denemenin başlangıcından sonraki satır bu denemenindir.
  yanindaBasla(teslim, BASLANGIC);
  assert.equal(yanindaSayisi(teslim), 2);
  assert.deepEqual([null, 0, 1, 3].map((n) => yanindaSatiri(n).split(' (')[0]), ['Yanında test koştu: bilinmiyor', 'Yanında test koştu: yok', 'Yanında test koştu: 1 kez', 'Yanında test koştu: 3 kez']);
});

test('kilit (D37): klasör yazılamazsa kilit alınmaz, hata çıkmaz', (t) => {
  const { kilit, teslim } = kur(t);
  writeFileSync(join(kilit, 'dosya'), '');
  assert.equal(kilitAl(teslim, BASLANGIC, join(kilit, 'dosya')), false);
  kilitBirak(join(kilit, 'dosya'));
});

// Komut kendi ağacının modüllerini koşar: denemede tek testli küçük bir ağaç kurulur.
test('test:modul (D37): kilit varken uyarır; yeşil koşu 0, kırmızı koşu 1 ile biter, kilitsiz koşuyla aynı', (t) => {
  const { kilit, teslim, yabanci, yaz } = kur(t);
  const agac = join(kilit, '..', 'agac');
  mkdirSync(join(agac, 'araclar'), { recursive: true });
  for (const d of ['test-modul.ts', 'paket-bin.ts']) writeFileSync(join(agac, 'araclar', d), readFileSync(join(kok, 'araclar', d)));
  for (const d of ['ortam-yukle-goc.ts', 'kablolama-yukle.ts']) writeFileSync(join(agac, 'araclar', d), '');
  writeFileSync(join(agac, 'package.json'), '{"type":"module"}');
  symlinkSync(join(kok, 'node_modules'), join(agac, 'node_modules'), 'junction');
  for (const [ad, sonuc] of [['yesil', 'true'], ['kirmizi', 'false']] as const) {
    mkdirSync(join(agac, 'sunucu', 'moduller', ad), { recursive: true });
    writeFileSync(join(agac, 'sunucu', 'moduller', ad, 'a.test.ts'), `import { test } from 'node:test'; import assert from 'node:assert'; test('a', () => { assert.ok(${sonuc}); });`);
  }
  const { NODE_TEST_CONTEXT: _, ...ortam } = process.env;
  const gecici = join(kilit, '..', 'tmp');
  mkdirSync(join(gecici, 'tmiv2-vt-kilit'), { recursive: true });
  const kos = (ad: string) => spawnSync(process.execPath, [join(agac, 'araclar', 'test-modul.ts'), ad], { encoding: 'utf8', env: { ...ortam, TMPDIR: gecici, TMP: gecici, TEMP: gecici } });
  const kilitsiz = ['yesil', 'kirmizi'].map(kos);
  assert.deepEqual(kilitsiz.map((r) => [r.status, r.stderr.includes('UYARI')]), [[0, false], [1, false]], kilitsiz.map((r) => r.stderr).join('\n'));
  const pid = yabanci();
  writeFileSync(join(gecici, 'tmiv2-vt-kilit', `${String(pid)}.json`), readFileSync(yaz({ pid })));
  assert.deepEqual(['yesil', 'kirmizi'].map(kos).map((r) => [r.status, r.stderr.includes('UYARI   aynı makinede uzun deneme sürüyor: teslim')]), [[0, true], [1, true]]);
  assert.equal(yanindaSayisi(teslim), 2);
});
