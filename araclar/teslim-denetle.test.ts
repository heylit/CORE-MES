import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  RESIM_LISTESI_ANI, TASMA_ANI, argumanOku, ayriTurNedeni, bulutKimligi, dayanakZinciri, denetle, dugumHatasi, devirOku, geriDonusVar, grupla, kilitIcinde, klasorOku, seritSatiri, suslu, yamaDosyalari, yamaSirasi,
} from './teslim-denetle.ts';
import type { Devir, TeslimGirdisi } from './teslim-denetle.ts';
import { sonucMetni } from './teslim-vt.ts';

Object.assign(process.env, {
  GIT_CONFIG_COUNT: '2',
  GIT_CONFIG_KEY_0: 'gc.auto', GIT_CONFIG_VALUE_0: '0',
  GIT_CONFIG_KEY_1: 'maintenance.auto', GIT_CONFIG_VALUE_1: 'false',
});

const SHA = 'a'.repeat(64);
const yama = (...yollar: string[]) => yollar.map((y) => `diff --git a/${y} b/${y}\n--- a/${y}\n+++ b/${y}\n`).join('');

function devir(ek: Partial<Devir> = {}): Devir {
  return {
    taban: 'abc1234', shalar: [SHA], kilit: ['sunucu/moduller/stok/'], baslikVar: true, ustune: null, sade: true, onaySatiri: false,
    taramaSatiri: true, testSatiri: true, tamTest: false, testSatirlari: [], komsuMuafSatirlari: [], yetkiMuaf: false, onizlemeFarki: null, onizlemeKaynagi: null, tuzakSatirlari: [], seritBeyani: null, ...ek,
  };
}

function girdi(ek: Partial<TeslimGirdisi> = {}, dosyalar = ['sunucu/moduller/stok/servis.ts']): TeslimGirdisi {
  return {
    klasor: '/x/2300', devir: devir(), yamalar: [{ ad: '0001.patch', sha256: SHA, dosyalar }], tabanGeride: 0,
    enBuyukGoc: '20261106099600', anaDaldakiGocler: [], vtSonuc: { pg: 18, yamalar: [SHA], gecti: true, koruma: true }, ...ek,
  };
}

const etiketler = (g: TeslimGirdisi) => denetle(g).map((b) => `${b.duzey}:${b.etiket}`);

test('eksiksiz sade teslim geçer: bulgu yok', () => {
  assert.deepEqual(etiketler(girdi()), []);
});

test('sha256 DEVIR.md ile tutmazsa kırmızı', () => {
  assert.deepEqual(etiketler(girdi({ devir: devir({ shalar: ['b'.repeat(64)] }) })), ['kirmizi:sha']);
});

test('taban yok, yerelde yok, ata değil kırmızı; gerideyse yalnız uyarı', () => {
  assert.ok(etiketler(girdi({ devir: devir({ taban: null }) })).includes('kirmizi:taban'));
  assert.ok(etiketler(girdi({ tabanGeride: null })).includes('kirmizi:taban'));
  assert.ok(etiketler(girdi({ tabanGeride: -1 })).includes('kirmizi:taban'));
  assert.deepEqual(etiketler(girdi({ tabanGeride: 3 })), ['uyari:taban-geride']);
});

test('kilit dışı dosya kırmızı; kilit başlığı yoksa dosyalar uyarıyla listelenir, kırmızı değil', () => {
  const disari = girdi({}, ['sunucu/moduller/stok/servis.ts', 'sunucu/moduller/plan/servis.ts']);
  assert.ok(etiketler(disari).includes('kirmizi:kilit-disi'));
  assert.deepEqual(etiketler(girdi({ devir: devir({ kilit: [] }) })), ['uyari:kilit-basligi-yok']);
});

test('"Sade: evet" yazılı ama ortak noktaya dokunuyorsa kırmızı; yazılmamışsa uyarı', () => {
  const ortak = ['paylasilan/sozlesme/stok.ts'];
  const g = girdi({ devir: devir({ kilit: ['paylasilan/sozlesme/stok.ts'] }) }, ortak);
  assert.ok(etiketler(g).includes('kirmizi:sade-yanlis'));
  const yazilmamis = girdi({ devir: devir({ sade: null }) });
  assert.deepEqual(etiketler(yazilmamis), ['uyari:sade-yazilmamis']);
});

test('yazılı onay gereken dosyada onay satırı yoksa kırmızı, varsa geçer', () => {
  const dosya = ['.claude/settings.json'];
  const kilit = devir({ kilit: dosya, sade: false });
  assert.ok(etiketler(girdi({ devir: kilit }, dosya)).includes('kirmizi:onay'));
  assert.deepEqual(etiketler(girdi({ devir: { ...kilit, onaySatiri: true } }, dosya)), []);
});

test('göç damgası ana daldaki en büyükten küçükse uyarı, birleşmede yeniden damgalanır (3994 a); aynı göç ana daldaysa yalnız uyarı', () => {
  const eski = 'sunucu/gocler/20261106099500_stok.sql';
  const d = devir({ kilit: ['sunucu/moduller/stok/', eski], sade: false, onaySatiri: true });
  assert.ok(etiketler(girdi({ devir: d }, [eski])).includes('uyari:goc-damgasi'));
  assert.ok(!etiketler(girdi({ devir: d }, [eski])).some((e) => e.startsWith('kirmizi:')));
  assert.ok(etiketler(girdi({ devir: d, anaDaldakiGocler: [eski] }, [eski])).includes('uyari:zaten-ana-dalda'));
  const yeni = 'sunucu/gocler/20261107044500_stok.sql';
  assert.ok(!etiketler(girdi({ devir: { ...d, kilit: [yeni] } }, [yeni])).includes('uyari:goc-damgasi'));
});

