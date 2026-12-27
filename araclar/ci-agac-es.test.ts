import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { crc32 } from 'node:zlib';
import { ara, aranmamaNedeni, IS_AKISI, KAYIT_DOSYASI, KAYIT_OMRU_MS, kayitAdi, kayitKur, kosanDosyalar, listeleriOku, TESTSIZ } from './ci-agac-es.ts';
import type { Aday, Kaynak, Kayit, Kosu, Listeler } from './ci-agac-es.ts';
import { secimHesapla } from './ci-plan.ts';
import type { Secim } from './ci-plan.ts';
import { etkiHesapla } from './etki.ts';

const KOK = fileURLToPath(new URL('../', import.meta.url));
const AGAC = 'a'.repeat(40);
const TABAN = 'b'.repeat(40);
const DEPO = 7;
const SIMDI = Date.parse('2026-01-02T12:00:00Z');
const PLAN: Listeler = { sunucu: [['s1', 's2'], ['s3']], istemci: [['i1']], ekran: [], windows: [['s1']] };
const saatOnce = (s: number): string => new Date(SIMDI - s * 3_600_000).toISOString();

const aday = (e: Partial<Aday> = {}, kosuNo = 100): Aday => ({ id: kosuNo * 10, expired: false, created_at: saatOnce(1), workflow_run: { id: kosuNo, repository_id: DEPO, head_repository_id: DEPO }, ...e });
const kosu = (e: Partial<Kosu> = {}): Kosu => ({
  id: 100, path: IS_AKISI, event: 'pull_request', status: 'completed', conclusion: 'success', run_attempt: 1, html_url: 'https://ornek/kosu/100',
  repository: { id: DEPO }, head_repository: { id: DEPO }, head_commit: { tree_id: AGAC }, ...e,
});
const kayit = (e: Partial<Kayit> = {}): Kayit => ({ agac: AGAC, taban: TABAN, kosu: 100, deneme: 1, sayilar: { sunucu: [2, 1], istemci: [1], ekran: [], windows: [1] }, ...e });

const kaynak = (e: { adaylar?: Aday[]; kosular?: Kosu[]; kayit?: unknown } = {}): Kaynak => ({
  adaylar: (ad) => (ad === kayitAdi(AGAC, TABAN) ? e.adaylar ?? [aday()] : []),
  kosu: (id) => {
    const k = (e.kosular ?? [kosu()]).find((x) => x.id === id);
    if (k === undefined) throw new Error('404');
    return k;
  },
  kayit: () => ('kayit' in e ? e.kayit : kayit()),
});
const sor = (k: Kaynak, e: Partial<Parameters<typeof ara>[1]> = {}): ReturnType<typeof ara> => ara(k, { agac: AGAC, taban: TABAN, plan: PLAN, simdi: SIMDI, ...e });

test('ci-agac-es: aynı ağaç ve taban yeşil bittiyse o koşunun bağlantısı döner; bölme değişse de dosya sayısı aynıysa sayılır', () => {
  assert.deepEqual(sor(kaynak()), { onceki: 'https://ornek/kosu/100', notlar: [] });
  assert.equal(sor(kaynak(), { plan: { ...PLAN, sunucu: [['s1'], ['s2'], ['s3']] } }).onceki, 'https://ornek/kosu/100');
});

test('ci-agac-es: ağaç ya da taban farklıysa kayıt bulunmaz (dar kapsamlı koşu başka tabana sayılmaz)', () => {
  for (const e of [{ agac: 'c'.repeat(40) }, { taban: 'c'.repeat(40) }]) {
    const s = sor(kaynak(), e);
    assert.equal(s.onceki, null);
    assert.deepEqual(s.notlar, ['bu ağaç ve taban için kayıt yok']);
  }
});

