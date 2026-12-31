import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { type AddressInfo, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { vtModulleri } from './teslim-kontrolleri.ts';
import {
  anaDalYamaKimlikleri, artimliDosyalar, oncekiTurSatirlari, dayanakDurumu, doluKapilar, dosyaOzeti, dusenDenemeler, dusenSatirlari, denemeOrtami, eszamanliEkle, initdbArgumanlari, VT_ESZAMANLI, istemciSarmalayicisi, pgBinBul, sarmalayiciyaYonelt, siralamaDerle, sonucMetni, sonucOku, sureSatiri, testPlani, tipPlani, tipProjeleri, istemciyeBakanSunucuTestleri, kararDosyalari, kisaYolKarari, veritabanisizMi, VT_ISTEMCI_YAPILANDIRMASI, vtDenetle, yakalanmamisOzetleri, yamaKimlikleri,
  ekranDilimiMi, ekranDilimiTestleri, ekraniOkuyanTestler, okuyanTestAdimi,
  BULUT_AKISI, BULUT_IS_SINIRI_DK, BULUT_PARCA, BULUT_TEST_ADIMI, bulutBekle, bulutKaniti, bulutListesi, bulutRetNedeni, dususAciklanir, type GhCagrisi, githubBulutKaynagi, kirmiziKalanlar, kosuBasligi, Okunamadi, parcaGunlugu, parcaHatalari, parcaYaridaMi, yalinIcerik,
  type BulutIsi, type BulutKaynagi, type BulutKosusu,
  ESKI_SONUC_DOSYASI, klondaKalanlariDurdur, sonucuKaydet, SONUC_DOSYASI, sureKarari, yarimSonucu, vtDenemesi,
} from './teslim-vt.ts';
import { araAc, araAdimiMi, araMetni } from './teslim-ara.ts';
import { surecDamgasi, YANINDA_DOSYASI } from './test-modul.ts';

const SHA = 'a'.repeat(64);

test('sonuç dosyası yazılan biçimle geri okunur; başlıksız metin null', () => {
  const metin = sonucMetni({ pg: 16, yamalar: [SHA, 'b'.repeat(64)], gecti: true }, ['satır']);
  assert.deepEqual(sonucOku(metin), { pg: 16, yamalar: [SHA, 'b'.repeat(64)], gecti: true });
  assert.deepEqual(sonucOku(sonucMetni({ pg: null, yamalar: [], gecti: false }, [])), { pg: null, yamalar: [], gecti: false });
  assert.equal(sonucOku('# başlıksız'), null);
});

test('vtDenetle: PG18 ve aynı yamalarla geçen deneme bulgu vermez', () => {
  assert.deepEqual(vtDenetle({ pg: 18, yamalar: [SHA], gecti: true, koruma: true }, [SHA]), []);
  assert.deepEqual(vtDenetle({ pg: 18, yamalar: [SHA, 'c'.repeat(64)], gecti: true, koruma: true }, [SHA]).map((b) => b.duzey), ['kirmizi']);
  assert.deepEqual(vtDenetle({ pg: null, yamalar: [SHA], gecti: true, koruma: true }, [SHA]).map((b) => b.etiket), ['vt-pg']);
});

test('pgBinBul: verilen klasör önce; yoksa en yeni sürüm; initdb yoksa atlanır', () => {
  const surumler: Record<string, string> = {
    '/usr/lib/postgresql/18/bin/initdb': 'initdb (PostgreSQL) 18.1',
    '/usr/lib/postgresql/16/bin/initdb': 'initdb (PostgreSQL) 16.10',
    '/opt/pg/bin/initdb': 'initdb (PostgreSQL) 17.2',
  };
  const oku = (y: string): string[] => (y === '/usr/lib/postgresql' ? ['16', '18', 'notlar'] : []);
  const varMi = (y: string): boolean => y in surumler;
  const surumOku = (y: string): string => surumler[y] ?? '';
  assert.deepEqual(pgBinBul({}, 'linux', oku, varMi, surumOku), { bin: '/usr/lib/postgresql/18/bin', ana: 18 });
  assert.deepEqual(pgBinBul({ TMIV2_TESLIM_PG_BIN: '/opt/pg/bin' }, 'linux', oku, varMi, surumOku), { bin: '/opt/pg/bin', ana: 17 });
  assert.equal(pgBinBul({ TMIV2_TESLIM_PG_BIN: '/yok/bin' }, 'linux', oku, varMi, surumOku), null);
  assert.deepEqual(pgBinBul({}, 'linux', oku, (y) => y.includes('/16/'), surumOku), { bin: '/usr/lib/postgresql/16/bin', ana: 16 });
  assert.equal(pgBinBul({}, 'linux', () => [], varMi, surumOku), null);
});

test('testPlani: modül iki tarafı, çekirdek, paylaşılan ve aracın yanındaki test; göç ve belge test eklemez', () => {
  const var_ = new Set(['sunucu/moduller/stok', 'istemci/src/moduller/stok', 'araclar/teslim-vt.test.ts']);
  const plan = testPlani([
    'sunucu/moduller/stok/servis.ts', 'istemci/src/moduller/stok/Sayfa.tsx', 'sunucu/cekirdek/db.ts', 'paylasilan/tarih.ts',
    'araclar/teslim-vt.ts', 'araclar/olmayan.ts', 'sunucu/gocler/20261108120000_x.sql', 'kurulum/devir.md',
  ], (y) => var_.has(y));
  assert.deepEqual(plan.map((a) => a.ad), [
    'test:modul stok (sunucu)', 'test:modul stok (istemci)', 'çekirdek testleri', 'paylaşılan testleri', 'araclar/teslim-vt.test.ts',
  ]);
  assert.deepEqual(testPlani(['sunucu/gocler/20261108120000_x.sql'], () => true), []);
});

test('testPlani (4237-1): ithal eden komşu modülün testleri de koşar, adı "· komşu"; değişen modül tekrar eklenmez', () => {
  const var_ = new Set(['sunucu/moduller/stok', 'sunucu/moduller/uretim', 'istemci/src/moduller/uretim']);
  const plan = testPlani(['sunucu/moduller/stok/disari.ts'], (y) => var_.has(y), false, ['uretim', 'stok', 'uretim']);
  assert.deepEqual(plan.map((a) => a.ad), ['test:modul stok (sunucu)', 'test:modul uretim (sunucu) · komşu', 'test:modul uretim (istemci) · komşu']);
  assert.deepEqual(testPlani(['sunucu/moduller/stok/disari.ts'], (y) => var_.has(y), true, ['uretim']).map((a) => a.ad), ['test:modul uretim (istemci) · komşu']);
});

test('sonuc (4237-1): kip ve süre başlıkta okunur; süre satırı dakikayla, süresiz sonuçta satır yok', () => {
  const s = { pg: 18, yamalar: [SHA], gecti: true, kip: 'hizli' as const, baslangic: '2026-12-05T10:00:00.000Z', bitis: '2026-12-05T10:12:30.000Z' };
  assert.deepEqual(sonucOku(sonucMetni(s, [])), s);
  assert.equal(sureSatiri('/x/4300-1', s), '2026-12-05T10:12:30.000Z\t4300-1\t12.5\tgecti\thizli');
  assert.match(sureSatiri('/x/4300-1', { ...s, yarimMs: 60 * 60_000 }) ?? '', /\t72\.5\t/, 'sürdürülen yarım denemenin süresi katılır (5393)');
  assert.equal(sureSatiri('/x/4300-1', { pg: 18, yamalar: [], gecti: false }), null);
});

test('oncekiTurSatirlari (4237-2): artımlı turda koşmayan modülün önceki GEÇTİ satırı taşınır; teslim kontrolü onu koşmuş sayar', () => {
  const onceki = [
    '```',
    'GEÇTİ   test:modul stok (sunucu)',
    'GEÇTİ   test:modul stok (istemci)',
    'GEÇTİ   test:modul plan (sunucu) · komşu',
    'GEÇTİ   test:modul kalite (sunucu) · önceki tur',
    'KIRMIZI test:modul finans (sunucu)',
    'GEÇTİ   çekirdek testleri',
    '```',
  ].join('\n');
  const buTur = ['Artımlı deneme: önceki yeşil denemeden beri değişen 1 dosya', 'GEÇTİ   test:modul stok (sunucu)'];
  const tasinan = oncekiTurSatirlari(onceki, buTur);
  assert.deepEqual(tasinan, [
    'GEÇTİ   test:modul stok (istemci) · önceki tur',
    'GEÇTİ   test:modul plan (sunucu) · komşu · önceki tur',
    'GEÇTİ   test:modul kalite (sunucu) · önceki tur',
  ], 'bu turda koşan taraf taşınmaz, kırmızı ve modül dışı satır taşınmaz, ek bir kez');
  assert.deepEqual(oncekiTurSatirlari(onceki, ['KIRMIZI test:modul stok (istemci)']).map((x) => x.slice(0, 30)).filter((x) => x.includes('stok')), ['GEÇTİ   test:modul stok (sunuc'], 'bu turda kırmızı koşan taraf da taşınmaz');
  const metin = [...buTur, ...tasinan].join('\n');
  assert.deepEqual(vtModulleri(metin).sort(), ['kalite', 'plan', 'stok'], 'değişmeyen modül ve komşu teslim kontrolünde koşmuş sayılır');
  assert.deepEqual(oncekiTurSatirlari(null, buTur), []);
});

test('sonucMetni/sonucOku (4237-2): özetteki boşluklu ve = içeren yol bozulmaz', () => {
  const ozet = { 'istemci/src/a b.ts': 'abc', 'x=y.ts': 'def', 'yuzde%.ts': '-' };
  const s = sonucOku(sonucMetni({ pg: 18, yamalar: [], gecti: true, taban: 't', ozet }, []));
  assert.deepEqual(s?.ozet, ozet);
});

test('artimliDosyalar (4237-2): önceki yeşil ve aynı tabanda yalnız blob kimliği değişen, eklenen ya da yamadan çıkan dosya', () => {
  const onceki = { pg: 18, yamalar: [SHA], gecti: true, taban: 'abc', ozet: { 'a.ts': '1', 'b.ts': '2', 'c.ts': '3' } };
  assert.deepEqual(artimliDosyalar(onceki, 'abc', { 'a.ts': '1', 'b.ts': '9', 'd.ts': '4' }), ['b.ts', 'c.ts', 'd.ts']);
  assert.deepEqual(artimliDosyalar(onceki, 'abc', { 'a.ts': '1', 'b.ts': '2', 'c.ts': '3' }), []);
  assert.equal(artimliDosyalar({ ...onceki, gecti: false }, 'abc', {}), null);
  assert.equal(artimliDosyalar(onceki, 'baska', {}), null);
  assert.equal(artimliDosyalar({ pg: 18, yamalar: [], gecti: true }, 'abc', {}), null);
  assert.equal(artimliDosyalar(null, 'abc', {}), null);
  const s = { ...onceki, kip: 'hizli' as const };
  assert.deepEqual(sonucOku(sonucMetni(s, [])), s);
});

test('dusenDenemeler (5329): node, vitest ve Playwright çıktısında yalnız düşenin adı, bir kez; özet varsa dosya ve satırla', () => {
  const spec = ['▶ stok', '  ✔ geçen (1.2ms)', '  ✖ düşen: 1 (2) parça (533.8ms)', '✖ stok (900.1ms)', '✔ baska.test.ts (1ms)', 'ℹ fail 1', '', '✖ failing tests:', '',
    'test at sunucu/a.test.ts:366:43', '✖ düşen: 1 (2) parça (533.8ms)', '  Error: x', '', 'test at sunucu/a.test.ts:9:1', '✖ stok (900.1ms)', "  'test timed out after 240000ms'"];
  assert.deepEqual(dusenDenemeler(spec.join('\n')), ['sunucu/a.test.ts:366:43 düşen: 1 (2) parça', 'sunucu/a.test.ts:9:1 stok']);
  assert.deepEqual(dusenDenemeler(['✖ eş (1ms)', '✖ eş (2ms)', '✖ failing tests:', 'test at a.test.ts:1:1', '✖ eş (1ms)', 'test at b.test.ts:2:1', '✖ eş (2ms)'].join('\n')), ['a.test.ts:1:1 eş', 'b.test.ts:2:1 eş'], 'aynı ad iki dosyada');
  assert.deepEqual(dusenDenemeler(spec.slice(0, 4).join('\r\n')), ['düşen: 1 (2) parça', 'stok'], 'kesilen koşuda özet yoktur');
  assert.deepEqual(dusenDenemeler('TAP version 13\n    ok 1 - geçen\n    not ok 2 - düşen\n    not ok 3 - bekleyen # TODO sonra\nnot ok 1 - stok\n'), ['düşen', 'stok']);
  assert.deepEqual(dusenDenemeler(' ✓ a.test.tsx (3 tests) 5ms\n   × açılır 12ms\n\u001b[31m FAIL \u001b[39m istemci/a.test.tsx > Ekran > açılır\nAssertionError: x\n'), ['istemci/a.test.tsx > Ekran > açılır']);
  assert.deepEqual(dusenDenemeler('  1) [ekran] › ekran-testleri/a.spec.ts:5:1 › açılır ─────\n\n    Error: x\n\n  1 failed\n    [ekran] › ekran-testleri/a.spec.ts:5:1 › açılır ──\n'), ['[ekran] › ekran-testleri/a.spec.ts:5:1 › açılır']);
  assert.deepEqual(dusenDenemeler('✔ hepsi (1ms)\nℹ fail 0\nsinir: 3 ihlal'), []);
});

test('dusenSatirlari (5329): sayı başta, sınırı aşan adlar sayıyla; düşen adı yoksa satır yok', () => {
  assert.deepEqual(dusenSatirlari('error TS2322'), []);
  const l = dusenSatirlari(Array.from({ length: 43 }, (_, i) => `✖ d${String(i)} (1ms)`).join('\n'));
  assert.deepEqual([l[0], l[1], l.length, l.at(-1)], ['Düşen 43 deneme:', '  - d0', 42, '  … 3 deneme daha']);
});

test('dosyaOzeti (4237-2): ağaçtaki blob, silinen dosya "-"', () => {
  const kok = mkdtempSync(join(tmpdir(), 'tmiv2-ozet-'));
  try {
    const git = (...a: string[]) => execFileSync('git', ['-c', 'user.name=deneme', '-c', 'user.email=deneme@example.invalid', ...a], { cwd: kok, encoding: 'utf8' }).trim();
    git('init', '-q', '-b', 'main');
    writeFileSync(join(kok, 'a.ts'), 'a\n');
    git('add', '-A');
    git('commit', '-q', '-m', 'a');
    const blob = git('rev-parse', 'HEAD:a.ts');
    assert.deepEqual(dosyaOzeti(kok, ['a.ts', 'yok.ts']), { 'a.ts': blob, 'yok.ts': '-' });
  } finally {
    rmSync(kok, { recursive: true, force: true });
  }
});

test('tipProjeleri: package.json tip betiğindeki altı proje okunur (3864)', () => {
  const betik = (JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { scripts: { tip: string } }).scripts.tip;
  assert.deepEqual(tipProjeleri(betik), ['sunucu', 'sunucu/moduller/plan/motor', 'istemci', 'arkon/web', 'arkon/web/tsconfig.core.json', 'ekran-testleri']);
});

test('tipPlani: değişen yere göre tsc projesi; paylaşılan ve kök hepsini, belge ve göç hiçbirini koşturur (3864)', () => {
  const projeler = ['sunucu', 'sunucu/moduller/plan/motor', 'istemci', 'arkon/web', 'arkon/web/tsconfig.core.json', 'ekran-testleri'];
  const ad = (d: string[]) => tipPlani(d, projeler).map((a) => a.ad.replace(/^tip denetimi \((.*)\)$/, '$1'));
  // #2561: yalnız istemci dosyası değişen yama istemci tipini koşturmalıydı; sunucu da istemci/src ithal eder (cekirdek/arayuz.ts, testler).
  assert.deepEqual(ad(['istemci/src/moduller/stok/Sayfa.tsx']), ['sunucu', 'istemci']);
  assert.deepEqual(ad(['istemci/src/ortak/pwa/https.ts']), ['sunucu', 'istemci', 'arkon/web', 'arkon/web/tsconfig.core.json']);
  assert.deepEqual(ad(['istemci/vite.config.ts']), ['istemci']);
  assert.deepEqual(ad(['sunucu/moduller/stok/servis.ts']), ['sunucu']);
  assert.deepEqual(ad(['sunucu/moduller/plan/motor/motor.js']), ['sunucu', 'sunucu/moduller/plan/motor']);
  // Projeler arası ithal (Test hat 3): sunucu testleri arkon'u, arkon istemci ortağını, ekran testleri çekirdeği ve karantinayı ithal eder.
  assert.deepEqual(ad(['arkon/web/src/app/a.ts']), ['sunucu', 'istemci', 'arkon/web', 'arkon/web/tsconfig.core.json']);
  assert.deepEqual(ad(['istemci/src/ortak/cizim/cekirdek/a.ts']), ['sunucu', 'istemci', 'arkon/web', 'arkon/web/tsconfig.core.json']);
  assert.deepEqual(ad(['sunucu/cekirdek/db.ts']), ['sunucu', 'ekran-testleri']);
  assert.deepEqual(ad(['araclar/karantina.ts']), ['sunucu', 'istemci', 'ekran-testleri']);
  assert.deepEqual(ad(['ekran-testleri/stok.spec.ts']), ['ekran-testleri']);
  assert.deepEqual(ad(['paylasilan/sozlesme/stok.ts']), projeler);
  assert.deepEqual(ad(['package.json']), projeler);
  assert.deepEqual(ad(['sunucu/gocler/20261108120000_x.sql', 'kurulum/devir.md', 'istemci/src/a.css']), []);
  // Eşleme tablosunda olmayan yeni proje her kodlu yamada koşar.
  assert.deepEqual(tipPlani(['sunucu/a.ts'], ['yeni-proje']).map((a) => a.argv), [['node', 'node_modules/typescript7/bin/tsc', '-p', 'yeni-proje', '--singleThreaded']]);
});

test('testPlani: sunucu kökünde değişen test kendisi, kaynak yanındaki testle koşar; kısa yolda ve alt klasörde eklenmez (3872)', () => {
  const var_ = new Set(['sunucu/akis-sagligi.test.ts', 'sunucu/kablolama.test.ts']);
  const ad = (d: string[], kisa = false) => testPlani(d, (y) => var_.has(y), kisa).map((a) => a.ad);
  // 3868: akis-sagligi.test.ts değişince --vt "koşulacak test yok" diyordu.
  assert.deepEqual(ad(['sunucu/akis-sagligi.test.ts']), ['sunucu/akis-sagligi.test.ts']);
  assert.deepEqual(ad(['sunucu/kablolama.ts', 'sunucu/ana.ts']), ['sunucu/kablolama.test.ts']);
  // Modül başına bağ dosyası değişince kablolamanın testi koşar (4028).
  assert.deepEqual(ad(['sunucu/kablolama/stok.ts']), ['sunucu/kablolama.test.ts']);
  assert.deepEqual(ad(['sunucu/kablolama/stok.ts', 'sunucu/kablolama.ts']), ['sunucu/kablolama.test.ts']);
  assert.deepEqual(ad(['sunucu/akis-sagligi.test.ts'], true), []);
  assert.deepEqual(ad(['sunucu/gocler/x.ts', 'sunucu/tsconfig.json']), []);
  assert.deepEqual(testPlani(['sunucu/akis-sagligi.test.ts'], (y) => var_.has(y))[0]?.argv.slice(-1), ['sunucu/akis-sagligi.test.ts']);
});

test('testPlani: stok sunucu testleri koşan dilimde kökteki ortak testlerin hepsi bir kez girer; öteki dilimin planı değişmez (5102 D41)', () => {
  const kok = ['sunucu/akis-plan.test.ts', 'sunucu/kablolama.test.ts', 'sunucu/yeni.test.ts'];
  const plan = (d: string[], k: readonly string[] = kok, kisa = false, komsu: string[] = []) => testPlani(d, () => true, kisa, komsu, () => null, k);
  const kostur = (d: string[]) => plan(d).flatMap((a) => a.argv.filter((x) => kok.includes(x))).sort();
  assert.deepEqual(kostur(['sunucu/moduller/stok/servis.ts']), kok);
  // Kendi dosyası da değişmiş ortak test ikinci kez koşmaz.
  assert.deepEqual(kostur(['sunucu/moduller/stok/servis.ts', 'sunucu/kablolama/stok.ts', 'sunucu/yeni.test.ts']), kok);
  for (const [d, kisa, komsu] of [[['sunucu/moduller/satinalma/servis.ts', 'sunucu/kablolama.ts'], false, ['stok']], [['paylasilan/a.ts'], false, []], [['istemci/src/moduller/stok/A.tsx'], true, []]] as [string[], boolean, string[]][]) {
    assert.deepEqual(plan(d, kok, kisa, komsu), plan(d, [], kisa, komsu), d.join());
  }
});

test('testPlani: değişen istemci CSS dosyalarında stylelint koşar; silinen, istemci dışı ve .css olmayan dosya eklemez', () => {
  const var_ = new Set(['istemci/src/ortak/tasarim/tokens.css', 'istemci/src/moduller/plan/planlama/kokpit/kokpit.css']);
  const plan = testPlani([
    'istemci/src/moduller/plan/planlama/kokpit/kokpit.css', 'istemci/src/ortak/tasarim/tokens.css', 'istemci/src/ortak/silinen.css',
    'arkon/web/arkon.css', 'istemci/src/ortak/Sayfa.tsx', 'istemci/src/ortak/tasarim/tokens.css',
  ], (y) => var_.has(y));
  const adim = plan.find((a) => a.ad.startsWith('stylelint'));
  assert.ok(adim);
  assert.equal(adim.ad, 'stylelint (değişen CSS: 2 dosya)');
  assert.deepEqual(adim.argv, ['node', 'node_modules/stylelint/bin/stylelint.mjs', 'istemci/src/moduller/plan/planlama/kokpit/kokpit.css', 'istemci/src/ortak/tasarim/tokens.css']);
  assert.equal(testPlani(['istemci/src/ortak/Sayfa.tsx', 'arkon/web/arkon.css'], () => true).some((a) => a.ad.startsWith('stylelint')), false);
});

test('stylelint adımı kapanmamış CSS bloğunu yakalar, geçerli dosyayı geçirir (3699)', () => {
  const kok = resolve(fileURLToPath(new URL('..', import.meta.url)));
  const klasor = mkdtempSync(join(tmpdir(), 'tmiv2-css-'));
  try {
    const yol = join(klasor, 'deneme.css');
    // Komut, planın kendi argv'sidir; yalnız dosya yolu geçici dosyayla değişir.
    const [komut = '', betik = ''] = (testPlani(['istemci/src/ortak/a.css'], () => true).find((x) => x.ad.startsWith('stylelint'))?.argv ?? []);
    const kos = (metin: string) => {
      writeFileSync(yol, metin);
      return spawnSync(komut, [betik, '--config', join(kok, 'stylelint.config.js'), yol], { cwd: kok, encoding: 'utf8' }).status;
    };
    assert.equal(kos('.a { color: var(--ink); }\n'), 0);
    assert.notEqual(kos('.a { color: var(--ink);\n'), 0);
  } finally {
    rmSync(klasor, { recursive: true, force: true });
  }
});

test('denemeOrtami: yazarın TMIV2_ ve PG değişkenleri geçmez; port denemenin kümesidir', () => {
  const o = denemeOrtami(6543, { PATH: '/bin', TMIV2_PG_DATABASE: 'gercek', TMIV2_YEDEK_ANAHTARI: 'x', PGPASSWORD: 'p', tmiv2_port: '1' });
  assert.equal(o['PATH'], '/bin');
  assert.equal(o['TMIV2_PG_PORT'], '6543');
  assert.equal(o['TMIV2_PG_DATABASE'], 'tmiv2');
  assert.equal(o['TMIV2_YEDEK_ANAHTARI'], undefined);
  assert.equal(o['PGPASSWORD'], undefined);
  assert.equal(o['tmiv2_port'], undefined);
});

test('istemci testi klondaki sarmalayıcı yapılandırmayla koşar; izinli yollar kaçışlı yazılır', () => {
  const plan = testPlani(['istemci/src/moduller/stok/Sayfa.tsx'], () => true).find((a) => a.ad.endsWith('(istemci)'));
  assert.ok(plan);
  const argv = sarmalayiciyaYonelt(plan.argv);
  assert.equal(argv[argv.indexOf('--config') + 1], VT_ISTEMCI_YAPILANDIRMASI);
  assert.equal(argv.length, plan.argv.length);
  assert.deepEqual(sarmalayiciyaYonelt(['node', 'istemci/vite.config.ts']), ['node', 'istemci/vite.config.ts']);
  const metin = istemciSarmalayicisi(['/k/agac', 'C:\\a\\node_modules']);
  assert.match(metin, /^import taban from '\.\/vite\.config\.ts';$/m);
  assert.ok(metin.includes(JSON.stringify(['/k/agac', 'C:\\a\\node_modules'])));
});

test('initdbArgumanlari (2457): en_US derlenemeyen Linux ve macOS kümesi C.UTF-8 ile açılır, Windows sistem yerel ayarıyla', () => {
  // Yerel ayarsız küme kabuğun LANG'ından C olur; C'de lower('Ç') = 'Ç' ve Türkçe harf tekillik testleri (VRD-7) yanlış kırmızı verir.
  const temel = ['-D', '/k/veri', '-U', 'postgres', '-A', 'trust', '-E', 'UTF8', '--no-instructions'];
  assert.deepEqual(initdbArgumanlari('/k/veri', 'linux'), [...temel, '--locale=C.UTF-8']);
  assert.deepEqual(initdbArgumanlari('/k/veri', 'darwin'), [...temel, '--locale=C.UTF-8']);
  assert.deepEqual(initdbArgumanlari('/k/veri', 'win32'), temel);
  assert.deepEqual(initdbArgumanlari('/k/veri', 'linux', true), [...temel, '--locale=en_US.UTF-8']);
  assert.deepEqual(initdbArgumanlari('/k/veri', 'win32', true), temel);
});

test('siralamaDerle (5390): en_US geçici klasöre derlenir; derlenemezse ve Linux dışında null', () => {
  const k = mkdtempSync(join(tmpdir(), 'tmiv2-siralama-'));
  try {
    const derlenen = (parcalar: string[]) => (hedef: string): void => {
      mkdirSync(hedef);
      for (const p of parcalar) writeFileSync(join(hedef, p), '');
    };
    assert.equal(siralamaDerle(join(k, 'a'), 'linux', derlenen(['LC_COLLATE', 'LC_CTYPE'])), join(k, 'a'));
    assert.equal(siralamaDerle(join(k, 'b'), 'linux', derlenen(['LC_CTYPE'])), null);
    assert.equal(siralamaDerle(join(k, 'e'), 'linux', derlenen(['LC_COLLATE'])), null);
    assert.equal(siralamaDerle(join(k, 'c'), 'linux', () => undefined), null);
    assert.equal(siralamaDerle(join(k, 'd'), 'win32', () => assert.fail('Windows ve macOS kümesi sistem sırasını kullanır')), null);
  } finally {
    rmSync(k, { recursive: true, force: true });
  }
});

test('siralamaDerle (5390): derlenen sıra CI ile aynı, noktalama ikinci sırada kalır', (t) => {
  if (process.platform !== 'linux') return t.skip('yalnız Linux');
  const k = mkdtempSync(join(tmpdir(), 'tmiv2-siralama-'));
  try {
    const yol = siralamaDerle(k);
    if (!yol) return t.skip('localedef ya da locales kaynağı yok');
    const sirala = (env: NodeJS.ProcessEnv): string[] => execFileSync('sort', [], { input: 'orn-liste\norn.10a\n', encoding: 'utf8', env: { PATH: process.env['PATH'] ?? '', ...env } }).trim().split('\n');
    assert.deepEqual(sirala({ LC_ALL: 'C' }), ['orn-liste', 'orn.10a']);
    assert.deepEqual(sirala({ LC_ALL: 'en_US.UTF-8', LOCPATH: yol }), ['orn.10a', 'orn-liste']);
  } finally {
    rmSync(k, { recursive: true, force: true });
  }
});

test('dayanak (3046 a): sonuç dosyasına yazılır ve okunur; dayanılan teslim değişince ya da deneme dayanaksız koştuysa kırmızı', () => {
  const s = { pg: 18, yamalar: ['a'.repeat(64)], gecti: true, dayanak: ['b'.repeat(64)], koruma: true };
  assert.deepEqual(sonucOku(sonucMetni(s, [])), s);
  assert.deepEqual(vtDenetle(s, ['a'.repeat(64)], ['b'.repeat(64)]), []);
  assert.deepEqual(vtDenetle(s, ['a'.repeat(64)], ['c'.repeat(64)]).map((b) => b.etiket), ['vt-dayanak']);
  const dayanaksiz = { pg: 18, yamalar: ['a'.repeat(64)], gecti: true, koruma: true };
  assert.deepEqual(vtDenetle(dayanaksiz, ['a'.repeat(64)], ['b'.repeat(64)]).map((b) => b.etiket), ['vt-dayanak']);
  assert.deepEqual(vtDenetle(dayanaksiz, ['a'.repeat(64)]), []);
  // Dayanılan teslimden yama çıkarıldıysa da yeniden koşulur.
  assert.deepEqual(vtDenetle({ ...s, dayanak: ['b'.repeat(64), 'c'.repeat(64)] }, ['a'.repeat(64)], ['b'.repeat(64)]).map((b) => b.etiket), ['vt-dayanak']);
  assert.ok(!sonucMetni(dayanaksiz, []).includes('dayanak:'), 'dayanaksız teslimde satır yazılmaz');
});

test('dayanakDurumu: bütün yamalar ana dalda ise birleşmiş, hiçbiri değilse birleşmemiş, bir kısmı ise kısmen', () => {
  const ana = new Set(['p1', 'p2']);
  assert.equal(dayanakDurumu([['p1'], ['p2']], ana), 'birlesmis');
  assert.equal(dayanakDurumu([['p3'], ['p4']], ana), 'birlesmemis');
  assert.equal(dayanakDurumu([['p1'], ['p4']], ana), 'kismen');
  // Kimliği çıkarılamayan yama birleşmiş sayılmaz.
  assert.equal(dayanakDurumu([[]], ana), 'birlesmemis');
  assert.equal(dayanakDurumu([], ana), 'birlesmemis');
});

test('patch-id: ana dal birleşen yamanın satırlarını sonradan değiştirse de yama birleşmiş tanınır (ters uygulama tanımaz)', async () => {
  const kok = mkdtempSync(join(tmpdir(), 'core-vt-patchid-'));
  try {
    const git = (...a: string[]) => execFileSync('git', ['-c', 'user.name=deneme', '-c', 'user.email=deneme@example.invalid', ...a], { cwd: kok, encoding: 'utf8' });
    git('init', '-q', '-b', 'main');
    writeFileSync(join(kok, 'a.txt'), 'bir\niki\nuc\n');
    git('add', '-A');
    git('commit', '-q', '-m', 'ilk');
    writeFileSync(join(kok, 'a.txt'), 'bir\nIKI\nuc\n');
    git('commit', '-q', '-am', 'dayanak');
    const yama = git('format-patch', '-1', '--stdout', 'HEAD');
    writeFileSync(join(kok, 'a.txt'), 'bir\nsonra\nuc\n');
    git('commit', '-q', '-am', 'ana dal ayni satiri degistirdi');
    writeFileSync(join(kok, 'dayanak.patch'), yama);
    assert.notEqual(spawnSync('git', ['apply', '--check', '-R', 'dayanak.patch'], { cwd: kok }).status, 0, 'ters uygulama birleşmiş yamayı tanımaz');
    const ana = await anaDalYamaKimlikleri(kok, 'HEAD');
    assert.equal(dayanakDurumu([yamaKimlikleri(yama, kok)], ana), 'birlesmis');
    const birlesmemis = yama.replace('+IKI', '+BASKA');
    assert.equal(dayanakDurumu([yamaKimlikleri(birlesmemis, kok)], ana), 'birlesmemis');
  } finally {
    rmSync(kok, { recursive: true, force: true });
  }
});

test('veritabanisizMi (3221 a): yalnız her dosya istemci/src altındaysa; tanınmayan her yol tam denemeye düşer', () => {
  assert.equal(veritabanisizMi(['istemci/src/moduller/stok/Liste.tsx', 'istemci/src/moduller/stok/Liste.test.tsx', 'istemci/src/ortak/arayuz/tablo.css']), true);
  for (const yol of [
    'ekran-testleri/stok.spec.ts', 'sunucu/moduller/stok/servis.ts', 'sunucu/moduller/stok/servis.test.ts', 'paylasilan/sozlesme/stok.ts',
    'sunucu/gocler/20261113000000_x.sql', 'istemci/vite.config.ts', 'istemci/package.json', 'istemci/index.html', 'package.json', 'package-lock.json',
    'tsconfig.json', 'araclar/teslim-vt.ts', '.github/workflows/kontrol.yml', 'arkon/src/a.ts', 'belgeler/a.md', 'istemci/src/../vite.config.ts', 'istemci/srcx/a.ts',
  ]) {
    assert.equal(veritabanisizMi(['istemci/src/a.tsx', yol]), false, yol);
  }
  // Yeniden adlandırma: yama eski ve yeni yolu birlikte verir; biri dışarıdaysa tam deneme.
  assert.equal(veritabanisizMi(['istemci/src/a.ts', 'paylasilan/a.ts']), false);
  assert.equal(veritabanisizMi([]), false, 'dosyası okunamayan yama kısa yola düşmez');
  // Kısa yolda modülün sunucu testleri plana girmez: veritabanı ister.
  const dosyalar = ['istemci/src/moduller/stok/Liste.tsx'];
  // Sınır denetimi veritabanı istemez; kısa yolda da koşar (4253).
  const sinir = 'eşlik sinir: araclar/sinir-denetimi.ts (istemci/src/moduller/stok/Liste.tsx)';
  assert.deepEqual(testPlani(dosyalar, () => true).map((x) => x.ad), ['test:modul stok (sunucu)', 'test:modul stok (istemci)', sinir]);
  assert.deepEqual(testPlani(dosyalar, () => true, true).map((x) => x.ad), ['test:modul stok (istemci)', sinir]);
});

test('kısa deneme (3221 a): sonuç dosyasına yazılır ve okunur; PostgreSQL sürümü uyarısı verilmez, sha ve sonuç denetimi aynı kalır', () => {
  const s = { pg: null, yamalar: [SHA], gecti: true, kisa: true, koruma: true };
  const metin = sonucMetni(s, ['--vt atlandı: yalnız istemci/src']);
  assert.match(metin, /^kisa: evet$/m);
  assert.deepEqual(sonucOku(metin), s);
  assert.deepEqual(vtDenetle(s, [SHA]), []);
  assert.deepEqual(vtDenetle(s, ['c'.repeat(64)]).map((b) => b.etiket), ['vt']);
  assert.deepEqual(vtDenetle({ ...s, gecti: false }, [SHA]).map((b) => b.duzey), ['kirmizi']);
  assert.ok(!sonucMetni({ pg: 16, yamalar: [SHA], gecti: true }, []).includes('kisa:'), 'tam denemede satır yazılmaz');
});

test('kisaYolKarari (3221 a): modülün sunucu testi istemci kaynağına bakıyorsa tam deneme; bakmıyorsa ve modül dışı istemci dosyasında kısa yol', () => {
  const bakan = (modul: string): string[] => (modul === 'stok' ? ['sunucu/moduller/stok/stok.test.ts'] : []);
  assert.deepEqual(kisaYolKarari(['istemci/src/moduller/arkon/A.tsx', 'istemci/src/moduller/plan/alt/B.test.tsx'], bakan), { kisa: true, neden: null });
  // Modül dışı istemci dosyasının (ortak, kabuk) modül testi yoktur; kısa yol testsiz yeşil demesin diye tam denemeye düşer.
  for (const yol of ['istemci/src/ortak/arayuz/tablo.css', 'istemci/src/App.tsx', 'istemci/src/moduller/Ortak.tsx']) {
    const k = kisaYolKarari(['istemci/src/moduller/arkon/A.tsx', yol], bakan);
    assert.equal(k.kisa, false, yol);
    assert.ok(k.neden?.includes(yol), yol);
  }
  const stok = kisaYolKarari(['istemci/src/moduller/arkon/A.tsx', 'istemci/src/moduller/stok/Liste.tsx'], bakan);
  assert.equal(stok.kisa, false);
  assert.match(stok.neden ?? '', /stok modülünün sunucu testi.*stok\.test\.ts/);
  // İzin listesi dışındaki yamada modüllere hiç bakılmaz, neden yazılmaz: zaten tam denemedir.
  assert.deepEqual(kisaYolKarari(['istemci/src/moduller/stok/Liste.tsx', 'sunucu/moduller/stok/servis.ts'], () => { throw new Error('bakılmamalı'); }), { kisa: false, neden: null });
});

test('istemciyeBakanSunucuTestleri: ana daldaki modül testlerinden istemci kaynak yolu geçenler; test olmayan dosya ve başka modül sayılmaz; git okuyamazsa boş dönmez', () => {
  const depo = mkdtempSync(join(tmpdir(), 'tmiv2-vt-bakan-'));
  try {
    const git = (...a: string[]): string => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@yerel', ...a], { cwd: depo, encoding: 'utf8' });
    git('init', '-q', '-b', 'ana');
    for (const [yol, icerik] of [
      ['sunucu/moduller/stok/stok.test.ts', "readFileSync('istemci/src/moduller/stok/kural.ts');\n"],
      ['sunucu/moduller/stok/servis.ts', "// istemci/src yolu test olmayan dosyada\n"],
      ['sunucu/moduller/stok/baska.test.ts', 'assert.ok(true);\n'],
      ['sunucu/moduller/plan/plan.test.ts', 'assert.ok(true);\n'],
    ] as const) {
      execFileSync('mkdir', ['-p', join(depo, yol, '..')]);
      writeFileSync(join(depo, yol), icerik);
    }
    git('add', '-A');
    git('commit', '-q', '-m', 'ilk');
    assert.deepEqual(istemciyeBakanSunucuTestleri(depo, 'ana', 'stok'), ['sunucu/moduller/stok/stok.test.ts']);
    assert.deepEqual(istemciyeBakanSunucuTestleri(depo, 'ana', 'plan'), []);
    assert.deepEqual(istemciyeBakanSunucuTestleri(depo, 'ana', 'yok-modul'), []);
    assert.equal(istemciyeBakanSunucuTestleri(depo, 'olmayan-dal', 'stok').length, 1, 'okunamayan dal tam denemeye düşürür');
  } finally {
    rmSync(depo, { recursive: true, force: true });
  }
});

test('ekranDilimiMi (5102 D42): yalnız istemci/ ve ekran-testleri/; tanınmayan tek yol ve boş yama tam plana düşer', () => {
  assert.equal(ekranDilimiMi(['istemci/src/moduller/stok/MalKabul.tsx', 'istemci/src/ortak/arayuz/a.css', 'ekran-testleri/mal-kabul-formu.spec.ts']), true);
  for (const yol of ['sunucu/moduller/stok/servis.ts', 'sunucu/moduller/stok/a.test.ts', 'sunucu/gocler/20261113000000_x.sql', 'paylasilan/a.ts', 'arkon/web/a.ts', 'araclar/teslim-vt.ts', 'package.json', 'istemcix/a.ts', 'istemci/../sunucu/a.ts']) {
    assert.equal(ekranDilimiMi(['istemci/src/moduller/stok/MalKabul.tsx', yol]), false, yol);
  }
  assert.equal(ekranDilimiMi([]), false);
});

test('ekraniOkuyanTestler (5102 D42): istemci kaynağını okuyanlar ve onları ithal edenler; ekran klasörünü okuyanlar yalnız oradaki yardımcı değişince; boş liste hatadır', () => {
  const depo = mkdtempSync(join(tmpdir(), 'tmiv2-vt-okuyan-'));
  try {
    assert.throws(() => ekraniOkuyanTestler(depo, []), /bulunamadı/);
    for (const [yol, icerik] of [
      ['sunucu/moduller/stok/stok.test.ts', "import { a } from '../../../istemci/src/moduller/recete-rota/a.ts';\n"],
      ['paylasilan/b.test.ts', "readFileSync(join(kok, 'istemci', 'src', 'b.ts'));\n"],
      ['sunucu/moduller/stok/gecis-ortak.test.ts', "import { k } from '../../../ekran-testleri/benzetim/denetci/k.ts';\nexport const o = k;\n"],
      ['sunucu/moduller/stok/gecis-kol.test.ts', "import { o } from './gecis-ortak.test.ts';\n"],
      ['sunucu/moduller/stok/servis.ts', '// istemci/src test olmayan dosyada\n'],
      ['sunucu/moduller/stok/baska.test.ts', 'assert.ok(true);\n'],
      ['araclar/c.test.ts', "readFileSync('istemci/src/c.ts');\n"],
    ] as const) {
      mkdirSync(join(depo, yol, '..'), { recursive: true });
      writeFileSync(join(depo, yol), icerik);
    }
    const istemci = ['paylasilan/b.test.ts', 'sunucu/moduller/stok/stok.test.ts'];
    assert.deepEqual(ekraniOkuyanTestler(depo, ['istemci/src/moduller/stok/A.tsx', 'ekran-testleri/a.spec.ts']), istemci);
    assert.deepEqual(ekraniOkuyanTestler(depo, ['ekran-testleri/benzetim/denetci/k.ts']),
      ['paylasilan/b.test.ts', 'sunucu/moduller/stok/gecis-kol.test.ts', 'sunucu/moduller/stok/gecis-ortak.test.ts', 'sunucu/moduller/stok/stok.test.ts']);
  } finally {
    rmSync(depo, { recursive: true, force: true });
  }
});

test('ekranDilimiTestleri (5102 D42): değişen, değişen yardımcıyı ithal eden ve modüle bağlı ekran testleri; toplam 8\'i aşınca bağlılar, yine aşarsa ithal edenler adıyla CI\'ya kalır', () => {
  const t = (ad: string): string => `ekran-testleri/${ad}.spec.ts`;
  const kaynaklar = new Map<string, string>([
    ['ekran-testleri/ortak.ts', ''], ['ekran-testleri/kayit.veri.ts', "import { x } from './ortak.ts';"],
    ['ekran-testleri/benzetim/a.ts', "import { x } from '../ortak.ts';"],
    [t('a'), "import { v } from './kayit.veri.ts';"], [t('b'), "import { test } from './b-ortak.ts';"],
    ...Array.from({ length: 9 }, (_, i): [string, string] => [t(`c${String(i)}`), "import { test } from './ortak.ts';"]),
  ]);
  const bagli = (n: number): string[] => Array.from({ length: n }, (_, i) => t(`c${String(i)}`));
  assert.deepEqual(ekranDilimiTestleri([t('b')], kaynaklar, [t('b'), ...bagli(7)]), { kosan: [t('b'), ...bagli(7)], kalan: [] });
  assert.deepEqual(ekranDilimiTestleri([t('b')], kaynaklar, [t('b'), ...bagli(8)]), { kosan: [t('b')], kalan: bagli(8) });
  assert.deepEqual(ekranDilimiTestleri(['ekran-testleri/kayit.veri.ts'], kaynaklar, []), { kosan: [t('a')], kalan: [] });
  // ortak.ts'i dolaylı ithal edenler de sayılır: 10 test sınırı aşar, değişen test yoksa hiçbiri koşmaz ama adları yazılır.
  assert.deepEqual(ekranDilimiTestleri(['ekran-testleri/ortak.ts'], kaynaklar, []), { kosan: [], kalan: [t('a'), ...bagli(9)] });
  assert.deepEqual(ekranDilimiTestleri(['ekran-testleri/ortak.ts', t('b'), t('silinen')], kaynaklar, []), { kosan: [t('b')], kalan: [t('a'), ...bagli(9)] });
  assert.deepEqual(ekranDilimiTestleri(['istemci/src/moduller/stok/a.tsx'], kaynaklar, []), { kosan: [], kalan: [] });
});

test('okuyanTestAdimi (5102 D42): dosyalar tek node --test adımıdır, modül adımı sayılmaz; liste boşsa adım yok (dosyasız node --test bütün depoyu koşar)', () => {
  assert.deepEqual(okuyanTestAdimi([]), []);
  const [adim] = okuyanTestAdimi(['paylasilan/b.test.ts', 'sunucu/moduller/stok/stok.test.ts']);
  assert.equal(adim?.ad, 'ekranı okuyan sunucu testleri (2 dosya)');
  assert.deepEqual(adim?.argv.slice(-3), ['--test', 'paylasilan/b.test.ts', 'sunucu/moduller/stok/stok.test.ts']);
  assert.equal(araAdimiMi(adim?.argv ?? []), false);
  assert.ok(ekraniOkuyanTestler(process.cwd(), []).includes('sunucu/moduller/stok/stok.test.ts'), 'depodaki gerçek liste');
});

test('kararDosyalari (3221 a): dayanılan teslimlerin dosyaları da karara girer; istemci teslimi sunucuya dokunan teslimin üstündeyse kısa yol yok', () => {
  const yama = (ad: string, dosyalar: string[]) => ({ ad, sha256: 'a'.repeat(64), dosyalar });
  const istemci = [yama('0001.patch', ['istemci/src/moduller/arkon/A.tsx'])];
  assert.deepEqual(kararDosyalari({ yamalar: istemci }), ['istemci/src/moduller/arkon/A.tsx']);
  const zincirli = kararDosyalari({ yamalar: istemci, dayanaklar: [{ ad: '3155', klasor: '/x/3155', yamalar: [yama('0001.patch', ['sunucu/moduller/arkon/servis.ts', 'istemci/src/moduller/arkon/A.tsx'])] }] });
  assert.deepEqual(zincirli, ['sunucu/moduller/arkon/servis.ts', 'istemci/src/moduller/arkon/A.tsx']);
  assert.equal(kisaYolKarari(zincirli, () => []).kisa, false);
  assert.equal(kisaYolKarari(kararDosyalari({ yamalar: istemci, dayanaklar: [{ ad: '3155', klasor: '/x/3155', yamalar: istemci }] }), () => []).kisa, true);
});

test('yakalanmamisOzetleri: vitest "Errors N error" özeti; sıfır ya da test sayısı satırı sayılmaz', () => {
  const cikti = ' Test Files  1 passed (1)\n      Tests  2 passed (2)\n     Errors  1 error\n   Start at  17:58:14\n';
  assert.deepEqual(yakalanmamisOzetleri(cikti), ['Errors 1 error']);
  assert.deepEqual(yakalanmamisOzetleri(' Test Files  1 passed (1)\n      Tests  2 passed (2)\n'), []);
  assert.deepEqual(yakalanmamisOzetleri('     Errors  3 errors\n'), ['Errors 3 errors']);
});

test('node testine eşzamanlılık eklenir; komutun kendi değeri ve test olmayan komut değişmez (4671)', () => {
  assert.deepEqual(eszamanliEkle(['node', '--import', 'x', '--test', 'a.test.ts']), ['node', '--import', 'x', '--test', `--test-concurrency=${String(VT_ESZAMANLI)}`, 'a.test.ts']);
  assert.deepEqual(eszamanliEkle(['node', '--test', '--test-concurrency=2', 'a']), ['node', '--test', '--test-concurrency=2', 'a']);
  assert.deepEqual(eszamanliEkle(['vitest', 'run']), ['vitest', 'run']);
});

test('deneme ortamı şablon kurucusunu verir; dışarıdaki TMIV2_ değeri sızmaz (4671)', () => {
  const o = denemeOrtami(5432, { TMIV2_TEST_SABLON_KULLANICI: 'yazarin', PATH: '/bin' });
  assert.equal(o['TMIV2_TEST_SABLON_KULLANICI'], 'tmiv2_test_kurucu');
  assert.equal(o['TMIV2_TEST_SABLON_PAROLA'], 'tmiv2-kurucu');
});

test('doluKapilar (5393): yalnız dinlenen kapı doludur; kapanınca boşalır', async () => {
  const s = createServer();
  await new Promise<void>((coz) => { s.listen(0, '127.0.0.1', coz); });
  const kapi = (s.address() as AddressInfo).port;
  assert.deepEqual(await doluKapilar([kapi]), [kapi]);
  await new Promise((coz) => { s.close(coz); });
  assert.deepEqual(await doluKapilar([kapi]), []);
});

test('sureKarari: düşen yoksa yarım; bu denemede düşen dosya ya da kırmızı adım varsa kırmızı (5553 K2, K5, K6)', (t) => {
  const k = mkdtempSync(join(tmpdir(), 'tmiv2-sure-'));
  t.after(() => rmSync(k, { recursive: true, force: true }));
  const an = (dk: number): string => new Date(Date.now() - dk * 60_000).toISOString(); // saat-serbest: kaydın yaşı
  const satir = (dosya: string, baslangic: string, gecti = true): string => araMetni({ anahtar: 'k=1', taban: 'uc', baslangic, zaman: an(1), dosya, gecti, gruplar: [] });
  const [eski, yeni] = [an(90), an(30)];
  const kur = (metin: string): NonNullable<Parameters<typeof sureKarari>[0]> => {
    writeFileSync(join(k, 'VT-ARA.tsv'), satir('a', eski));
    const { kayit } = araAc(k, 'k=1', 'uc', yeni, Date.now(), Date.now());
    writeFileSync(kayit.yol, metin, { flag: 'a' });
    return kayit;
  };
  assert.deepEqual(sureKarari(kur(satir('b', yeni)), true, ['a', 'b', 'c', 'd']), { biten: 2, kalan: 2, yeni: 1 });
  assert.deepEqual(sureKarari(kur(''), true, ['a', 'b']), { biten: 1, kalan: 1, yeni: 0 });
  assert.deepEqual(sureKarari(kur(satir('b', yeni) + satir('c', yeni, false)), true, ['a', 'b', 'c']), { dusen: ['c'] });
  assert.deepEqual(sureKarari(kur(satir('b', yeni)), false, ['a', 'b']), { dusen: [] });
  assert.deepEqual(sureKarari(null, true, []), { biten: 0, kalan: 0, yeni: 0 });
});

test('yarimSonucu: yarım 3 ile çıkar ve aynı tabanla sürdürür; ilerlemeyen parça 1 ile çıkar, sürdürme önermez (5553 K9)', () => {
  const y = { biten: 7, kalan: 3, yeni: 2, adim: 'test:modul stok (sunucu)', taban: 'abc' };
  const yarim = yarimSonucu(y, '/k', 100);
  assert.equal(yarim.kod, 3);
  assert.match(yarim.metin, /^YARIM: 7 .* 3 dosya kaldı/);
  assert.match(yarim.metin, /--vt --sure 100 \/k --taban-dal abc$/);
  const bitmez = yarimSonucu({ ...y, yeni: 0 }, '/k', 100);
  assert.equal(bitmez.kod, 1);
  assert.match(bitmez.metin, /^BİTMEZ/);
  assert.doesNotMatch(yarim.metin + bitmez.metin, /GEÇTİ/);
});

test('biten deneme kenara alınan eski belgeyi siler (5553 K12, K14)', (t) => {
  const k = mkdtempSync(join(tmpdir(), 'tmiv2-sure-'));
  t.after(() => rmSync(k, { recursive: true, force: true }));
  writeFileSync(join(k, ESKI_SONUC_DOSYASI), 'eski');
  sonucuKaydet(k, { pg: 18, yamalar: [SHA], gecti: true }, []);
  assert.equal(existsSync(join(k, ESKI_SONUC_DOSYASI)), false);
  assert.equal(existsSync(join(k, SONUC_DOSYASI)), true);
});

test('klondaKalanlariDurdur: klonda çalışan süreç ve torunu durur, dışarıdaki süreç kalır (5553 K13)', { skip: process.platform !== 'linux' }, async (t) => {
  const kok = mkdtempSync(join(tmpdir(), 'tmiv2-sure-'));
  const [ic, dis] = [join(kok, 'agac'), join(kok, 'agac-baska')];
  for (const y of [ic, dis]) mkdirSync(y);
  const uyu = 'setInterval(() => {}, 1000);';
  const torunlu = `require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(uyu)}], { detached: true, stdio: 'ignore' }).once('spawn', () => process.stdout.write('hazir')); ${uyu}`;
  const icerde = spawn(process.execPath, ['-e', torunlu], { cwd: ic, stdio: ['ignore', 'pipe', 'ignore'] });
  const disarda = spawn(process.execPath, ['-e', uyu], { cwd: dis, stdio: 'ignore' });
  t.after(() => { icerde.kill('SIGKILL'); disarda.kill('SIGKILL'); rmSync(kok, { recursive: true, force: true }); });
  await new Promise((r) => icerde.stdout.once('data', r));
  assert.equal(await klondaKalanlariDurdur(ic), 2);
  assert.equal(await klondaKalanlariDurdur(ic), 0);
  assert.equal(disarda.exitCode ?? disarda.signalCode, null);
});

// Yama uygulanmadan ve deneme kurulamadan dönen iki yol da belgeye satırı yazar; kilit her yolda bırakılır.
test('vtDenemesi (D37): yanında başlayan test sayılır, süren başka deneme iki tarafa da yazılır, tek başına deneme "yok" yazar', async (t) => {
  const kok = mkdtempSync(join(tmpdir(), 'tmiv2-yaninda-'));
  t.after(() => { rmSync(kok, { recursive: true, force: true }); });
  const [depo, klasor, oteki, kilitKlasoru] = ['depo', 'teslim', 'oteki', 'kilit'].map((a) => join(kok, a)) as [string, string, string, string];
  for (const k of [depo, klasor, oteki, kilitKlasoru]) mkdirSync(k);
  const git = (...a: string[]) => execFileSync('git', ['-c', 'user.name=deneme', '-c', 'user.email=deneme@yerel', ...a], { cwd: depo, stdio: 'pipe' });
  git('init', '-q', '-b', 'ana');
  git('commit', '-q', '--allow-empty', '-m', 'ilk');
  writeFileSync(join(klasor, 'a.patch'), 'yama değil\n');
  const kos = async (dal = 'ana') => (await vtDenemesi({ kok: depo, klasor, dal, yamalar: [{ ad: 'a.patch', sha256: 'x', dosyalar: ['sunucu/a.ts'] }], kilitKlasoru })).satirlar;
  const son = (l: readonly string[]): string => l.filter((s) => s.startsWith('Yanında test koştu')).map((s) => s.split(' (')[0]).join('|');

  // Kesilen eski denemeden kalan satır baştan başlayan denemenin değildir.
  writeFileSync(join(klasor, YANINDA_DOSYASI), '2020-01-01T00:00:00.000Z\ttest:modul eski\n');
  const tek = await kos();
  assert.match(tek.join('\n'), /üstüne uygulanmadı/);
  assert.equal(son(tek), 'Yanında test koştu: yok');
  assert.deepEqual([existsSync(join(klasor, YANINDA_DOSYASI)), existsSync(join(kilitKlasoru, `${String(process.pid)}.json`))], [false, false]);

  const suren = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
  t.after(() => { suren.kill('SIGKILL'); });
  writeFileSync(join(kilitKlasoru, 'suren.json'), JSON.stringify({ pid: suren.pid, damga: surecDamgasi(suren.pid!), baslangic: '2020-01-01T00:00:00.000Z', klasor: oteki }));
  const iki = await kos('olmayan-dal');
  assert.match(iki.join('\n'), /KIRMIZI deneme kurulamadı/);
  assert.equal(son(iki), 'Yanında test koştu: 1 kez');
  assert.match(readFileSync(join(oteki, YANINDA_DOSYASI), 'utf8'), /\t--vt teslim\n$/);
  assert.equal(existsSync(join(kilitKlasoru, `${String(process.pid)}.json`)), false);

  // Kilit klasörü yazılamıyorsa sayı bilinmez; deneme bu yüzden düşmez.
  rmSync(kilitKlasoru, { recursive: true });
  writeFileSync(kilitKlasoru, '');
  assert.equal(son(await kos()), 'Yanında test koştu: bilinmiyor');
});

test('sonucOku (D37): "Yanında test koştu" satırı olan ve olmayan belge aynı okunur', () => {
  const s = { pg: 18, yamalar: ['abc'], gecti: true };
  assert.deepEqual(sonucOku(sonucMetni(s, ['GEÇTİ   x', 'Yanında test koştu: 2 kez'])), sonucOku(sonucMetni(s, ['GEÇTİ   x'])));
});

test('vtDenemesi (D42): ekran dilimi satırı düz denemede, --tam ve sunucuya dokunan dayanakla yok; kısa yolda "sunucu testi koşmaz"', async (t) => {
  const kok = mkdtempSync(join(tmpdir(), 'tmiv2-d42-'));
  t.after(() => { rmSync(kok, { recursive: true, force: true }); });
  const [depo, klasor, kilitKlasoru] = ['depo', 'teslim', 'kilit'].map((a) => join(kok, a)) as [string, string, string];
  for (const k of [depo, klasor, kilitKlasoru]) mkdirSync(k);
  const git = (...a: string[]) => execFileSync('git', ['-c', 'user.name=deneme', '-c', 'user.email=deneme@yerel', ...a], { cwd: depo, stdio: 'pipe' });
  git('init', '-q', '-b', 'ana');
  git('commit', '-q', '--allow-empty', '-m', 'ilk');
  writeFileSync(join(klasor, 'a.patch'), 'yama değil\n');
  const kos = async (dosya: string, ek: { tam?: boolean; dayanaklar?: { ad: string; klasor: string; yamalar: { ad: string; sha256: string; dosyalar: string[] }[] }[] } = {}) =>
    (await vtDenemesi({ kok: depo, klasor, dal: 'ana', yamalar: [{ ad: 'a.patch', sha256: 'x', dosyalar: [dosya] }], kilitKlasoru, ...ek })).satirlar.find((s) => s.startsWith('Yalnız ekran dilimi')) ?? null;
  const [ekran, modul] = ['ekran-testleri/a.spec.ts', 'istemci/src/moduller/takvim/A.tsx'];
  assert.match(await kos(ekran) ?? '', /yalnız ekran kaynağını okuyanlar koşar/);
  assert.match(await kos(modul) ?? '', /: sunucu testi koşmaz \(CI'da koşar\)/);
  assert.equal(await kos(ekran, { tam: true }), null);
  assert.equal(await kos(ekran, { dayanaklar: [{ ad: 'alt', klasor, yamalar: [{ ad: 'a.patch', sha256: 'y', dosyalar: ['sunucu/moduller/stok/servis.ts'] }] }] }), null);
});

// ---- 5102 (D41): --bulut ----
const [T1, T2] = ['sunucu/moduller/stok/a.test.ts', 'sunucu/moduller/stok/b.test.ts'];
const stokPlani = [{ ad: 'test:modul stok (sunucu)', argv: ['node', '--test', 'sunucu/moduller/stok/**/*.test.ts'] }];
const gunluk = (planli: readonly string[], biten: readonly string[], ek = ''): string =>
  [...planli.map((d) => `2026-12-30T10:00:00.1234567Z PLAN: ${d}`), ...biten.map((d) => `2026-12-30T10:01:00.1234567Z \u001b[32mbitti: ${d} (12 sn)\u001b[39m`), ek].join('\r\n');
const is = (planli: readonly string[], biten: readonly string[], yesil = true, ad = 'sunucu (1)'): BulutIsi => ({ ad, basladi: true, yesil, yarida: false, kayit: parcaGunlugu(gunluk(planli, biten)) });
const IPTAL = '2026-12-30T10:03:00Z ##[error]The operation was canceled.';
const yarida = (planli: readonly string[], biten: readonly string[], ek = '', son = IPTAL): BulutIsi => ({ ...is(planli, biten, false), yarida: true, kayit: parcaGunlugu(gunluk(planli, biten, `${ek}\n${son}`)) });
const beklenen = { kart: '5102', dal: 'claude/dilim', taban: 't'.repeat(40), agac: 'agac1', liste: [T1, T2], testKaynaklari: new Map([[T1, "import { x } from './ortak.test-yardimci.ts';"], [T2, '']]) };
const kosu = (ek: Partial<BulutKosusu> = {}): BulutKosusu => ({ id: 1, url: 'u1', akis: BULUT_AKISI, olay: 'workflow_dispatch', durum: 'completed', sonuc: 'success', deneme: 1, dal: 'claude/dilim', commit: 'c1', agac: 'agac1', baslik: kosuBasligi('5102', 't'.repeat(40)), acilis: '2026-12-30T10:00:00Z', bitis: '2026-12-30T10:20:00Z', ...ek });
const kaynak = (ek: { kosu?: BulutKosusu; isler?: BulutIsi[]; eski?: BulutKosusu[]; eskiIsler?: BulutIsi[]; degisen?: string[] } = {}): BulutKaynagi => ({
  kosu: () => ek.kosu ?? kosu(),
  gecmis: () => [ek.kosu ?? kosu(), ...(ek.eski ?? [])],
  isler: (id) => (id === 1 ? ek.isler ?? [is([T1], [T1]), is([T2], [T2], true, 'sunucu (2)')] : ek.eskiIsler ?? []),
  degisenler: () => ek.degisen ?? [],
});

test('--bulut: yalnız stok sunucu testi koşturan, koşuyu yöneten dosyaya dokunmayan dilim', () => {
  const g = { dosyalar: ['sunucu/moduller/stok/kurallar.ts'], plan: stokPlani, kart: '5102', dal: 'claude/dilim' };
  assert.equal(bulutRetNedeni(g), null);
  for (const f of ['.github/workflows/yazar-testi.yml', 'araclar/goc-riski.ts', 'sunucu/cekirdek/test-vt.ts', 'package.json', 'package-lock.json']) {
    assert.match(bulutRetNedeni({ ...g, dosyalar: [...g.dosyalar, f] }) ?? '', /koşuyu yöneten/, f);
  }
  assert.match(bulutRetNedeni({ ...g, plan: [] }) ?? '', /stok/);
  assert.match(bulutRetNedeni({ ...g, kart: null }) ?? '', /kart/);
  assert.match(bulutRetNedeni({ ...g, dal: null }) ?? '', /dal/);
});

test('bulutListesi: yalnız sunucu adımlarının dosyaları, bir kez; günlük renk, saat ve satır sonuyla okunur', () => {
  const plan = [...stokPlani, { ad: 'eş', argv: ['node', '--import', './x.ts', '--test', '--test-reporter=tap', T1] }, { ad: 'css', argv: ['node', 'stylelint', 'x.css'] }];
  assert.deepEqual(bulutListesi(plan, (d) => (d.includes('*') ? [T2, T1] : [d])), [T1, T2]);
  assert.deepEqual(parcaGunlugu(gunluk([T1, T2], [T1], '2026-12-30T10:02:00Z ﹣ ağır (lot) (0.88ms) # SKIP')), { planli: [T1, T2], biten: [T1], atlanan: ['ağır (lot)'], temizIptal: false });
  assert.deepEqual(parcaGunlugu(`DÜŞTÜ: ${T1} (4 sn)`).biten, []);
});

test('parcaHatalari: eksik, çift, liste dışı ve atlanan test; boş liste geçmez', () => {
  const p = (biten: string[], atlanan: string[] = []) => ({ planli: [], biten, atlanan, temizIptal: false });
  assert.deepEqual(parcaHatalari([T1, T2], [p([T1]), p([T2])]), []);
  assert.deepEqual(parcaHatalari([T1, T2], [p([T1]), p([T1, 'z.test.ts'], ['ağır'])]), [`bitmedi: ${T2}`, `2 kez koştu: ${T1}`, 'listede yok: z.test.ts', 'atlandı: ağır']);
  assert.deepEqual(parcaHatalari([], []), ['liste boş']);
});

test('bulutKaniti: yalnız bu dilimin, bu tabanın, ilk denemesi yeşil koşusu geçer', () => {
  const temiz = bulutKaniti(kaynak(), 1, beklenen);
  assert.deepEqual(temiz.hatalar, []);
  assert.match(temiz.satirlar.join('\n'), /u1 · ağaç agac1 · 2 dosya · istekten sonuca 20 dk/);
  const bozuk: [Partial<BulutKosusu>, RegExp][] = [
    [{ akis: '.github/workflows/kontrol.yml' }, /başka iş akışı/], [{ olay: 'push' }, /başka olay/], [{ baslik: kosuBasligi('5103', 't'.repeat(40)) }, /kart ya da taban/],
    [{ baslik: kosuBasligi('5102', 'e'.repeat(40)) }, /kart ya da taban/], [{ dal: 'claude/baska' }, /dal farklı/], [{ agac: 'agac2' }, /yamayla aynı değil/],
    [{ deneme: 2 }, /ilk deneme/], [{ sonuc: 'failure' }, /yeşil bitmemiş/], [{ sonuc: null }, /yeşil bitmemiş/],
  ];
  for (const [ek, beklenti] of bozuk) assert.match(bulutKaniti(kaynak({ kosu: kosu(ek) }), 1, beklenen).hatalar.join('\n'), beklenti);
  assert.match(bulutKaniti(kaynak({ isler: [is([T1, T2], [T1])] }), 1, beklenen).hatalar.join('\n'), /bitmedi/);
  assert.throws(() => bulutKaniti(kaynak({ kosu: kosu({ durum: 'in_progress', sonuc: null }) }), 1, beklenen), Okunamadi);
});

test('bulutKaniti: önceki kırmızı, düşen dosyayı açıklayan değişiklik yoksa kanıtı düşürür; her durumda adıyla yazılır', () => {
  const eski = [kosu({ id: 2, url: 'u2', sonuc: 'failure', agac: 'agac0', commit: 'c0' })];
  const eskiIsler = [is([T1, T2], [T2], false)];
  const kos = (degisen: string[], ek: Partial<BulutKosusu> = {}, isler = eskiIsler) => bulutKaniti(kaynak({ eski: [{ ...eski[0]!, ...ek }], eskiIsler: isler, degisen }), 1, beklenen);
  for (const degisen of [[], [T2], ['belgeler/x.md']]) assert.match(kos(degisen).hatalar.join(), /a\.test\.ts önce düştü \(u2\)/, degisen.join());
  for (const degisen of [[T1], ['sunucu/moduller/stok/ortak.test-yardimci.ts'], ['sunucu/moduller/stok/kurallar.ts']]) {
    assert.deepEqual(kos(degisen).hatalar, []);
    assert.match(kos(degisen).satirlar.join('\n'), /Önce kırmızıydı: sunucu\/moduller\/stok\/a\.test\.ts \(u2\)/);
  }
  // Testi hiç başlamayan koşu sayılmaz ama yazılır; süren koşu yazılır.
  const makine = kos([], {}, [{ ad: 'sunucu (1)', basladi: false, yesil: false, yarida: false, kayit: null }]);
  assert.deepEqual([makine.hatalar, makine.satirlar.at(-1)], [[], 'Testi başlamadan düşen koşu, sayılmadı: u2']);
  assert.match(kos([], { durum: 'queued', sonuc: null }).satirlar.join('\n'), /Süren başka koşu: u2/);
  // Yeniden koşularak yeşile dönen eski koşunun kırmızısı da görünür.
  assert.equal(kos([], { sonuc: 'success', deneme: 2 }).hatalar.length, 1);
  assert.throws(() => kos([], {}, [{ ad: 'sunucu (1)', basladi: true, yesil: false, yarida: false, kayit: parcaGunlugu('') }]), Okunamadi);
});

test('bulutKaniti: elle iptal edilen koşuda sonucu yazılmamış dosya düşmüş sayılmaz, adıyla yazılır; kırmızı görülen, süresi dolan ve kırmızı biten koşu düşmedir', () => {
  const kos = (isler: BulutIsi[], sonuc = 'cancelled') => bulutKaniti(kaynak({ eski: [kosu({ id: 2, url: 'u2', sonuc })], eskiIsler: isler }), 1, beklenen);
  const bilinmeyen = kos([yarida([T1, T2], [T2])]);
  assert.deepEqual([bilinmeyen.hatalar, bilinmeyen.satirlar.at(-1)], [[], `İptal edilen koşu, sonucu bilinmeyen 1 dosya (u2): ${T1}`]);
  assert.doesNotMatch(bilinmeyen.satirlar.join('\n'), /Önce kırmızıydı/);
  // Düşeni görüp koşuyu iptal etmek: dosya düşmüş olsun, dosyanın içindeki tek deneme düşmüş olsun, silinmez.
  for (const ek of [`2026-12-30T10:02:00Z \u001b[31mDÜŞTÜ: ${T1} (4 sn)\u001b[39m`, '2026-12-30T10:02:00.1Z   \u001b[31m✖ lot payı (82477.946103ms)\u001b[39m', '2026-12-30T10:02:00Z ##[error]lot payı']) {
    assert.deepEqual(kos([yarida([T1, T2], [T2], ek)]).hatalar.length, 1, ek);
  }
  // İptal satırı yoksa günlük yarıda kesiktir: kırmızısı kesilen yerde olabilir.
  assert.equal(kos([yarida([T1, T2], [T2], '', '')]).hatalar.length, 1);
  assert.equal(kos([is([T1, T2], [T2], false)]).hatalar.length, 1);
  const cok = Array.from({ length: 7 }, (_, n) => `sunucu/moduller/stok/c${String(n)}.test.ts`);
  assert.match(kos([yarida(cok, [])]).satirlar.at(-1) ?? '', /bilinmeyen 7 dosya \(u2\): \S+c0\.test\.ts, .*c4\.test\.ts …; tamamı koşunun günlüğünde/);
  assert.equal(kos([yarida([T1, T2], [T2])], 'failure').hatalar.length, 1);
  // Bir parçanın kırmızısı ötekilerin bilinmeyenini düşmüş yapmaz.
  assert.deepEqual(kirmiziKalanlar([is([T1], [], false), yarida([T2], [])], true), { dusen: [T1], bilinmeyen: [T2] });
});

test('parcaYaridaMi: iş sınırına varan, düşen ve süresi okunamayan iş yarıda sayılmaz', () => {
  const i = (dk: number, ek: object = {}) => parcaYaridaMi({ sonuc: 'cancelled', adimSonucu: 'cancelled', acilis: '2026-12-31T10:00:00Z', bitis: new Date(Date.parse('2026-12-31T10:00:00Z') + dk * 60_000).toISOString(), ...ek });
  assert.deepEqual([i(7), i(34), i(35), i(40), i(41)], [true, true, false, false, false]);
  assert.deepEqual([i(7, { sonuc: 'failure' }), i(7, { adimSonucu: 'failure' }), i(7, { adimSonucu: 'success' }), i(7, { bitis: null }), i(7, { acilis: null }), i(-1)], [false, false, false, false, false, false]);
});

test('dususAciklanir, kirmiziKalanlar, yalinIcerik: yorum değişikliği değişiklik sayılmaz', () => {
  assert.equal(yalinIcerik('a.ts', 'const a = 1; // eski\n/* x */\n'), yalinIcerik('a.ts', '// yeni\nconst  a = 1;'));
  assert.equal(yalinIcerik('g.sql', 'SELECT 1; -- eski'), yalinIcerik('g.sql', 'SELECT 1;'));
  assert.notEqual(yalinIcerik('a.ts', 'const a = 1;'), yalinIcerik('a.ts', 'const a = 2;'));
  assert.equal(dususAciklanir(T1, ['sunucu/moduller/satis/x.test.ts'], beklenen.testKaynaklari), false);
  assert.equal(dususAciklanir(T1, ['sunucu/gocler/0001.sql'], beklenen.testKaynaklari), true);
  assert.deepEqual(kirmiziKalanlar([is([T1], [T1]), is([T2], [], false)], false), { dusen: [T2], bilinmeyen: [] });
  assert.equal(kirmiziKalanlar([], true), null);
});

test('yazar-testi.yml: aracın aradığı adlar ve sıra ayarı yerinde', () => {
  const y = readFileSync(join(import.meta.dirname, '..', BULUT_AKISI), 'utf8').replaceAll('\r\n', '\n');
  assert.ok(y.includes(`run-name: ${kosuBasligi('${{ inputs.kart }}', '${{ inputs.taban }}')}\n`));
  assert.ok(y.includes(`- name: ${BULUT_TEST_ADIMI}\n`));
  assert.match(y, /^ {2}sunucu:$/m);
  // İki sıra: koşu numarası art arda gelen istekleri dönüşümlü dağıtır; ikisi birlikte 16 makineyi geçmez.
  const sira = /^concurrency:\n {2}group: yazar-testi\$\{\{ \((.+)\) && '-2' \|\| '' \}\}\n {2}queue: max\n {2}cancel-in-progress: false$/m.exec(y)?.[1] ?? '';
  const ikinci = sira.split(' || ').map((x) => /^endsWith\(github\.run_number, '(\d)'\)$/.exec(x)?.[1] ?? x);
  assert.deepEqual(ikinci, ['1', '3', '5', '7', '9']);
  assert.ok(y.includes(`max-parallel: ${String(BULUT_PARCA)}\n`));
  assert.ok(BULUT_PARCA * 2 <= 16);
  assert.match(y, new RegExp(`^ {2}sunucu:\\n(?: {4}.*\\n)*? {4}timeout-minutes: ${String(BULUT_IS_SINIRI_DK)}$`, 'm'));
  assert.doesNotMatch(y, /continue-on-error|contents: write/);
  // Ortam kontrol.yml'dekiyle aynı: eksik bir değişken bütün testleri düşürür.
  const ortam = (m: string): string[] => (/^env:\n((?: {2}.*\n|\n)+)/m.exec(m)?.[1] ?? '').split('\n').filter((x) => /^ {2}\w/.test(x));
  const asil = ortam(readFileSync(join(import.meta.dirname, '../.github/workflows/kontrol.yml'), 'utf8').replaceAll('\r\n', '\n'));
  assert.ok(asil.length > 10);
  assert.deepEqual(ortam(y), asil);
});

test('bulut-plan: listeyi parçalara böler, stok değişmeyen dalı reddeder', (t) => {
  const kok = mkdtempSync(join(tmpdir(), 'tmiv2-bulut-'));
  t.after(() => { rmSync(kok, { recursive: true, force: true }); });
  const git = (...a: string[]) => execFileSync('git', ['-c', 'user.name=deneme', '-c', 'user.email=deneme@yerel', ...a], { cwd: kok, encoding: 'utf8', stdio: 'pipe' }).trim();
  git('init', '-q', '-b', 'ana');
  mkdirSync(join(kok, 'sunucu/moduller/stok'), { recursive: true });
  for (const f of [T1, T2]) writeFileSync(join(kok, f), '');
  git('add', '.'); git('commit', '-q', '-m', 'ilk');
  const taban = git('rev-parse', 'HEAD');
  const kos = (uc = taban) => spawnSync(process.execPath, [join(import.meta.dirname, 'teslim-vt.ts'), 'bulut-plan', uc, 'plan'], { cwd: kok, encoding: 'utf8' });
  assert.notEqual(kos().status, 0);
  writeFileSync(join(kok, 'sunucu/moduller/stok/kurallar.ts'), 'export const a = 1;\n');
  git('add', '.'); git('commit', '-q', '-m', 'dilim');
  const plan = kos();
  assert.equal(plan.status, 0, plan.stderr);
  assert.equal(plan.stdout.trim(), 'matris=[1,2]');
  const kosan = (parca = [1, 2]) => parca.flatMap((n) => readFileSync(join(kok, `plan/sunucu-${String(n)}.txt`), 'utf8').trim().split('\n')).sort();
  assert.deepEqual(kosan(), [T1, T2]);
  // Köke eklenen ortak test, adı hiçbir yere yazılmadan plana girer; alt klasördeki girmez (5102 D41).
  mkdirSync(join(kok, 'sunucu/cekirdek'));
  for (const f of ['sunucu/yeni.test.ts', 'sunucu/cekirdek/b.test.ts']) writeFileSync(join(kok, f), '');
  git('add', '.'); git('commit', '-q', '-m', 'kök testleri');
  const kokTabani = git('rev-parse', 'HEAD');
  writeFileSync(join(kok, 'sunucu/moduller/stok/kurallar.ts'), 'export const a = 2;\n');
  git('add', '.'); git('commit', '-q', '-m', 'ikinci dilim');
  assert.equal(kos(kokTabani).status, 0);
  assert.deepEqual(kosan([1, 2, 3]), [T1, T2, 'sunucu/yeni.test.ts'].sort());
});

test('bulutBekle: ardışık dört okunamayan cevap yutulur, beşincisi ve dolan süre "okunamadı"dır', async () => {
  const kur = (cevaplar: string[]) => ({ kosu: () => { const c = cevaplar.shift() ?? 'hata'; if (c === 'hata') throw new Okunamadi('502'); return kosu({ durum: c }); } });
  const bekle = async (): Promise<void> => { await Promise.resolve(); };
  const dort = ['hata', 'hata', 'hata', 'hata'];
  await bulutBekle(kur([...dort, 'queued', ...dort, 'completed']), 1, undefined, bekle);
  await assert.rejects(bulutBekle(kur([...dort, 'hata', 'completed']), 1, undefined, bekle), /502/);
  await assert.rejects(bulutBekle(kur(['in_progress', 'completed']), 1, Date.now() - 1, bekle), /süresi doldu/);
  await assert.rejects(bulutBekle({ kosu: () => { throw new TypeError('başka'); } }, 1, undefined, bekle), TypeError);
});

test('vtDenemesi --bulut: kırmızı kanıt denemeyi düşürür, yanlış koşu ve eski iş akışı baştan reddedilir, sunucu testi yerelde koşmaz', async (t) => {
  const kok = mkdtempSync(join(tmpdir(), 'tmiv2-bulutvt-'));
  t.after(() => { rmSync(kok, { recursive: true, force: true }); });
  const [depo, klasor, kilitKlasoru] = ['depo', 'teslim', 'kilit'].map((a) => join(kok, a)) as [string, string, string];
  for (const k of [depo, klasor, kilitKlasoru]) mkdirSync(k);
  const git = (...a: string[]) => execFileSync('git', ['-c', 'user.name=deneme', '-c', 'user.email=deneme@yerel', ...a], { cwd: depo, encoding: 'utf8', stdio: 'pipe' }).trim();
  const EKRAN = 'istemci/src/moduller/stok/A.tsx';
  // Sunucu testi yerelde koşsaydı düşerdi. Yalnız ekran dosyası silinir: küme, istemci testi ve tip denetimi gerekmez.
  const dosyalar = { 'package.json': '{}', 'araclar/koruma-denetimi.ts': '', [BULUT_AKISI]: 'yeni', [T1]: 'throw new Error();', [EKRAN]: 'x', 'istemci/kalan.txt': '', '.gitignore': 'node_modules\n' };
  git('init', '-q', '-b', 'ana');
  mkdirSync(join(depo, 'node_modules'));
  for (const [f, m] of Object.entries(dosyalar)) { mkdirSync(join(depo, f, '..'), { recursive: true }); writeFileSync(join(depo, f), m); }
  git('add', '.'); git('commit', '-q', '-m', 'ilk');
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  const taban = git('rev-parse', 'HEAD');
  git('rm', '-q', EKRAN); git('commit', '-q', '-m', 'dilim');
  git('format-patch', '-q', '-1', '-o', klasor);
  const agac = git('rev-parse', 'HEAD^{tree}');
  git('reset', '-q', '--keep', taban);
  let bekleme = 0;
  const kos = async (ek: Partial<BulutKosusu> = {}, biten: string[] = [T1], surer = 0) => {
    bekleme = 0;
    const son = kosu({ baslik: kosuBasligi('5102', taban), agac, ...ek });
    const { sonuc, satirlar } = await vtDenemesi({
      kok: depo, klasor, dal: 'ana', yamalar: [{ ad: '0001-dilim.patch', sha256: 'x', dosyalar: [EKRAN] }], kilitKlasoru,
      bulut: {
        kosu: 1, kart: '5102', dal: 'claude/dilim', bekle: async () => { bekleme += 1; await Promise.resolve(); },
        kaynak: { kosu: () => (bekleme < surer ? { ...son, durum: 'in_progress', sonuc: null } : son), gecmis: () => [son], isler: () => [is([T1], biten)], degisenler: () => [] },
      },
    });
    return { gecti: sonuc.gecti, metin: satirlar.join('\n') };
  };
  const yesil = await kos({}, [T1], 2);
  assert.equal(yesil.gecti, true, yesil.metin);
  assert.match(yesil.metin, /GEÇTİ {3}test:modul stok \(sunucu\) · GitHub'da/);
  assert.doesNotMatch(yesil.metin, /test:modul stok \(sunucu\)$/m);
  assert.equal(bekleme, 2);
  const eksik = await kos({}, []);
  assert.equal(eksik.gecti, false);
  assert.match(eksik.metin, /KIRMIZI GitHub koşusu: bitmedi: sunucu\/moduller\/stok\/a\.test\.ts/);
  const yanlis = await kos({ agac: 'baska' });
  assert.equal(yanlis.gecti, false);
  assert.match(yanlis.metin, /yamayla aynı değil/);
  assert.doesNotMatch(yanlis.metin, /koruma denetimi/);
  // Ana daldaki iş akışı sonradan değişti; yazarın klasörü yeni hâlde olsa da yama eski tabandadır.
  writeFileSync(join(depo, BULUT_AKISI), 'daha yeni');
  git('commit', '-qam', 'akis');
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  git('branch', 'eski', taban);
  const eski = await vtDenemesi({ kok: depo, klasor, dal: 'eski', yamalar: [{ ad: '0001-dilim.patch', sha256: 'x', dosyalar: [EKRAN] }], kilitKlasoru, bulut: { kosu: 1, kart: '5102', dal: 'claude/dilim', kaynak: kaynak() } });
  assert.equal(eski.sonuc.gecti, false);
  assert.match(eski.satirlar.join('\n'), /ana daldakiyle aynı değil/);
});

test('githubBulutKaynagi: süzgeç, sayfalar, önceki denemelerin işleri, okunamayan cevap, yorum değişikliği', (t) => {
  const depo = mkdtempSync(join(tmpdir(), 'tmiv2-gh-'));
  t.after(() => { rmSync(depo, { recursive: true, force: true }); });
  const ham = (id: number, ek: object = {}) => ({ id, html_url: `u${String(id)}`, path: BULUT_AKISI, event: 'workflow_dispatch', status: 'completed', conclusion: 'success', run_attempt: 1, head_branch: 'baska', head_sha: 'c', display_title: 'Yazar testi 9 x', created_at: '', updated_at: '', head_commit: { tree_id: 'a' }, repository: { id: 1 }, head_repository: { id: 1 }, ...ek });
  const istenen: string[] = [];
  const cagir = (cevap: (yol: string) => unknown): GhCagrisi => (yol) => {
    istenen.push(yol);
    const c = cevap(yol);
    return c === null ? { status: 1, stdout: '', stderr: 'HTTP 502' } : { status: 0, stdout: typeof c === 'string' ? c : JSON.stringify(c), stderr: '' };
  };
  const kur = (cevap: (yol: string) => unknown) => githubBulutKaynagi(depo, depo, 'o/d', cagir(cevap));

  // Aranan iki koşu ikinci sayfada: biri dalıyla, öteki kartıyla bulunur; 51020 kartı 5102 sanılmaz.
  const ikinci = [ham(201, { head_branch: 'claude/dilim' }), ham(202, { display_title: 'Yazar testi 5102 x' }), ham(203, { display_title: 'Yazar testi 51020 x' })];
  const gecmis = kur((y) => ({ workflow_runs: y.includes('&page=1') ? Array.from({ length: 100 }, (_, i) => ham(i + 1)) : ikinci })).gecmis('5102', 'claude/dilim');
  assert.deepEqual(gecmis.map((k) => k.id), [201, 202]);

  const adim = (conclusion: string | null, status = 'completed') => [{ name: BULUT_TEST_ADIMI, status, conclusion }];
  const isler = kur((y) => (y.endsWith('/logs') ? gunluk([T1], [T1]) : { jobs: [
    { id: 1, name: 'plan', conclusion: 'success', steps: [] }, { id: 2, name: 'sunucu (1)', conclusion: 'failure', steps: adim('failure') },
    { id: 3, name: 'sunucu (2)', conclusion: 'cancelled', steps: adim('skipped') }, { id: 4, name: 'sunucu (3)', conclusion: 'cancelled', steps: [] }, { id: 5, name: 'sunucu (4)', conclusion: 'cancelled', steps: adim(null, 'queued') }] })).isler(7);
  assert.deepEqual(isler.map((i) => [i.ad, i.basladi, i.yesil, i.kayit?.biten.length]), [['sunucu (1)', true, false, 1], ['sunucu (2)', false, false, 0], ['sunucu (3)', false, false, 0], ['sunucu (4)', false, false, 0]]);
  assert.ok(istenen.some((y) => y.startsWith('repos/o/d/actions/runs/7/jobs?filter=all&')));
  const iptal = (id: number, dk: number) => ({ id, name: `sunucu (${String(id)})`, conclusion: 'cancelled', started_at: '2026-12-31T10:00:00Z', completed_at: `2026-12-31T10:${String(dk)}:00Z`, steps: adim('cancelled') });
  assert.deepEqual(kur((y) => (y.endsWith('/logs') ? gunluk([T1], []) : { jobs: [iptal(1, 12), iptal(2, 41)] })).isler(8).map((i) => i.yarida), [true, false]);
  assert.throws(() => kur((y) => (y.endsWith('/logs') ? null : { jobs: [{ id: 2, name: 'sunucu (1)', conclusion: 'success', steps: adim('success') }] })).isler(7), Okunamadi);

  // Üç deneme sonunda okunamayan cevap ve bozuk metin "okunamadı"dır; arada düzelen cevap geçer.
  istenen.length = 0;
  assert.throws(() => kur(() => null).kosu(1), Okunamadi);
  assert.equal(istenen.length, 3);
  assert.equal(kur(() => (istenen.length < 5 ? null : ham(1))).kosu(1).id, 1);
  assert.throws(() => kur(() => '<html>').kosu(1), Okunamadi);
  assert.throws(() => kur(() => ham(1, { head_repository: { id: 2 } })).kosu(1), /başka depodan/);
  assert.throws(() => kur(() => ({ workflow_runs: Array.from({ length: 100 }, () => ham(1)) })).gecmis('5102', 'd'), /tamamı okunamadı/);

  const git = (...a: string[]) => execFileSync('git', ['-c', 'user.name=deneme', '-c', 'user.email=deneme@yerel', ...a], { cwd: depo, encoding: 'utf8', stdio: 'pipe' }).trim();
  git('init', '-q');
  for (const f of ['yorum.ts', 'kod.ts']) writeFileSync(join(depo, f), 'const a = 1;\n');
  git('add', '.'); git('commit', '-q', '-m', 'once');
  const once = git('rev-parse', 'HEAD');
  writeFileSync(join(depo, 'yorum.ts'), '// yeni\nconst a = 1;\n'); writeFileSync(join(depo, 'kod.ts'), 'const a = 2;\n');
  git('commit', '-qam', 'sonra');
  assert.deepEqual(kur(() => null).degisenler(once), ['kod.ts']);
  assert.throws(() => kur(() => null).degisenler('f'.repeat(40)), Okunamadi);
});