test('tarama ve test satırı yoksa kırmızı; yerelde tam test koşulduysa uyarı', () => {
  assert.ok(etiketler(girdi({ devir: devir({ taramaSatiri: false }) })).includes('kirmizi:tarama'));
  assert.ok(etiketler(girdi({ devir: devir({ testSatiri: false }) })).includes('kirmizi:test'));
  assert.deepEqual(etiketler(girdi({ devir: devir({ tamTest: true }) })), ['uyari:tam-test']);
});

test('DEVIR.md ya da yama yoksa kırmızı', () => {
  assert.deepEqual(etiketler(girdi({ devir: null })), ['kirmizi:devir-yok']);
  assert.ok(etiketler(girdi({ yamalar: [] })).includes('kirmizi:yama-yok'));
});

test('devirOku: başlık bloğu alanları okunur, süslü parantez açılır', () => {
  const d = devirOku([
    '# 2300', '<!-- teslim', 'kart: 2300', 'taban: 1aeb63a', 'kilit: sunucu/moduller/stok/{servis.ts, sorgular.ts}, paylasilan/sozlesme/stok.ts',
    'sade: hayir', 'onay: 2300-1 a', 'ustune: 2299', '-->', `sha256 ${SHA}`, 'Açık depo taraması: temiz', '`npm run sinir`: 0 ihlal',
  ].join('\n'));
  assert.equal(d.taban, '1aeb63a');
  assert.deepEqual(d.kilit, ['sunucu/moduller/stok/servis.ts', 'sunucu/moduller/stok/sorgular.ts', 'paylasilan/sozlesme/stok.ts']);
  assert.equal(d.sade, false);
  assert.equal(d.onaySatiri, true);
  assert.equal(d.ustune, '2299');
  assert.deepEqual(d.shalar, [SHA]);
  assert.equal(d.taramaSatiri, true);
  assert.equal(d.testSatiri, true);
});

test('devirOku: başlıksız eski biçimde taban serbest satırdan okunur, kilit okunmaz', () => {
  const d = devirOku('- Kart: 2195. Taban: main 2f9fa3c (teslim anında main ucu)\n- Dosyalar (kilitli): a.ts\nSade: evet');
  assert.equal(d.taban, '2f9fa3c');
  assert.deepEqual(d.kilit, []);
  assert.equal(d.baslikVar, false);
  assert.equal(d.sade, true);
});

test('devirOku: tam test yalnız koşulduysa işaretlenir', () => {
  assert.equal(devirOku('Tam test:sunucu: 6958/6958').tamTest, true);
  assert.equal(devirOku('Tam test:sunucu yerelde koşulmadı (kapı-sade).').tamTest, false);
  assert.equal(devirOku('- Koşulmadı: tam test:sunucu ve test:istemci').tamTest, false);
});

test('yamaDosyalari: taşınan dosyanın iki adı da sayılır', () => {
  assert.deepEqual(yamaDosyalari(yama('a/x.ts') + 'diff --git a/a/eski.ts b/a/yeni.ts\n'), ['a/x.ts', 'a/eski.ts', 'a/yeni.ts']);
});

test('kilitIcinde: klasör, tam yol, göreli son ek ve yıldız eşleşir; benzer ad eşleşmez', () => {
  assert.equal(kilitIcinde('sunucu/moduller/stok/servis.ts', ['sunucu/moduller/stok/']), true);
  assert.equal(kilitIcinde('sunucu/moduller/stok/servis.ts', ['stok/servis.ts']), true);
  assert.equal(kilitIcinde('sunucu/moduller/stok/a.test.ts', ['stok/*.test.ts']), true);
  assert.equal(kilitIcinde('sunucu/moduller/stok-sayim/servis.ts', ['stok/']), false);
  assert.equal(kilitIcinde('sunucu/moduller/stok/servis.tsx', ['stok/servis.ts']), false);
});

test('suslu: iç içe olmayan süslü parantez açılır', () => {
  assert.deepEqual(suslu('a/{b,c}/d.ts'), ['a/b/d.ts', 'a/c/d.ts']);
  assert.deepEqual(suslu('a.ts'), ['a.ts']);
});

test('grupla: dosyası çakışan ikinci gruba, göç ve ortak nokta ayrı tura, kırmızı dışarı, sınır 8', () => {
  const t = (kart: string, dosyalar: string[], ek: object = {}) => ({ kart, dosyalar, ayriTur: ayriTurNedeni(dosyalar), kirmizi: false, ...ek });
  const sonuc = grupla([
    t('a', ['m/a.ts']), t('b', ['m/a.ts']), t('c', ['sunucu/gocler/20261107000000_x.sql']), t('d', ['paylasilan/x.ts']),
    t('e', ['m/e.ts'], { kirmizi: true }), ...Array.from({ length: 8 }, (_, i) => t(`n${i}`, [`n/${i}.ts`])),
  ]);
  assert.deepEqual(sonuc.gruplar, [['a', 'n0', 'n1', 'n2', 'n3', 'n4', 'n5', 'n6'], ['b', 'n7']]);
  assert.deepEqual(sonuc.ayri.map((x) => x.kart), ['c', 'd', 'e']);
});