test('ci-agac-es: güvenilmeyen, eski ya da eksik her kayıtta bütün testler koşar', () => {
  const durumlar: [string, Parameters<typeof kaynak>[0], RegExp][] = [
    ['kırmızı koşu', { kosular: [kosu({ conclusion: 'failure' })] }, /yeşil bitmemiş \(failure\)/],
    ['iptal edilen koşu', { kosular: [kosu({ conclusion: 'cancelled' })] }, /yeşil bitmemiş \(cancelled\)/],
    ['süren koşu', { kosular: [kosu({ status: 'in_progress', conclusion: null })] }, /yeşil bitmemiş \(in_progress\)/],
    ['çatal depo kaydı', { adaylar: [aday({ workflow_run: { id: 100, repository_id: DEPO, head_repository_id: 99 } })] }, /başka depodan/],
    ['çatal depo koşusu', { kosular: [kosu({ head_repository: { id: 99 } })] }, /başka depodan/],
    ['silinmiş çatal', { kosular: [kosu({ head_repository: null })] }, /başka depodan/],
    ['başka iş akışı', { kosular: [kosu({ path: '.github/workflows/baska.yml' })] }, /başka iş akışından/],
    ['ana dal gönderimi', { kosular: [kosu({ event: 'push' })] }, /başka olaydan \(push\)/],
    ['elle koşu', { kosular: [kosu({ event: 'workflow_dispatch' })] }, /başka olaydan/],
    ['koşunun dalı başka ağaç', { kosular: [kosu({ head_commit: { tree_id: 'c'.repeat(40) } })] }, /koşunun ağacı farklı/],
    ['24 saatten eski', { adaylar: [aday({ created_at: new Date(SIMDI - KAYIT_OMRU_MS - 1).toISOString() })] }, /24 saatten eski/],
    ['zamanı okunamayan', { adaylar: [aday({ created_at: '' })] }, /24 saatten eski/],
    ['süresi dolmuş', { adaylar: [aday({ expired: true })] }, /süresi dolmuş/],
    ['silinmiş koşu', { kosular: [] }, /okunamadı: 404/],
    ['yeniden denenen koşunun eski kaydı', { kosular: [kosu({ run_attempt: 2 })] }, /son denemesinden değil/],
    ['başka koşunun kaydı', { kayit: kayit({ kosu: 101 }) }, /son denemesinden değil/],
    ['adı doğru, içi başka ağaç', { kayit: kayit({ agac: 'c'.repeat(40) }) }, /kaydın ağacı farklı/],
    ['adı doğru, içi başka taban', { kayit: kayit({ taban: 'c'.repeat(40) }) }, /kaydın ağacı farklı/],
    ['boş kayıt', { kayit: null }, /kaydın ağacı farklı/],
    ['sayısız kayıt', { kayit: { ...kayit(), sayilar: undefined } }, /sunucu dosya sayısı okunamadı/],
    ['eksik dosya', { kayit: kayit({ sayilar: { ...kayit().sayilar, sunucu: [2] } }) }, /sunucu: kayıtta 2, planda 3 dosya/],
    ['boş parça', { kayit: kayit({ sayilar: { ...kayit().sayilar, sunucu: [3, 0] } }) }, /sunucu dosya sayısı okunamadı/],
    ['koşmamış iş', { kayit: kayit({ sayilar: { ...kayit().sayilar, windows: [] } }) }, /windows: kayıtta 0, planda 1 dosya/],
    ['planda olmayan iş', { kayit: kayit({ sayilar: { ...kayit().sayilar, ekran: [4] } }) }, /ekran: kayıtta 4, planda 0 dosya/],
  ];
  for (const [ad, e, neden] of durumlar) {
    const s = sor(kaynak(e));
    assert.equal(s.onceki, null, ad);
    assert.match(s.notlar.join('\n'), neden, ad);
  }
});

test('ci-agac-es: kayıtlar okunamazsa ya da indirilemezse hata yükselmez, bütün testler koşar', () => {
  const dusen: Kaynak = { ...kaynak(), adaylar: () => { throw new Error('502'); } };
  assert.deepEqual(sor(dusen), { onceki: null, notlar: ['kayıtlar okunamadı: 502'] });
  assert.match(sor({ ...kaynak(), kayit: () => { throw new Error('410'); } }).notlar.join(), /okunamadı: 410/);
});

test('ci-agac-es: önce çatal ya da kırmızı koşunun kaydı gelse de sahici olan aranır', () => {
  const s = sor(kaynak({
    adaylar: [aday({ workflow_run: { id: 98, repository_id: DEPO, head_repository_id: 99 } }), aday({}, 99), aday()],
    kosular: [kosu({ id: 99, conclusion: 'failure' }), kosu()],
  }));
  assert.equal(s.onceki, 'https://ornek/kosu/100');
  assert.equal(s.notlar.length, 2);
});