test('grupla: üstüne kurulan teslim dayandığı grupta ya da sonrasında; dayandığı yoksa ayrı', () => {
  const t = (kart: string, dosya: string, ustune: string | null = null) => ({ kart, dosyalar: [dosya], ayriTur: null, kirmizi: false, ustune });
  assert.deepEqual(grupla([t('a', 'x.ts'), t('b', 'y.ts', 'a')]).gruplar, [['a', 'b']]);
  const yok = grupla([t('b', 'y.ts', 'a')]);
  assert.deepEqual(yok.gruplar, []);
  assert.match(yok.ayri[0]?.neden ?? '', /önce a/);
});

test('argumanOku: tek klasör, grup ve taban dalı; yanlış kullanım reddedilir', () => {
  assert.deepEqual(argumanOku(['d']), { grup: false, vt: false, tam: false, klasorler: ['d'], dal: 'origin/main' });
  assert.deepEqual(argumanOku(['--grup', 'a', 'b', '--taban-dal', 'main']), { grup: true, vt: false, tam: false, klasorler: ['a', 'b'], dal: 'main' });
  assert.deepEqual(argumanOku(['--vt', 'd']), { grup: false, vt: true, tam: false, klasorler: ['d'], dal: 'origin/main' });
  assert.deepEqual(argumanOku(['--vt', '--tam', 'd']), { grup: false, vt: true, tam: true, klasorler: ['d'], dal: 'origin/main' });
  assert.deepEqual(argumanOku(['--vt', '--sure', '100', 'd', '--taban-dal', 'abc']), { grup: false, vt: true, tam: false, sureDk: 100, klasorler: ['d'], dal: 'abc' });
  for (const hatali of [['--sure', '100', 'd'], ['--vt', '--tam', '--sure', '100', 'd'], ['--vt', '--sure', '19', 'd'], ['--vt', '--sure', '601', 'd'], ['--vt', '--sure', '1e2', 'd'], ['--vt', '--sure', 'd'], ['--vt', 'd', '--sure']]) {
    assert.throws(() => argumanOku(hatali), /Kullanım/, hatali.join(' '));
  }
  assert.throws(() => argumanOku(['--tam', 'd']));
  assert.deepEqual(argumanOku(['--vt', '--bulut', '123', 'd']), { grup: false, vt: true, tam: false, bulut: 123, klasorler: ['d'], dal: 'origin/main' });
  for (const hatali of [['--bulut', '123', 'd'], ['--vt', '--tam', '--bulut', '123', 'd'], ['--vt', '--bulut', 'x', 'd'], ['--vt', 'd', '--bulut']]) assert.throws(() => argumanOku(hatali), /Kullanım/, hatali.join(' '));
  assert.throws(() => argumanOku(['--vt', 'a', 'b']));
  assert.throws(() => argumanOku(['--vt', '--grup', 'a']));
  assert.throws(() => argumanOku([]));
  assert.throws(() => argumanOku(['a', 'b']));
  assert.throws(() => argumanOku(['--bilinmeyen', 'a']));
});

test('tuzak (4229): bakış defterinde TAMAM DEĞİL varsa DEVIR.md\'de Tuzak satırı yoksa kırmızı; varsa ya da geri dönüş yoksa geçer', () => {
  assert.deepEqual(etiketler(girdi({ geriDonus: ['bakis-test.md'] })), ['kirmizi:tuzak']);
  assert.deepEqual(etiketler(girdi({ geriDonus: ['bakis-test.md'], devir: devir({ tuzakSatirlari: ['Tuzak: stok: ORN'] }) })), []);
  assert.deepEqual(etiketler(girdi({ geriDonus: [] })), []);
  assert.deepEqual(devirOku('a\n- Tuzak: stok: servis.ts:12 bos liste null\nTuzak:\nmetinde tuzak: yok\n').tuzakSatirlari, ['- Tuzak: stok: servis.ts:12 bos liste null']);
});

test('geriDonusVar (4229): yalnız sonuç satırı ve başlık okunur; metin içindeki söz sayılmaz', () => {
  assert.ok(geriDonusVar('# Test 4227\nSonuc: DUZELTME (1 hata).\n'));
  assert.ok(geriDonusVar('Sonuc (kod): DUZELTME GEREK (2 orta)'));
  assert.ok(geriDonusVar('## Tur 1\n- Sonuc: SARTLI (madde 1)'));
  assert.ok(geriDonusVar('## Tur 2: df2d6ae1 (05.12) - DUZELTME (madde 1 kismen)'));
  assert.ok(geriDonusVar('Sonuç: TAMAM DEĞİL'));
  assert.ok(!geriDonusVar('Sonuc: TAMAM\nNot: ucuncu TAMAM DEGIL de dorduncu yama yok.\n'));
  assert.ok(!geriDonusVar('Sonuc: TAMAM. Zorunlu duzeltme yok; 1 onerilen.'));
  assert.ok(!geriDonusVar('# 4210 Talimat ve hareket duzeltmesi — Arayuz bakisi\n## Duzeltme listesi\n'));
  assert.ok(geriDonusVar('# TUR 2 (0003 c8a86bd) - TAMAM DEGIL (1 madde)'));
  assert.ok(!geriDonusVar('Sonuc: duzeltme gerekmez, TAMAM'));
  assert.ok(!geriDonusVar('Sonuc: Duzeltme yok.'));
  assert.ok(!geriDonusVar('## Sonuc - Duzeltmeye gerek yok'));
  assert.ok(geriDonusVar('Sonuc: DUZELTME GEREK (yalniz tercih)'));
});

test('klasorOku: gerçek git deposunda taban gerisi, sha ve göç listesi okunur', () => {
  const kok = realpathSync.native(mkdtempSync(join(tmpdir(), 'core-teslim-denetle-')));
  try {
    const git = (...a: string[]) => execFileSync('git', ['-c', 'user.name=deneme', '-c', 'user.email=deneme@example.invalid', ...a], { cwd: kok, encoding: 'utf8' }).trim();
    git('init', '-q', '-b', 'main');
    mkdirSync(join(kok, 'sunucu/gocler'), { recursive: true });
    writeFileSync(join(kok, 'sunucu/gocler/20261106099600_a.sql'), '-- a\n');
    git('add', '-A');
    git('commit', '-q', '-m', 'a');
    const taban = git('rev-parse', '--short', 'HEAD');
    writeFileSync(join(kok, 'b.txt'), 'b\n');
    git('add', '-A');
    git('commit', '-q', '-m', 'b');
    const klasor = join(kok, 'teslim');
    mkdirSync(klasor);
    const icerik = yama('sunucu/moduller/stok/servis.ts');
    writeFileSync(join(klasor, '0001.patch'), icerik);
    const sha = createHash('sha256').update(icerik).digest('hex');
    writeFileSync(join(klasor, 'DEVIR.md'), `<!-- teslim\ntaban: ${taban}\nkilit: stok/\nsade: evet\n-->\n${sha}\ntarama temiz\n# pass 3\n`);
    writeFileSync(join(klasor, 'VT-SONUC.md'), sonucMetni({ pg: 18, yamalar: [sha], gecti: true, koruma: true }, []));
    const g = klasorOku(kok, klasor, 'main');
    assert.equal(g.tabanGeride, 1);
    assert.deepEqual(g.vtSonuc, { pg: 18, yamalar: [sha], gecti: true, koruma: true });
    assert.equal(g.enBuyukGoc, '20261106099600');
    assert.deepEqual(etiketler(g), ['uyari:taban-geride']);
    writeFileSync(join(klasor, 'bakis-risk.md'), '# Risk\nSonuc: TAMAM\n');
    writeFileSync(join(klasor, 'bakis-test.md'), '# Test\nSonuc: TAMAM DEGIL\n');
    assert.deepEqual(etiketler(klasorOku(kok, klasor, 'main')), ['uyari:taban-geride', 'kirmizi:tuzak']);
  } finally {
    rmSync(kok, { recursive: true, force: true });
  }
});

test('veritabanlı deneme: sonuç yoksa, sha tutmuyorsa ya da kırmızıysa kırmızı; PG18 dışı sürüm uyarı', () => {
  assert.deepEqual(etiketler(girdi({ vtSonuc: null })), ['kirmizi:vt']);
  assert.deepEqual(etiketler(girdi({ vtSonuc: { pg: 18, yamalar: ['b'.repeat(64)], gecti: true, koruma: true } })), ['kirmizi:vt']);
  assert.deepEqual(etiketler(girdi({ vtSonuc: { pg: 18, yamalar: [SHA], gecti: false, koruma: true } })), ['kirmizi:vt']);
  assert.deepEqual(etiketler(girdi({ vtSonuc: { pg: 16, yamalar: [SHA], gecti: true, koruma: true } })), ['uyari:vt-pg']);
});

test('yamaSirasi: ilk yama ek yamalardan önce, ekler sayı sırasıyla', () => {
  assert.deepEqual(['2584-2.patch', '2584-10.patch', '2584.patch', '2584-3.patch'].sort(yamaSirasi), ['2584.patch', '2584-2.patch', '2584-3.patch', '2584-10.patch']);
  assert.deepEqual(['0002.patch', '0010.patch', '0001.patch'].sort(yamaSirasi), ['0001.patch', '0002.patch', '0010.patch']);
  assert.deepEqual(['2618-2.patch', '2618-1.patch', '2618-3.patch'].sort(yamaSirasi), ['2618-1.patch', '2618-2.patch', '2618-3.patch']);
});

test('dayanakZinciri (3046 a): ustune zinciri en alttaki önce; eksik klasör, döngü ve uzun zincir hata', () => {
  const y = (ad: string) => [{ ad: `${ad}.patch`, sha256: ad.repeat(64).slice(0, 64), dosyalar: [] }];
  const klasorler: Record<string, { ustune: string | null; yamalar: ReturnType<typeof y> }> = {
    '/d/3041': { ustune: null, yamalar: y('a') },
    '/d/3041-ek': { ustune: '3041', yamalar: y('b') },
    '/d/dongu-1': { ustune: 'dongu-2', yamalar: y('c') },
    '/d/dongu-2': { ustune: 'dongu-1', yamalar: y('d') },
    '/d/bos': { ustune: null, yamalar: [] },
  };
  const oku = (k: string) => klasorler[k] ?? null;
  const z = dayanakZinciri('/d/3046', '3041-ek', oku);
  assert.equal(z.hata, null);
  assert.deepEqual(z.zincir.map((d) => d.ad), ['3041', '3041-ek']);
  assert.equal(z.zincir[0]?.klasor, '/d/3041');
  assert.deepEqual(dayanakZinciri('/d/3046', null, oku), { zincir: [], hata: null });
  assert.match(dayanakZinciri('/d/3046', 'yok', oku).hata ?? '', /klasörü yok/);
  assert.match(dayanakZinciri('/d/dongu-1', 'dongu-2', oku).hata ?? '', /kendine dönüyor/);
  assert.match(dayanakZinciri('/d/3046', 'bos', oku).hata ?? '', /yama yok/);
  assert.match(dayanakZinciri('/d/3046', '3041-ek', oku, 1).hata ?? '', /uzun/);
});