test('ci-agac-es: yalnız hedefi ana dal olan çekme isteğinde bakılır; iş akışını ya da CI aracını değiştiren paket hep tam koşar', () => {
  const g = { olay: 'pull_request', hedef: 'main', degisenler: ['sunucu/a.ts'], plan: PLAN };
  assert.equal(aranmamaNedeni(g), null);
  for (const olay of ['push', 'schedule', 'workflow_dispatch', 'merge_group', '']) assert.notEqual(aranmamaNedeni({ ...g, olay }), null, olay);
  for (const hedef of ['claude/oncu', '']) assert.notEqual(aranmamaNedeni({ ...g, hedef }), null, hedef);
  for (const d of ['.github/workflows/kontrol.yml', 'araclar/ci-plan.ts', 'araclar/ci-agac-es.ts', 'araclar/ci-kapsam.sh']) {
    assert.match(aranmamaNedeni({ ...g, degisenler: ['sunucu/a.ts', d] }) ?? '', /iş akışı ya da CI aracı değişti/, d);
  }
  assert.notEqual(aranmamaNedeni({ ...g, degisenler: [] }), null);
  assert.notEqual(aranmamaNedeni({ ...g, plan: { sunucu: [], istemci: [], ekran: [], windows: [] } }), null);
});

test('ci-agac-es: koşan dosyalar koşucunun çıktısından okunur; düşen dosya, iç test ve yardımcının adı sayılmaz', () => {
  const sunucu = 'bitti: sunucu/a.test.ts (215 sn)\n  ✔ bir test (3ms)\nDÜŞTÜ: sunucu/b.test.ts (2 sn)\r\nbitti: araclar/c.test.ts (0 sn)\r\n';
  assert.deepEqual(kosanDosyalar('sunucu', sunucu), ['araclar/c.test.ts', 'sunucu/a.test.ts']);
  assert.deepEqual(kosanDosyalar('windows', sunucu), ['araclar/c.test.ts', 'sunucu/a.test.ts']);
  const yesil = '\u001B[32m✓\u001B[39m';
  assert.deepEqual(kosanDosyalar('istemci', [` ${yesil} src/a/A.test.tsx \u001B[2m(\u001B[22m\u001B[2m86 tests\u001B[22m\u001B[2m)\u001B[22m 6231ms`,
    `     ${yesil} iç test adı 12ms`, ' ✓ derleme-bilgisi.test.ts (1 test) 3ms', ' ↓ src/b.test.ts (2 tests | 2 skipped)', ' ❯ src/c.test.ts (3 tests | 1 failed) 9ms'].join('\n')),
  ['istemci/derleme-bilgisi.test.ts', 'istemci/src/a/A.test.tsx', 'istemci/src/b.test.ts']);
  const rapor = { suites: [{ file: 'plan.spec.ts', specs: [{ file: 'gosterim-testleri.ts' }] }, { file: 'oturum.kurulum.ts' }] };
  assert.deepEqual(kosanDosyalar('ekran', JSON.stringify(rapor)), ['ekran-testleri/oturum.kurulum.ts', 'ekran-testleri/plan.spec.ts']);
  assert.deepEqual(kosanDosyalar('ekran', '{}'), []);
});