test('denetle: dayanak zinciri okunamazsa kırmızı; deneme dayanılan teslimin eski hâliyle koştuysa kırmızı (3046 a)', () => {
  assert.deepEqual(etiketler(girdi({ dayanak: { shalar: [], hata: 'dayanılan teslim klasörü yok: x' } })), ['kirmizi:dayanak']);
  assert.deepEqual(etiketler(girdi({ dayanak: { shalar: ['b'.repeat(64)], hata: null } })), ['kirmizi:vt-dayanak']);
  const zincirli = { dayanak: { shalar: ['b'.repeat(64)], hata: null }, vtSonuc: { pg: 18, yamalar: [SHA], gecti: true, dayanak: ['b'.repeat(64)], koruma: true } };
  assert.deepEqual(etiketler(girdi(zincirli)), []);
  // Tabanı dayanılan teslimin commit'i olan zincirli teslim kırmızı değil, uyarı; zincirsizde kırmızı kalır.
  assert.deepEqual(etiketler(girdi({ ...zincirli, tabanGeride: -1 })), ['uyari:taban-dayanak']);
  assert.deepEqual(etiketler(girdi({ ...zincirli, tabanGeride: null })), ['uyari:taban-dayanak']);
  assert.deepEqual(etiketler(girdi({ tabanGeride: -1 })), ['kirmizi:taban']);
});

test('4155: yamanın test dosyasına eklediği saate bağlı satır teslimi kırmızı yapar; ana daldaki dosya saati sabitliyorsa geçer', () => {
  const kok = realpathSync.native(mkdtempSync(join(tmpdir(), 'core-teslim-saat-')));
  try {
    const git = (...a: string[]) => execFileSync('git', ['-c', 'user.name=deneme', '-c', 'user.email=deneme@example.invalid', ...a], { cwd: kok, encoding: 'utf8' }).trim();
    git('init', '-q', '-b', 'main');
    mkdirSync(join(kok, 'sunucu/moduller/stok'), { recursive: true });
    writeFileSync(join(kok, 'sunucu/moduller/stok/a.test.ts'), 'const x = 1;\n');
    writeFileSync(join(kok, 'sunucu/moduller/stok/b.test.ts'), "mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-03-04T07:00:00Z') });\n");
    git('add', '-A');
    git('commit', '-q', '-m', 'a');
    const taban = git('rev-parse', '--short', 'HEAD');
    const parca = (y: string, ilk: string) => `diff --git a/${y} b/${y}\n--- a/${y}\n+++ b/${y}\n@@ -1 +1,2 @@\n ${ilk}\n+const an = new Date();\n`;
    const icerik = parca('sunucu/moduller/stok/a.test.ts', 'const x = 1;') + parca('sunucu/moduller/stok/b.test.ts', "mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-03-04T07:00:00Z') });");
    const klasor = join(kok, 'teslim');
    mkdirSync(klasor);
    writeFileSync(join(klasor, '0001.patch'), icerik);
    const sha = createHash('sha256').update(icerik).digest('hex');
    writeFileSync(join(klasor, 'DEVIR.md'), `<!-- teslim\ntaban: ${taban}\nkilit: stok/\nsade: evet\n-->\n${sha}\ntarama temiz\n# pass 3\n`);
    writeFileSync(join(klasor, 'VT-SONUC.md'), sonucMetni({ pg: 18, yamalar: [sha], gecti: true, koruma: true }, []));
    const g = klasorOku(kok, klasor, 'main');
    assert.deepEqual(g.saat?.map((x) => `${x.dosya}:${String(x.satir)}`), ['sunucu/moduller/stok/a.test.ts:2']);
    assert.deepEqual(etiketler(g), ['kirmizi:saat']);
  } finally {
    rmSync(kok, { recursive: true, force: true });
  }
});

test('4252 devirOku ön izleme kaynağı satırını okur', () => {
  assert.deepEqual(devirOku('# D1\nÖn izleme kaynağı: gercek abcdef1234 prototip.diff 00ff\n').onizlemeKaynagi, { tur: 'gercek', main: 'abcdef1234' });
  assert.equal(devirOku('# D1\n').onizlemeKaynagi, null);
});

test('4252 denetle ekran dilimindeki ön izleme kaynağını kapıya verir: satırsız DEVIR kırmızı, satırlı geçer', () => {
  const ek = { yamaTarihi: Date.parse('2026-12-08T00:00:00Z'), komsular: [], vtModuller: [], yetkiKapilari: [], yetkisizTestler: [] };
  const ekran = ['istemci/src/moduller/stok/Stok.tsx'];
  const fark = { yok: true, maddeler: [] };
  assert.ok(etiketler(girdi({ ek, devir: devir({ onizlemeFarki: fark }) }, ekran)).includes('kirmizi:onizleme-kaynagi'));
  assert.ok(!etiketler(girdi({ ek, devir: devir({ onizlemeFarki: fark, onizlemeKaynagi: { tur: 'gercek', main: 'abcdef1' } }) }, ekran)).includes('kirmizi:onizleme-kaynagi'));
});

test('4252 klasorOku plan testleri: yamada ya da ana dalda olan eksik sayılmaz; iç içe ve yan yana klasörde KURGU bulunur', () => {
  const kok = realpathSync.native(mkdtempSync(join(tmpdir(), 'core-teslim-plan-')));
  try {
    const git = (...a: string[]) => execFileSync('git', ['-c', 'user.name=deneme', '-c', 'user.email=deneme@example.invalid', '-c', 'commit.gpgsign=false', ...a], { cwd: kok, encoding: 'utf8' }).trim();
    git('init', '-q', '-b', 'main');
    mkdirSync(join(kok, 'sunucu/a'), { recursive: true });
    writeFileSync(join(kok, 'sunucu/a/var.test.ts'), '// a\n');
    git('add', '-A');
    git('commit', '-q', '-m', 'a');
    const kurgu = '# Plan\n## Testler\n- sunucu/a/var.test.ts\n- sunucu/a/yeni.test.ts\n- sunucu/a/eksik.test.ts\n';
    for (const [plan, klasor] of [[join(kok, 'is', '4252'), join(kok, 'is', '4252', 'D9')], [join(kok, 'yan', '4253'), join(kok, 'yan', '4253-D1')]] as const) {
      mkdirSync(klasor, { recursive: true });
      mkdirSync(plan, { recursive: true });
      writeFileSync(join(plan, 'KURGU.md'), kurgu);
      writeFileSync(join(klasor, '0001.patch'), yama('sunucu/a/yeni.test.ts'));
      assert.deepEqual(klasorOku(kok, klasor, 'main').ek?.planTestiEksik, ['sunucu/a/eksik.test.ts'], klasor);
    }
    const plansiz = join(kok, 'plansiz', 'D1');
    mkdirSync(plansiz, { recursive: true });
    writeFileSync(join(plansiz, '0001.patch'), yama('sunucu/a/yeni.test.ts'));
    assert.deepEqual(klasorOku(kok, plansiz, 'main').ek?.planTestiEksik, []);
  } finally {
    rmSync(kok, { recursive: true, force: true });
  }
});

test('ilk tur klasorOku: resim dilimde ya da kart klasöründe; bozma eksiği ve VT-SONUC yakalanmamış hata okunur', () => {
  const kok = realpathSync.native(mkdtempSync(join(tmpdir(), 'core-teslim-ilk-tur-')));
  try {
    const git = (...a: string[]) => execFileSync('git', ['-c', 'user.name=deneme', '-c', 'user.email=deneme@example.invalid', '-c', 'commit.gpgsign=false', ...a], { cwd: kok, encoding: 'utf8' }).trim();
    git('init', '-q', '-b', 'main');
    writeFileSync(join(kok, 'a.txt'), 'a\n');
    git('add', '-A');
    git('commit', '-q', '-m', 'a');
    const kart = join(kok, 'is', '4500');
    const d1 = join(kart, 'D1');
    const d2 = join(kart, 'D2');
    for (const k of [d1, d2]) {
      mkdirSync(k, { recursive: true });
      writeFileSync(join(k, '0001.patch'), yama('istemci/src/moduller/stok/Isler.tsx'));
    }
    writeFileSync(join(kart, 'KURGU.md'), '## Testler\n| No | Dilim | Ne | Bozunca dusmeli |\n|---|---|---|---|\n| T1 | D1 | a | x |\n| T2 | D1 | b | y |\n| T3 | D2 | c | - |\n');
    writeFileSync(join(d1, 'DEVIR.md'), '- Bozma T1: kosul kalkinca 0/1\n');
    mkdirSync(join(d1, 'resim', '360'), { recursive: true });
    for (const ad of ['1280x1000-a.png', '1280x800-a.png', '768-a.png']) writeFileSync(join(d1, 'resim', ad), '');
    writeFileSync(join(d1, 'resim', '360', 'a.png'), '');
    writeFileSync(join(d1, 'VT-SONUC.md'), 'KIRMIZI test:modul stok (istemci)\n     Test Files  2 passed (2)\n     Errors  1 error\n');
    const g1 = klasorOku(kok, d1, 'main');
    assert.deepEqual(g1.ek?.resimEksik, ['360-130']);
    assert.deepEqual(g1.ek?.bozmaEksik, ['T2']);
    assert.deepEqual(g1.vtYakalanmamis, ['Errors 1 error']);
    mkdirSync(join(kart, 'resim', 'D2'), { recursive: true });
    for (const o of ['1280x1000', '1280x800', '768', '360', '360-130']) writeFileSync(join(kart, 'resim', 'D2', `${o}-a.png`), '');
    const g2 = klasorOku(kok, d2, 'main');
    assert.deepEqual(g2.ek?.resimEksik, []);
    assert.deepEqual(g2.ek?.bozmaEksik, []);
    assert.deepEqual(g2.vtYakalanmamis, []);
  } finally {
    rmSync(kok, { recursive: true, force: true });
  }
});

test('ilk tur: VT-SONUC\'de yakalanmamış hata özeti kırmızı', () => {
  assert.ok(etiketler(girdi({ vtYakalanmamis: ['Errors 1 error'] })).includes('kirmizi:vt-yakalanmamis'));
});