test('ci-agac-es: kayıt ancak her parçada planın bütün dosyaları koştuysa yazılır; testsiz ekran dosyası aranmaz', () => {
  const g = { agac: AGAC, taban: TABAN, kosu: 100, deneme: 1, plan: PLAN, kosan: PLAN };
  assert.deepEqual(kayitKur(g), kayit());
  const neden = (e: Partial<typeof g>): string => { const k = kayitKur({ ...g, ...e }); return 'neden' in k ? k.neden : ''; };
  assert.match(neden({ kosan: { ...PLAN, sunucu: [['s1', 's2']] } }), /sunucu 2\. parçada 1\/1 dosyanın koştuğu görülmedi \(s3\)/);
  assert.match(neden({ kosan: { ...PLAN, sunucu: [['s1'], ['s3', 's2']] } }), /sunucu 1\. parçada 1\/2/);
  assert.match(neden({ plan: { ...PLAN, sunucu: [['s1', 's2'], []] } }), /sunucu 2\. parça boş/);
  assert.match(neden({ plan: { sunucu: [], istemci: [], ekran: [], windows: [] } }), /ağır iş koşmadı/);
  const [testsiz] = [...TESTSIZ];
  const plan = { ...PLAN, ekran: [['ekran-testleri/a.spec.ts', testsiz!]] };
  const k = kayitKur({ ...g, plan, kosan: { ...PLAN, ekran: [['ekran-testleri/a.spec.ts']] } });
  assert.ok(!('neden' in k));
  assert.deepEqual(k.sayilar.ekran, [1]);
  assert.equal(sor(kaynak({ kayit: k }), { plan }).onceki, 'https://ornek/kosu/100');
  for (const d of TESTSIZ) assert.ok(existsSync(join(KOK, d)), d);
});

// Sıradaki paketin seçimi yalnız kendi farkından çıkar; öndekinin üstündeki bütün ağaca bakar. İkisinin farkı birlikte seçilseydi
// koşacak her test, iki koşunun birinde koşmuş olmalıdır.
test('ci-agac-es: öndeki ile sıradakinin ayrı seçimleri, ikisinin birlikte seçimini kapsar', () => {
  type Agac = Record<string, string>;
  const taban: Agac = {
    'sunucu/moduller/stok/kurallar.ts': 'export const a = 1;',
    'sunucu/moduller/stok/kurallar.test.ts': "import { a } from './kurallar.ts';",
    'sunucu/moduller/stok/disari.ts': "export { a } from './kurallar.ts';",
    'sunucu/moduller/plan/kurallar.ts': 'export const p = 1;',
    'sunucu/moduller/plan/kurallar.test.ts': "import { p } from './kurallar.ts';",
    'istemci/src/moduller/plan/Plan.tsx': 'export const P = 1;',
    'istemci/src/moduller/plan/Plan.test.tsx': "import { P } from './Plan.tsx';",
    'paylasilan/sozlesme.ts': 'export const s = 1;',
    'paylasilan/sozlesme.test.ts': "import { s } from './sozlesme.ts';",
  };
  // Öndeki sunucu sözleşmesini ve stok kuralını değiştirir; sıradaki o ikisine yeni bağ kurar.
  const ondeki: Agac = { 'paylasilan/sozlesme.ts': 'export const s = 2;', 'sunucu/moduller/stok/kurallar.ts': 'export const a = 2;' };
  const siradaki: Agac = {
    'istemci/src/moduller/plan/Plan.tsx': "import { s } from '#paylasilan/sozlesme.ts';\nexport const P = s;",
    'sunucu/moduller/plan/kurallar.ts': "import { a } from '../stok/disari.ts';\nexport const p = a;",
  };
  const sec = (agac: Agac, degisenler: string[]): Set<string> => {
    const adlar = Object.keys(agac);
    const tum: Secim = { sunucu: adlar.filter((d) => /^(sunucu|paylasilan).*\.test\.ts$/.test(d)), istemci: adlar.filter((d) => /^istemci.*\.test\.tsx$/.test(d)), ekran: [], windows: [] };
    const etki = etkiHesapla(adlar.map((dosya) => ({ dosya, icerik: agac[dosya]! })), [], degisenler);
    assert.deepEqual(etki.bilinmeyenler, []);
    const s = secimHesapla({ degisenler, etki, tum, ekranIcerikleri: new Map(), istemciModulleri: new Set(['plan']), sunucuIcerikleri: new Map(), onYuklemeDegisti: false });
    return new Set([...s.sunucu, ...s.istemci]);
  };
  const birinci = sec({ ...taban, ...ondeki }, Object.keys(ondeki));
  const ikinci = sec({ ...taban, ...ondeki, ...siradaki }, Object.keys(siradaki));
  const birlikte = sec({ ...taban, ...ondeki, ...siradaki }, [...Object.keys(ondeki), ...Object.keys(siradaki)]);
  assert.equal(birlikte.size, 4);
  assert.ok(ikinci.size < birlikte.size, 'sıradakinin seçimi dardır; tek başına yetmez');
  assert.deepEqual([...birlikte].filter((t) => !birinci.has(t) && !ikinci.has(t)), []);
  assert.ok(ikinci.has('istemci/src/moduller/plan/Plan.test.tsx') && ikinci.has('sunucu/moduller/plan/kurallar.test.ts'), 'yeni bağı kuran dosyanın testi öndekinin üstünde yeniden koşar');
});