test('4505 P6 şerit: "Serit: hizli" beyanı araç tam derse kırmızı; beyan yoksa ya da araç hızlıysa bulgu yok', () => {
  const tam = { tur: 'tam' as const, nedenler: ['sorgu: sunucu/moduller/stok/sorgular.ts'] };
  assert.deepEqual(etiketler(girdi({ serit: tam, devir: devir({ seritBeyani: 'hizli' }) })), ['kirmizi:serit']);
  assert.deepEqual(etiketler(girdi({ serit: tam })), []);
  assert.deepEqual(etiketler(girdi({ serit: { tur: 'hizli' }, devir: devir({ seritBeyani: 'hizli' }) })), []);
  assert.equal(devirOku('- Şerit: hızlı (beklenen)\n').seritBeyani, 'hizli');
  assert.equal(devirOku('Serit: tam\n').seritBeyani, 'tam');
  assert.equal(devirOku('hizli serit yazmadi\n').seritBeyani, null);
  assert.match(seritSatiri(tam), /^SERIT: tam \(sorgu: /);
  assert.match(seritSatiri({ tur: 'hizli' }), /^SERIT: hızlı/);
});

test('4505 P8 resim listesi: yetkisiz hal eksikse kırmızı (eski yamada uyarı, gerekçeyle yok); sayfa eksiği uyarı', () => {
  const resim = { olcuEksik: [], sayfalar: [{ yol: '/stok', eksik: ['768' as const] }], yetkisiz: { eksik: ['360' as const] } };
  const sonra = { yamaTarihi: RESIM_LISTESI_ANI + 60_000, komsular: [], vtModuller: [], yetkiKapilari: [], yetkisizTestler: [] };
  const once = { ...sonra, yamaTarihi: RESIM_LISTESI_ANI - 60_000 };
  assert.deepEqual(etiketler(girdi({ resim, ek: sonra })), ['kirmizi:resim-yetkisiz', 'uyari:resim-sayfa']);
  assert.deepEqual(etiketler(girdi({ resim, ek: once })), ['uyari:resim-yetkisiz', 'uyari:resim-sayfa']);
  assert.deepEqual(etiketler(girdi({ resim, ek: sonra, devir: devir({ yetkiMuaf: true }) })), ['uyari:resim-sayfa']);
  assert.deepEqual(etiketler(girdi({ resim: { olcuEksik: [], sayfalar: [], yetkisiz: { eksik: [] } }, ek: sonra })), []);
});

test('4621 taşma: ölçülen taşma her zaman kırmızı; ölçüsüz dar resim yeni yamada kırmızı, eski yamada uyarı', () => {
  const temel = { olcuEksik: [], sayfalar: [], yetkisiz: null };
  const sonra = { yamaTarihi: TASMA_ANI + 60_000, komsular: [], vtModuller: [], yetkiKapilari: [], yetkisizTestler: [] };
  const once = { ...sonra, yamaTarihi: TASMA_ANI - 60_000 };
  assert.deepEqual(etiketler(girdi({ resim: { ...temel, tasma: ['360-a: belge 12 px yatay taşıyor'], tasmaOlcusuz: [] }, ek: once })), ['kirmizi:tasma']);
  assert.deepEqual(etiketler(girdi({ resim: { ...temel, tasma: [], tasmaOlcusuz: ['360-a.png'] }, ek: sonra })), ['kirmizi:tasma-olcusuz']);
  assert.deepEqual(etiketler(girdi({ resim: { ...temel, tasma: [], tasmaOlcusuz: ['360-a.png'] }, ek: once })), ['uyari:tasma-olcusuz']);
  assert.deepEqual(etiketler(girdi({ resim: { ...temel, tasma: [], tasmaOlcusuz: [] }, ek: sonra })), []);
});

test('4505 klasorOku: şerit yamadan hesaplanır; resim listesi adım dosyasındaki sayfayı ve yetkisiz hali okur', () => {
  const kok = realpathSync.native(mkdtempSync(join(tmpdir(), 'core-teslim-serit-')));
  try {
    const git = (...a: string[]) => execFileSync('git', ['-c', 'user.name=deneme', '-c', 'user.email=deneme@example.invalid', '-c', 'commit.gpgsign=false', ...a], { cwd: kok, encoding: 'utf8' }).trim();
    git('init', '-q', '-b', 'main');
    writeFileSync(join(kok, 'a.txt'), 'a\n');
    git('add', '-A');
    git('commit', '-q', '-m', 'a');
    const kart = join(kok, 'is', '4600');
    const d1 = join(kart, 'D1');
    const d2 = join(kart, 'D2');
    mkdirSync(d1, { recursive: true });
    mkdirSync(d2, { recursive: true });
    mkdirSync(join(kart, 'onizleme'), { recursive: true });
    writeFileSync(join(kart, 'onizleme', 'adimlar.mjs'), "export default { baslik: 'x', akislar: [{ yol: '/stok/isler', adimlar: [{ ad: 'ac' }] }] };\n");
    const y = 'istemci/src/moduller/stok/Isler.tsx';
    writeFileSync(join(d1, '0001.patch'), `diff --git a/${y} b/${y}\n--- a/${y}\n+++ b/${y}\n+const a = 1;\n`);
    writeFileSync(join(d2, '0001.patch'), `diff --git a/${y} b/${y}\n--- a/${y}\n+++ b/${y}\n+  const yetki = useYetki();\n`);
    mkdirSync(join(d2, 'resim'), { recursive: true });
    for (const o of ['1280x1000', '1280x800', '768', '360', '360-130']) writeFileSync(join(d2, 'resim', `${o}-stok-isler.png`), '');
    writeFileSync(join(d2, 'resim', '1280x1000-yetkisiz-isler.png'), '');
    const g1 = klasorOku(kok, d1, 'main');
    assert.deepEqual(g1.serit, { tur: 'hizli' });
    assert.deepEqual(g1.resim?.sayfalar, [{ yol: '/stok/isler', eksik: ['1280x1000', '1280x800', '768', '360', '360-130'] }]);
    assert.equal(g1.resim?.yetkisiz, null);
    const g2 = klasorOku(kok, d2, 'main');
    assert.equal(g2.serit?.tur, 'tam');
    assert.deepEqual(g2.resim?.sayfalar, [{ yol: '/stok/isler', eksik: [] }]);
    assert.deepEqual(g2.resim?.yetkisiz, { eksik: ['360'] });
    assert.deepEqual(g2.resim?.tasmaOlcusuz, ['360-130-stok-isler.png', '360-stok-isler.png']);
    writeFileSync(join(d2, 'resim', '360-stok-isler.tasma.json'), JSON.stringify({ pencere: 360, belgeFazla: 0, anaFazla: 24, kirpilan: [] }));
    writeFileSync(join(d2, 'resim', '360-130-stok-isler.tasma.json'), JSON.stringify({ pencere: 360, belgeFazla: 0, anaFazla: 0, kirpilan: [] }));
    const g2t = klasorOku(kok, d2, 'main');
    assert.deepEqual(g2t.resim?.tasmaOlcusuz, []);
    assert.deepEqual(g2t.resim?.tasma, ['360-stok-isler: ana içerik 24 px yatay taşıyor']);
    writeFileSync(join(d1, '0001.patch'), 'diff --git a/sunucu/moduller/stok/sorgular.ts b/sunucu/moduller/stok/sorgular.ts\n');
    const g3 = klasorOku(kok, d1, 'main');
    assert.equal(g3.resim, null);
    assert.deepEqual(g3.serit, { tur: 'tam', nedenler: ['sorgu: sunucu/moduller/stok/sorgular.ts'] });
    writeFileSync(join(d1, '0001.patch'), `diff --git a/${y} b/${y}\nnew file mode 100644\n--- /dev/null\n+++ b/${y}\n+const a = 1;\n`);
    assert.deepEqual(klasorOku(kok, d1, 'main').serit, { tur: 'tam', nedenler: [`yeni ekran: ${y}`] });
    writeFileSync(join(d1, '0001.patch'), 'diff --git a/araclar/x.ts b/araclar/x.ts\n--- a/araclar/x.ts\n+++ b/araclar/x.ts\n+const a = 1;\n');
    assert.deepEqual(klasorOku(kok, d1, 'main').serit, { tur: 'tam', nedenler: ['ortak nokta: araclar/x.ts'] });
    const bos = join(kok, 'is', '4601-D1');
    mkdirSync(bos, { recursive: true });
    const g4 = klasorOku(kok, bos, 'main');
    assert.equal(g4.serit, undefined);
    assert.deepEqual(g4.yamalar, []);
  } finally {
    rmSync(kok, { recursive: true, force: true });
  }
});

test('teslim-denetle --vt: package.json alt sınırından eski Node ile koşmaz; eski sürüm düşen after kancasını yeşil sayar', () => {
  const sinir = '>=24.22.1';
  for (const surum of ['24.22.1', '24.23.0', '24.24.0', '25.0.0']) assert.equal(dugumHatasi(surum, sinir), null, surum);
  for (const surum of ['22.24.0', '24.22.0', '24.9.9', '']) assert.match(dugumHatasi(surum, sinir) ?? '', /ile deneme koşmaz, gereken >=24\.22\.1/, surum);
  assert.match(dugumHatasi('24.24.0', undefined) ?? '', /okunamadı/);
  const kok = mkdtempSync(join(tmpdir(), 'after-'));
  try {
    writeFileSync(join(kok, 'a.test.mjs'), "import { after, describe, test } from 'node:test';\ndescribe('x', () => { after(() => { throw new Error('K'); }); test('t', () => {}); });\n");
    const ortam = { ...process.env };
    delete ortam['NODE_TEST_CONTEXT'];
    assert.notEqual(spawnSync(process.execPath, ['--test', 'a.test.mjs'], { cwd: kok, env: ortam }).status, 0, 'bu Node düşen after kancasını kırmızı saymalı');
  } finally {
    rmSync(kok, { recursive: true, force: true });
  }
});

test('teslim-denetle --vt eski Node ile hemen durur, --vt\'siz kapı durmaz', () => {
  const eski = 'data:text/javascript,Object.defineProperty(process,"versions",{value:{...process.versions,node:"22.24.0"}})';
  const kos = (...a: string[]) => spawnSync(process.execPath, ['--import', eski, 'araclar/teslim-denetle.ts', ...a], { encoding: 'utf8' });
  const bos = mkdtempSync(join(tmpdir(), 'vt-'));
  try {
    const vt = kos('--vt', bos);
    assert.equal(vt.status, 1);
    assert.match(vt.stderr, /Node 22\.24\.0 ile deneme koşmaz/);
    assert.doesNotMatch(kos(bos).stderr, /deneme koşmaz/);
  } finally {
    rmSync(bos, { recursive: true, force: true });
  }
});

test('bulutKimligi: kart ve dal başlıktan, açıklaması atılarak okunur', () => {
  assert.deepEqual(bulutKimligi('<!-- teslim\nkart: 5102 (D41)\ndal: claude/dilim-1\n-->'), { kart: '5102', dal: 'claude/dilim-1' });
  assert.deepEqual(bulutKimligi(null), { kart: null, dal: null });
});