// Tek dosyalı, sıkıştırmasız zip: GitHub kaydı zip olarak verir.
function zip(ad: string, icerik: string): Buffer {
  const veri = Buffer.from(icerik);
  const adi = Buffer.from(ad);
  const ortak = Buffer.alloc(26);
  ortak.writeUInt16LE(20, 0);
  ortak.writeUInt32LE(crc32(veri), 10);
  ortak.writeUInt32LE(veri.length, 14);
  ortak.writeUInt32LE(veri.length, 18);
  ortak.writeUInt16LE(adi.length, 22);
  const yerel = Buffer.concat([Buffer.from('504b0304', 'hex'), ortak, adi, veri]);
  const merkez = Buffer.concat([Buffer.from('504b01021400', 'hex'), ortak, Buffer.alloc(14), adi]);
  const son = Buffer.alloc(22);
  son.write('504b0506', 0, 'hex');
  son.writeUInt16LE(1, 8);
  son.writeUInt16LE(1, 10);
  son.writeUInt32LE(merkez.length, 12);
  son.writeUInt32LE(yerel.length, 16);
  return Buffer.concat([yerel, merkez, son]);
}

test('ci-agac-es: komutlar birlikte: öndekinin üstünde yeşil biten koşunun kaydı, öndeki ana dala girince bulunur; dal ilerlerse bulunmaz', () => {
  const kok = mkdtempSync(join(tmpdir(), 'agac-es-'));
  try {
    const git = (...a: string[]): string => {
      const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: kok, encoding: 'utf8' });
      assert.equal(r.status, 0, r.stderr);
      return r.stdout.trim();
    };
    const commit = (dosya: string, mesaj: string): void => { writeFileSync(join(kok, dosya), mesaj); git('add', dosya); git('commit', '-q', '-m', mesaj); };
    for (const [ad, icerik] of [['ci-plan/sunucu-1.txt', 'sunucu/a.test.ts\n'], ['ci-plan/sunucu-2.txt', 'sunucu/b.test.ts\n'], ['degisenler.txt', 'sunucu/b.ts\n']] as const) {
      mkdirSync(join(kok, 'ci-plan'), { recursive: true });
      writeFileSync(join(kok, ad), icerik);
    }
    git('init', '-q', '-b', 'main');
    commit('a', 'taban');
    git('checkout', '-q', '-b', 'ondeki');
    commit('a', 'ondeki');
    git('checkout', '-q', '-b', 'siradaki');
    commit('b', 'siradaki');
    // GitHub'ın istek için kurduğu birleştirme commit'i.
    git('checkout', '-q', '-b', 'istek-1', 'ondeki');
    git('merge', '-q', '--no-ff', '-m', 'istek', 'siradaki');

    const cikti = join(kok, 'cikti');
    const ozet = join(kok, 'ozet');
    const arac = (degisen: NodeJS.ProcessEnv, ...a: string[]): string => {
      writeFileSync(cikti, '');
      writeFileSync(ozet, '');
      const r = spawnSync(process.execPath, [join(KOK, 'araclar/ci-agac-es.ts'), ...a], {
        cwd: kok, encoding: 'utf8',
        env: { ...process.env, GITHUB_OUTPUT: cikti, GITHUB_STEP_SUMMARY: ozet, GITHUB_REPOSITORY: 'x/y', GITHUB_RUN_ID: '100', GITHUB_RUN_ATTEMPT: '1', ...degisen },
      });
      assert.equal(r.status, 0, r.stderr);
      return r.stdout;
    };
    for (const [no, d] of [[1, 'a'], [2, 'b']] as const) {
      writeFileSync(join(kok, 'gunluk'), `bitti: sunucu/${d}.test.ts (1 sn)\n`);
      if (no === 2) assert.match(arac({}, 'kaydet', 'ci-plan', 'kosan', 'yesil.json'), /Kayıt yazılmadı: sunucu 2\. parçada/);
      arac({}, 'kosan', 'sunucu', 'gunluk', `kosan/sunucu-${String(no)}.txt`);
    }
    assert.deepEqual(listeleriOku(join(kok, 'kosan')).sunucu, [['sunucu/a.test.ts'], ['sunucu/b.test.ts']]);
    arac({}, 'kaydet', 'ci-plan', 'kosan', 'yesil.json');
    const ad = kayitAdi(git('rev-parse', 'siradaki^{tree}'), git('rev-parse', 'ondeki^{tree}'));
    assert.equal(readFileSync(cikti, 'utf8'), `ad=${ad}\n`);

    // Öndeki ana dala tek commit olarak girer; sıradaki ana dalın ucunu ağacını değiştirmeden alır.
    git('checkout', '-q', 'main');
    git('merge', '-q', '--squash', 'ondeki');
    git('commit', '-q', '-m', 'ondeki (#1)');
    git('checkout', '-q', 'siradaki');
    git('merge', '-q', '-s', 'ours', '-m', 'main', 'main');
    git('checkout', '-q', '-b', 'istek-2', 'main');
    git('merge', '-q', '--no-ff', '-m', 'istek', 'siradaki');

    const sahte = join(kok, 'bin');
    mkdirSync(sahte);
    writeFileSync(join(sahte, 'liste.json'), JSON.stringify({ artifacts: [aday({ created_at: new Date().toISOString() })] })); // saat-serbest: araç kaydın yaşına bakar, takvim gününe değil
    writeFileSync(join(sahte, 'kosu.json'), JSON.stringify(kosu({ head_commit: { tree_id: git('rev-parse', 'HEAD^{tree}') } })));
    writeFileSync(join(sahte, 'kayit.zip'), zip(KAYIT_DOSYASI, readFileSync(join(kok, 'yesil.json'), 'utf8')));
    writeFileSync(join(sahte, 'gh'), `#!/bin/sh
case "$2" in
  "repos/x/y/actions/artifacts?per_page=100&name=${ad}") cat "${sahte}/liste.json" ;;
  repos/x/y/actions/artifacts\\?*) echo '{"artifacts":[]}' ;;
  repos/x/y/actions/runs/100) cat "${sahte}/kosu.json" ;;
  repos/x/y/actions/artifacts/1000/zip) cat "${sahte}/kayit.zip" ;;
  *) exit 1 ;;
esac
`);
    chmodSync(join(sahte, 'gh'), 0o755);
    const istek = { PATH: `${sahte}${delimiter}${process.env['PATH'] ?? ''}`, GITHUB_EVENT_NAME: 'pull_request', GITHUB_BASE_REF: 'main' };
    arac(istek, 'ara', 'ci-plan', 'degisenler.txt');
    assert.equal(readFileSync(cikti, 'utf8'), 'onceki=https://ornek/kosu/100\n');
    assert.equal(readFileSync(ozet, 'utf8'), 'Dayandığı koşu: https://ornek/kosu/100\n');
    // Aynı kayıt ortadayken de: ana dal gönderimi, zamanlı ve elle koşu, hedefi ana dal olmayan istek kayda bakmaz.
    for (const e of [{ GITHUB_EVENT_NAME: 'push' }, { GITHUB_EVENT_NAME: 'schedule' }, { GITHUB_EVENT_NAME: 'workflow_dispatch' }, { GITHUB_BASE_REF: 'ondeki' }]) {
      arac({ ...istek, ...e }, 'ara', 'ci-plan', 'degisenler.txt');
      assert.equal(readFileSync(cikti, 'utf8'), '', JSON.stringify(e));
    }
    commit('c', 'ek');
    assert.match(arac(istek, 'ara', 'ci-plan', 'degisenler.txt'), /bu ağaç ve taban için kayıt yok/);
    assert.equal(readFileSync(cikti, 'utf8'), '');
  } finally {
    rmSync(kok, { recursive: true, force: true });
  }
});
