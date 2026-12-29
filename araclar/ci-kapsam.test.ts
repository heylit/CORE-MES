import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const KOK = fileURLToPath(new URL('../', import.meta.url));

interface Kapsam { sunucu: boolean; istemci: boolean; ekran: boolean }

function kapsam(olay: string, degisenler: readonly string[]): Kapsam {
  const r = spawnSync('bash', ['araclar/ci-kapsam.sh'], {
    cwd: KOK, input: degisenler.join('\n') + '\n', encoding: 'utf8', env: { ...process.env, OLAY: olay },
  });
  assert.equal(r.status, 0, r.stderr);
  const son = r.stdout.trim().split('\n').slice(-3);
  const deger = (ad: string): boolean => {
    const satir = son.find((s) => s.startsWith(`${ad}=`));
    assert.ok(satir, `${ad} satırı yok: ${r.stdout}`);
    return satir === `${ad}=true`;
  };
  return { sunucu: deger('sunucu'), istemci: deger('istemci'), ekran: deger('ekran') };
}

const HEPSI: Kapsam = { sunucu: true, istemci: true, ekran: true };
const HICBIRI: Kapsam = { sunucu: false, istemci: false, ekran: false };

test('ci-kapsam: ortak parça ve bilinmeyen yol her işi koşturur', () => {
  for (const yol of ['paylasilan/sayfalar.ts', 'istemci/src/ortak/Dugme.tsx', 'sunucu/cekirdek/db.ts', 'package.json',
    'package-lock.json', '.github/workflows/kontrol.yml', 'araclar/harita.ts', 'eslint.config.js', 'yeni-klasor/a.ts']) {
    assert.deepEqual(kapsam('pull_request', [yol]), HEPSI, yol);
  }
});

test('ci-kapsam: sunucunun ithal ettiği istemci klasörü sunucu testlerini de koşturur', () => {
  assert.deepEqual(kapsam('pull_request', ['istemci/src/moduller/recete-rota/kaynak-komutlari.ts']), HEPSI);
  assert.deepEqual(kapsam('pull_request', ['istemci/src/moduller/stok/StokSayfa.tsx']), { sunucu: false, istemci: true, ekran: true });
});

test('ci-kapsam: göç sunucu ve ekran işini her zaman koşturur', () => {
  assert.deepEqual(kapsam('pull_request', ['sunucu/gocler/20990101000000_x.sql']), { sunucu: true, istemci: false, ekran: true });
});

test('ci-kapsam: yalnız belge değişince ağır işler atlanır; modül klasöründeki .md çekme isteğinde koşturur', () => {
  assert.deepEqual(kapsam('pull_request', ['belgeler/a.md', 'kurulum/b.txt', 'OKU.md']), HICBIRI);
  // Kural metninin boyunu araclar/kural-metni.test.ts denetler; plan yalnız o metni anan testi seçer.
  assert.deepEqual(kapsam('pull_request', ['CLAUDE.md']), { sunucu: true, istemci: false, ekran: false });
  assert.deepEqual(kapsam('pull_request', ['kurulum/proje-talimati.md']), { sunucu: true, istemci: false, ekran: false });
  assert.deepEqual(kapsam('pull_request', ['istemci/src/moduller/stok/NOT.md']), { sunucu: false, istemci: true, ekran: true });
});

test('ci-kapsam: ana dal, saatlik ve elle koşu yalnız belgeyle de daraltılmaz, boş fark daraltılmaz', () => {
  assert.deepEqual(kapsam('push', ['belgeler/a.md']), HEPSI);
  assert.deepEqual(kapsam('push', ['belgeler/a.md', 'istemci/src/moduller/stok/StokSayfa.tsx']), HEPSI);
  assert.deepEqual(kapsam('workflow_dispatch', ['belgeler/a.md']), HEPSI);
  assert.deepEqual(kapsam('schedule', ['belgeler/a.md']), HEPSI);
  assert.deepEqual(kapsam('pull_request', []), HEPSI);
});

test('ci-kapsam: taşımada eski ve yeni yol birlikte gelir, kontrol.yml farkı --no-renames ile alır', () => {
  assert.deepEqual(kapsam('pull_request', ['belgeler/a.ts', 'sunucu/a.ts']), { sunucu: true, istemci: false, ekran: true });
  assert.deepEqual(kapsam('pull_request', ['istemci/src/moduller/stok/X.tsx', 'istemci/src/ortak/X.tsx']), HEPSI);
  const is = readFileSync(`${KOK}.github/workflows/kontrol.yml`, 'utf8');
  assert.match(is, /degisenler=\$\(git diff --name-only --no-renames "\$taban" HEAD\)/);
});

test('kontrol.yml: ana dalda hiçbir iş iptal edilmez; gönderimde hızlı işler ve Windows, tam küme üç saatte bir ve elle koşuda (4339, 5102)', () => {
  const is = readFileSync(`${KOK}.github/workflows/kontrol.yml`, 'utf8').replaceAll('\r\n', '\n');
  assert.match(is, /^concurrency:\n {2}group: kontrol-\$\{\{ github\.ref == 'refs\/heads\/main' && format\('\{0\}-\{1\}', github\.event_name, github\.sha\) \|\| github\.ref \}\}\n {2}cancel-in-progress: \$\{\{ github\.event_name == 'pull_request' \}\}$/m);
  assert.match(is, /\n {2}schedule:\n {4}- cron: '17 \* \* \* \*'\n/, 'yedek tetik saatte bir');
  assert.match(is, /\n {2}workflow_dispatch:\n/);
  for (const ad of ['kapsam', 'tip', 'denetim', 'lint', 'istemci-test', 'sunucu-test', 'ekran', 'windows', 'windows-butunluk', 'kontrol']) {
    assert.ok(!isBlogu(is, ad).includes('concurrency:'), `${ad} iş düzeyinde iptal grubu taşımamalı`);
  }
  assert.ok(!is.includes('outputs.eski'), 'ana dal ilerleyince atlama düzeni kalktı');
  for (const [ad, cikti] of [['istemci-test', 'istemci'], ['sunucu-test', 'sunucu'], ['ekran', 'ekran']] as const) {
    assert.match(isBlogu(is, ad), new RegExp(`\\n {4}if: needs\\.kapsam\\.outputs\\.${cikti} == 'true' && \\(github\\.event_name != 'push' \\|\\| needs\\.kapsam\\.outputs\\.tam == 'true'\\)\\n`), `${ad} gönderimde yalnız tam koşuda`);
  }
  // Windows her ana dal commit'inde koşar: her commit'in kendi Windows sonucu vardır (3018 a).
  assert.match(isBlogu(is, 'windows'), /\n {4}if: needs\.kapsam\.outputs\.windows == 'true'\n/);
  const kontrol = isBlogu(is, 'kontrol');
  assert.match(kontrol, /\n {4}if: always\(\)\n/, 'toplayıcı her koşuda');
  assert.match(kontrol, /any\(\.\[\]; \.result == "cancelled"\)/, 'elle iptal de kırmızı');
});

test('kontrol.yml: gönderimde üç saatlik dilimin ilk birleşmesi tam koşar; zamanlı koşu ucu etiketliyse atlar, etiket okunamazsa düşer; aynı commit tam koşuyorsa saatlik koşu beklemeden atlar (4339, 5102)', () => {
  const is = readFileSync(`${KOK}.github/workflows/kontrol.yml`, 'utf8').replaceAll('\r\n', '\n');
  const satirlar = isBlogu(is, 'kapsam').split('\n');
  const bas = satirlar.findIndex((s) => s === '      - id: sec');
  const run = satirlar.findIndex((s, i) => i > bas && s === '        run: |');
  assert.ok(bas >= 0 && run > bas, 'sec adımı yok');
  const son = satirlar.findIndex((s, i) => i > run && s.startsWith('      - '));
  // Adımın yalnız olaya göre karar veren başı (fark alınmadan önceki case bloğu) koşulur.
  const betik = satirlar.slice(run + 1, son).map((s) => s.slice(10)).join('\n');
  const karar = betik.slice(0, betik.indexOf('esac') + 4);
  const kok = mkdtempSync(join(tmpdir(), 'kapsam-saatlik-'));
  try {
    const git = (cwd: string, ...a: string[]): string => {
      const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd, encoding: 'utf8' });
      assert.equal(r.status, 0, r.stderr);
      return r.stdout.trim();
    };
    // Commit zamanı sabit verilir: karar yalnız birleşme commit'i ile ilk ebeveyninin zamanına bakar.
    const commit = (cwd: string, mesaj: string, an: string): void => {
      const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', mesaj],
        { cwd, encoding: 'utf8', env: { ...process.env, GIT_COMMITTER_DATE: an, GIT_AUTHOR_DATE: an } });
      assert.equal(r.status, 0, r.stderr);
    };
    const uzak = join(kok, 'uzak');
    const yerel = join(kok, 'yerel');
    git(kok, 'init', '-q', '--bare', uzak);
    git(kok, 'init', '-q', yerel);
    commit(yerel, 'bir', '2026-01-01T09:05:00Z');
    git(yerel, 'remote', 'add', 'origin', uzak);
    const dosya = join(kok, 'sec.sh');
    writeFileSync(dosya, `set -eo pipefail\n${karar}\n`);
    let sha = git(yerel, 'rev-parse', 'HEAD');
    // Sahte gh: adresi kaydeder, hazır cevabı ve çıkış kodunu verir.
    const sahte = join(kok, 'sahte');
    const cevap = join(kok, 'cevap');
    const adres = join(kok, 'adres');
    mkdirSync(sahte);
    writeFileSync(join(sahte, 'gh'), `#!/bin/sh\nprintf '%s' "$2" > '${adres}'\ncat '${cevap}'\nexit "\${GH_KOD:-0}"\n`, { mode: 0o755 });
    const kosular = (...workflow_runs: object[]): void => writeFileSync(cevap, JSON.stringify({ workflow_runs }));
    kosular();
    let gunluk = '';
    const kos = (olay: string, ghKodu = '0'): { status: number | null; cikti: string } => {
      const cikti = join(kok, `cikti-${olay}`);
      writeFileSync(cikti, '');
      const r = spawnSync('bash', [dosya], { cwd: yerel, encoding: 'utf8', env: {
        ...process.env, PATH: `${sahte}:${process.env['PATH'] ?? ''}`, GH_KOD: ghKodu, DEPO: 'o/d', KOSU: '50', OLAY: olay, SHA: sha, GITHUB_OUTPUT: cikti } });
      gunluk = r.stdout;
      return { status: r.status, cikti: readFileSync(cikti, 'utf8') };
    };
    assert.notEqual(kos('push').status, 0, 'önceki commit okunamazsa iş düşer, tam küme sessizce atlanmaz');
    commit(yerel, 'iki', '2026-01-01T11:40:00Z');
    sha = git(yerel, 'rev-parse', 'HEAD');
    assert.deepEqual(kos('push'), { status: 0, cikti: 'tam=false\nsunucu=true\nistemci=true\nekran=true\n' }, 'aynı üç saatlik dilimde ikinci birleşme tam koşmaz');
    commit(yerel, 'uc', '2026-01-01T12:02:00Z');
    assert.deepEqual(kos('push'), { status: 0, cikti: 'tam=true\nsunucu=true\nistemci=true\nekran=true\n' }, 'yeni dilimin ilk birleşmesi tam koşar');
    sha = git(yerel, 'rev-parse', 'HEAD');
    assert.deepEqual(kos('schedule'), { status: 0, cikti: 'sunucu=true\nistemci=true\nekran=true\n' }, 'etiketsiz uç tam koşar');

    const kosar = { status: 0, cikti: 'sunucu=true\nistemci=true\nekran=true\n' };
    const atlar = { status: 0, cikti: 'sunucu=false\nistemci=false\nekran=false\n' };
    const elle = { id: 40, head_sha: sha, head_branch: 'main', event: 'workflow_dispatch', status: 'in_progress' };
    for (const status of ['in_progress', 'queued', 'waiting', 'pending', 'requested']) {
      kosular({ ...elle, status });
      assert.deepEqual(kos('schedule'), atlar, `elle koşu ${status}: saatlik koşu ağır işleri açmaz (5102)`);
      assert.match(gunluk, /tam koşusu sürüyor \(40\)/, 'beklenen koşunun numarası günlükte');
    }
    assert.equal(readFileSync(adres, 'utf8'), `repos/o/d/actions/workflows/kontrol.yml/runs?head_sha=${sha}&branch=main&per_page=100`, 'yalnız bu iş akışı');
    kosular({ ...elle, id: 41, status: 'completed' }, { ...elle, id: 42, event: 'push' });
    assert.deepEqual(kos('schedule'), atlar, 'dilimin ilk gönderimi tam koşudur');
    for (const [ad, k] of [['biten', { status: 'completed' }], ['saatlik', { event: 'schedule' }], ['kendisi', { id: 50 }],
      ['başka dal', { head_branch: 'is-dali' }], ['başka commit', { head_sha: 'f'.repeat(40) }], ['çekme isteği', { event: 'pull_request' }]] as const) {
      kosular({ ...elle, ...k });
      assert.deepEqual(kos('schedule'), kosar, `${ad} koşu beklenmez`);
    }
    kosular(elle);
    assert.deepEqual(kos('schedule', '1'), kosar, 'istek hata verirse koşar');
    assert.match(gunluk, /Süren koşular okunamadı/);
    for (const metin of ['', '<html>', '{}', '{"workflow_runs":null}', '[]']) {
      writeFileSync(cevap, metin);
      assert.deepEqual(kos('schedule'), kosar, `beklenmeyen cevap koşturur: ${metin}`);
    }
    kosular({ ...elle, event: 'push' });
    commit(yerel, 'dort', '2026-01-01T12:30:00Z');
    assert.deepEqual(kos('push').cikti.split('\n')[0], 'tam=false');
    sha = git(yerel, 'rev-parse', 'HEAD');
    kosular({ ...elle, head_sha: sha, event: 'push' });
    assert.deepEqual(kos('schedule'), kosar, 'dilimin sonraki gönderimi tam koşu değildir');
    kosular({ ...elle, head_sha: sha });
    assert.deepEqual(kos('workflow_dispatch'), kosar, 'elle koşu süren koşuyu beklemez');
    assert.match(betik, /timeout 30 gh api /, 'yanıt vermeyen istek kapsam işini düşürmez');
    git(yerel, 'tag', '-a', 'windows-yesil/20990101-0000-x', '-m', 'm', sha);
    git(yerel, 'push', '-q', 'origin', '--tags');
    assert.deepEqual(kos('schedule'), { status: 0, cikti: 'sunucu=false\nistemci=false\nekran=false\n' }, 'etiketli uç tekrar koşmaz');
    assert.deepEqual(kos('workflow_dispatch'), { status: 0, cikti: 'sunucu=true\nistemci=true\nekran=true\n' }, 'elle koşu her zaman tam');
    git(yerel, 'remote', 'set-url', 'origin', join(kok, 'yok'));
    assert.notEqual(kos('schedule').status, 0, 'etiket listesi okunamazsa iş düşer');
  } finally {
    rmSync(kok, { recursive: true, force: true });
  }
});

test('kontrol.yml: ağır işlerin parçaları plandan; Windows birleşimi plana, ana dalda tam kümeye eşit (3018 a, 3310 a)', () => {
  const is = readFileSync(`${KOK}.github/workflows/kontrol.yml`, 'utf8').replaceAll('\r\n', '\n');
  const kapsam = isBlogu(is, 'kapsam');
  assert.match(kapsam, /node araclar\/ci-plan\.ts plan --olay "\$OLAY" --cikti ci-plan --sureler \.ci-sureler\/sureler\.json/);
  for (const [ad, cikti] of [['istemci-test', 'istemci'], ['sunucu-test', 'sunucu'], ['ekran', 'ekran'], ['windows', 'windows']] as const) {
    assert.match(kapsam, new RegExp(`\\n {6}${cikti}: \\$\\{\\{ steps\\.es\\.outputs\\.onceki == '' && steps\\.plan\\.outputs\\.${cikti} \\|\\| 'false' \\}\\}\\n`), `${cikti} çıktısı plandan, sayılan koşuda kapalı`);
    assert.match(isBlogu(is, ad), new RegExp(`\\n {8}parca: \\$\\{\\{ fromJSON\\(needs\\.kapsam\\.outputs\\.${cikti}_matris\\) \\}\\}\\n`), `${ad} matrisi plandan`);
    assert.match(isBlogu(is, ad), /\n {10}name: ci-plan\n {10}path: ci-plan\n/, `${ad} planı indirir`);
  }
  assert.match(isBlogu(is, 'sunucu-test'), /\n {6}TMIV2_TEST_DOSYALARI: ci-plan\/sunucu-\$\{\{ matrix\.parca \}\}\.txt\n/);
  const blok = isBlogu(is, 'windows');
  assert.match(blok, /\n {4}if: needs\.kapsam\.outputs\.windows == 'true'\n/);
  assert.match(blok, /mapfile -t benim < <\(tr -d '\\r' < "ci-plan\/windows-\$PARCA\.txt" \| grep -v '\^\$'\)/, 'parça yalnız plandaki dosyalarını koşar');
  assert.match(blok, /\[ "\$\{#benim\[@\]\}" -gt 0 \] \|\| \{ echo "Parça \$PARCA boş"; exit 1; \}/, 'boş parça kırmızı');
  assert.match(blok, /printf '%s\\n' "\$\{benim\[@\]\}" > "windows-parca-\$PARCA\.txt"/, 'koşan liste dosyaya yazılır');
  assert.match(blok, /\n {10}TMIV2_TEST_DOSYALARI="windows-parca-\$PARCA\.txt" node [^\n]*\\\n {12}araclar\/test-sirali\.ts tap sure-rapor\.txt 2>&1 \| tee sunucu-test-cikti\.txt\n {10}test "\$\{PIPESTATUS\[0\]\}" -eq 0\n/, 'yüklenen liste koşan listedir');
  assert.match(blok, /name: windows-parca-\$\{\{ matrix\.parca \}\}\n {10}path: windows-parca-\$\{\{ matrix\.parca \}\}\.txt\n {10}if-no-files-found: error\n/);
  assert.ok(!/- name: Parçanın koştuğu dosya listesi\n {8}if:/.test(blok), 'liste yalnız yeşil parçada yüklenir (varsayılan koşul)');
  assert.match(blok, /grep -qx '# skipped 0'[^\n]*grep -qx '# todo 0'/, 'atlanan test kırmızı');
  for (const ad of ['sunucu-test', 'windows']) {
    assert.match(isBlogu(is, ad), /- name: Dosya süreleri\n {8}if: always\(\) && github\.ref == 'refs\/heads\/main'\n/, `${ad}: kesilen parçanın ölçüsü de yüklenir (5308)`);
  }
  const butun = isBlogu(is, 'windows-butunluk');
  assert.match(butun, /\[ -s "parcalar\/windows-parca-\$p\.txt" \] \|\| \{/, 'her parçanın listesi aranır');
  assert.match(butun, /tekrar=\$\(uniq -d kosan\.txt\)/, 'iki parçada koşan dosya kırmızı');
  assert.match(butun, /diff plan\.txt kosan\.txt \|\|/, 'birleşim plana eşit');
  assert.match(butun, /else\n {12}diff tam\.txt plan\.txt \|\|/, 'ana dalda plan tam kümeye eşit');
  assert.match(butun, /sunucu\/cekirdek\/\*\*\/\*\.test\.ts' 'sunucu\/moduller\/stok\/\*\*\/\*\.test\.ts'\n {12}'sunucu\/moduller\/uretim-emirleri\/\*\*\/\*\.test\.ts' 'sunucu\/moduller\/plan\/\*\*\/\*\.test\.ts'\)/, 'aynı desenler');
});

test('kontrol.yml: sıra denetimi yalnız çekme isteğinde, iki tohumla, her tohum iki makinede aynı anda, temiz veritabanıyla; toplayıcı bekler (4237, 4243-4)', () => {
  const is = readFileSync(`${KOK}.github/workflows/kontrol.yml`, 'utf8').replaceAll('\r\n', '\n');
  const blok = isBlogu(is, 'sira');
  assert.match(blok, /\n {4}if: \(github\.event_name == 'pull_request' \|\| github\.event_name == 'merge_group'\) && /, 'ana dalda koşmaz');
  assert.match(blok, /git diff --name-only --no-renames HEAD\^1 HEAD/);
  assert.match(blok, /\n {6}matrix:\n {8}kosu: \[1, 2\]\n {8}parca: \['1\/2', '2\/2'\]\n/, 'iki koşunun iki parçası ayrı makinede');
  assert.match(blok, /\n {6}fail-fast: false\n/, 'bir koşu kırmızıysa öteki yarıda kesilmez');
  assert.match(blok, /DROP DATABASE IF EXISTS \$TMIV2_PG_TEST_DATABASE WITH \(FORCE\)/);
  // Sıra işi testleri tek tek ve sırayla koşar; denetim noktası sunucu-test işindeki gibi seyrek tutulur (4339).
  assert.match(blok, /-c "ALTER SYSTEM SET max_wal_size = '4GB'"/);
  assert.match(blok, /TMIV2_TESLIM_SIRA_TOHUMU=\$tohum node araclar\/ci-sira\.ts \$\{\{ matrix\.parca \}\} < "\$RUNNER_TEMP\/degisenler\.txt"/);
  assert.match(blok, /\n {10}tohum=\$\(\( \(GITHUB_RUN_ID \* 2 \+ \$\{\{ matrix\.kosu \}\}\) % 1073741824 \)\)\n/, 'bir koşunun iki parçası aynı tohumu alır');
  assert.doesNotMatch(blok, /\bRANDOM\b/, 'tohum makinede üretilmez');
  assert.match(isBlogu(is, 'kontrol'), /\n {4}needs: \[[^\]]*\bsira\b[^\]]*\]\n/, 'toplayıcı sıra işini bekler');
});

test('kontrol.yml: Windows tam kümesinin desenleri plan aracıyla aynı', async () => {
  const { WINDOWS_DESENLERI } = await import('./ci-plan.ts');
  const butun = isBlogu(readFileSync(`${KOK}.github/workflows/kontrol.yml`, 'utf8').replaceAll('\r\n', '\n'), 'windows-butunluk');
  for (const d of WINDOWS_DESENLERI) assert.ok(butun.includes(`'${d}'`), d);
});

function isBlogu(is: string, ad: string): string {
  const bas = is.indexOf(`\n  ${ad}:\n`);
  assert.ok(bas >= 0, `${ad} işi yok`);
  const sonraki = is.slice(bas + 1).search(/\n {2}[a-z-]+:\n/);
  return sonraki === -1 ? is.slice(bas) : is.slice(bas, bas + 1 + sonraki);
}

test('kontrol.yml: Windows yeşili etiketi yalnız ana dalda, tam küme koşusunda, Windows ve kontrol yeşilken, zorlamasız (2964, 4339)', () => {
  const is = readFileSync(`${KOK}.github/workflows/kontrol.yml`, 'utf8').replaceAll('\r\n', '\n');
  const blok = isBlogu(is, 'windows-yesil');
  assert.match(blok, /\n {4}needs: \[kapsam, windows, windows-butunluk, kontrol\]\n/);
  for (const kosul of ["needs.windows.result == 'success'", "needs['windows-butunluk'].result == 'success'", "needs.kontrol.result == 'success'", "github.ref == 'refs/heads/main'",
    "(github.event_name == 'schedule' || github.event_name == 'workflow_dispatch'\n        || (github.event_name == 'push' && needs.kapsam.outputs.tam == 'true'))"]) assert.ok(blok.includes(kosul), kosul);
  assert.match(blok, /\n {4}if: >-\n {6}!cancelled\(\)\n/, 'durum işlevi yoksa örtük success() atlanan atada (sira) yeşil koşuyu da atlar');
  assert.ok(!/always\(\)|failure\(\)|[^!]cancelled\(\)/.test(blok), 'iptal ya da kırmızı koşuda iş açılmamalı');
  assert.match(blok, /\n {4}permissions:\n {6}contents: write\n {4}steps:/);
  assert.match(is, /\npermissions:\n {2}contents: read\n {2}pull-requests: read\n\n/, 'üst düzey yetki yalnız okuma');
  const yazanlar = is.split('\n').filter((s) => /:\s*write\b/.test(s));
  assert.deepEqual(yazanlar, ['      contents: write'], 'yazma yetkisi tek satır');
  assert.equal(is.split('\n').filter((s) => /^ {4}permissions:/.test(s)).length, 2, 'iş düzeyi yetki yalnız etiket ve kapsam işinde');
  assert.match(isBlogu(is, 'kapsam'), /\n {4}permissions:\n {6}contents: read\n {6}actions: read\n {4}#/, 'kapsam yalnız okur');
  assert.ok(!/--force|\s-f\b|\+refs|tag -d|--delete/.test(blok), 'zorla gönderme ya da etiket silme yok');
});

test('windows-yesil adımı: commit başına bir etiket, yeniden koşu ikinci açmaz, var olan ad yeniden yazılmaz', () => {
  const is = readFileSync(`${KOK}.github/workflows/kontrol.yml`, 'utf8').replaceAll('\r\n', '\n');
  const satirlar = isBlogu(is, 'windows-yesil').split('\n');
  const bas = satirlar.findIndex((s) => s === '        run: |');
  assert.ok(bas >= 0, 'run bloğu yok');
  const betik = satirlar.slice(bas + 1).filter((s) => s.startsWith('          ') || s === '').map((s) => s.slice(10)).join('\n');
  const kok = mkdtempSync(join(tmpdir(), 'windows-yesil-'));
  try {
    const git = (cwd: string, ...a: string[]): string => {
      const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd, encoding: 'utf8' });
      assert.equal(r.status, 0, r.stderr);
      return r.stdout.trim();
    };
    const uzak = join(kok, 'uzak');
    const yerel = join(kok, 'yerel');
    git(kok, 'init', '-q', '--bare', uzak);
    git(kok, 'init', '-q', yerel);
    git(yerel, 'commit', '-q', '--allow-empty', '-m', 'bir');
    git(yerel, 'remote', 'add', 'origin', uzak);
    git(yerel, 'push', '-q', 'origin', 'HEAD:refs/heads/main');
    const sha = git(yerel, 'rev-parse', 'HEAD');
    const dosya = join(kok, 'adim.sh');
    writeFileSync(dosya, betik);
    const kos = (s: string): ReturnType<typeof spawnSync> => spawnSync('bash', [dosya], {
      cwd: yerel, encoding: 'utf8', env: { ...process.env, SHA: s, KOSU: 'yerel', GITHUB_STEP_SUMMARY: join(kok, 'ozet') },
    });
    const etiketler = (): string[] => git(yerel, 'ls-remote', '--tags', 'origin').split('\n').filter(Boolean);
    assert.equal(kos(sha).status, 0);
    // Çok etiketle yeniden koşu: borudaki erken çıkış (SIGPIPE) "etiketli değil" sanılıp kırmızı bitmemeli.
    const dolgu = Array.from({ length: 3000 }, (_, i) => `create refs/tags/windows-yesil/99999999-0000-${String(i).padStart(4, '0')} ${sha}`);
    const r = spawnSync('git', ['update-ref', '--stdin'], { cwd: yerel, input: dolgu.join('\n') + '\n', encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    git(yerel, 'push', '-q', 'origin', 'refs/tags/windows-yesil/99999999-*:refs/tags/windows-yesil/99999999-*');
    for (let i = 0; i < 3; i++) assert.equal(kos(sha).status, 0, 'çok etiketle yeniden koşu');
    git(yerel, 'push', '-q', 'origin', '--delete', ...dolgu.map((d) => d.split(' ')[1] ?? ''));
    const ilk = etiketler();
    assert.equal(ilk.length, 2, ilk.join('\n'));
    assert.match(ilk[1] ?? '', new RegExp(`^${sha}\trefs/tags/windows-yesil/\\d{8}-\\d{4}-${sha.slice(0, 8)}\\^\\{\\}$`));
    const ad = (ilk[0] ?? '').split('\t')[1] ?? '';
    git(yerel, 'commit', '-q', '--allow-empty', '-m', 'iki');
    const yeni = git(yerel, 'rev-parse', 'HEAD');
    git(yerel, 'push', '-q', 'origin', 'HEAD:refs/heads/main');
    git(yerel, 'push', '-q', 'origin', `--delete`, ad);
    git(yerel, 'tag', '-a', ad.replace('refs/tags/', ''), '-f', '-m', 'baska', yeni);
    git(yerel, 'push', '-q', 'origin', ad);
    git(yerel, 'tag', '-d', ad.replace('refs/tags/', ''));
    assert.notEqual(kos(sha).status, 0, 'aynı adda başka commit gösteren etiket yeniden yazılmamalı');
    assert.ok(etiketler().some((s) => s === `${yeni}\t${ad}^{}`));
  } finally {
    rmSync(kok, { recursive: true, force: true });
  }
});

test('kontrol.yml: daha önce yeşil biten koşuya yalnız hedefi ana dal olan çekme isteğinde bakılır; arama düşerse testler koşar (5102)', () => {
  const is = readFileSync(`${KOK}.github/workflows/kontrol.yml`, 'utf8').replaceAll('\r\n', '\n');
  const kapsam = isBlogu(is, 'kapsam');
  assert.match(kapsam, /\n {6}- id: es\n {8}name: [^\n]+\n {8}if: github\.event_name == 'pull_request' && github\.base_ref == 'main'\n {8}continue-on-error: true\n {8}timeout-minutes: 2\n/);
  assert.ok(kapsam.indexOf('- id: es') > kapsam.indexOf('- id: plan'), 'plan önce kurulur: kayıt planla karşılaştırılır');
  for (const ad of ['tip', 'denetim', 'lint']) assert.ok(!/onceki|\n {4}if:/.test(isBlogu(is, ad)), `${ad} sayılan koşuda da koşar`);
});

test('kontrol.yml: toplayıcının adı yalnız hedefi ana dal olan istekte ve öteki olaylarda kontrol; ana dal koruması bu ada bakar (5102)', () => {
  const is = readFileSync(`${KOK}.github/workflows/kontrol.yml`, 'utf8').replaceAll('\r\n', '\n');
  assert.match(isBlogu(is, 'kontrol'),
    /\n {4}name: \$\{\{ github\.event_name == 'pull_request' && github\.base_ref != 'main' && 'kontrol-onden' \|\| 'kontrol' \}\}\n/);
  assert.equal(is.split('\n').filter((s) => /^ {4}name: /.test(s)).length, 1, 'başka iş kontrol adını alamaz');
});

test('kontrol.yml: sayılan koşu işaretlenir ve kayıt bırakmaz; kayıt kapıdan sonra ayrı iştedir (5102)', () => {
  const is = readFileSync(`${KOK}.github/workflows/kontrol.yml`, 'utf8').replaceAll('\r\n', '\n');
  assert.match(isBlogu(is, 'onceki-kosudan'), /\n {4}needs: kapsam\n {4}if: needs\.kapsam\.outputs\.onceki != ''\n/);
  const kayit = isBlogu(is, 'yesil-kayit');
  assert.match(kayit, /\n {4}if: \$\{\{ !cancelled\(\) && github\.event_name == 'pull_request' && needs\.kontrol\.result == 'success' && needs\.kapsam\.outputs\.onceki == '' \}\}\n {4}continue-on-error: true\n/);
  assert.ok(!/yesil-kayit|onceki-kosudan/.test(isBlogu(is, 'kontrol').split('\n').find((s) => s.startsWith('    needs:')) ?? ''), 'kapı kaydı beklemez');
  // Kayıt parçanın çıktısından sayılır; dosya listesi adımı düşen parçada koşmaz, hatası da parçayı düşürmez.
  for (const [ad, on] of [['sunucu-test', 'sunucu'], ['istemci-test', 'istemci'], ['ekran', 'ekran'], ['windows', 'windows']] as const) {
    const blok = isBlogu(is, ad);
    assert.match(blok, new RegExp(`- name: Koşan dosyalar\\n {8}if: github\\.event_name == 'pull_request'\\n {8}continue-on-error: true\\n {8}shell: bash\\n {8}run: node araclar/ci-agac-es\\.ts kosan ${on} [^\\n]*"kosan/${on}-\\$\\{\\{ matrix\\.parca \\}\\}\\.txt"\\n`), ad);
    assert.ok(blok.includes(`name: kosan-${on}-\${{ matrix.parca }}\n`), ad);
  }
  // Boruda ilk komutun düşmesi yalnız pipefail ile görülür; GitHub onu `shell: bash` yazılınca açar.
  for (const [ad, komut] of [['sunucu-test', 'npm run test:sunucu 2>&1 | tee'], ['istemci-test', 'npm run test:istemci -- "${dosyalar[@]}" 2>&1 | tee']] as const) {
    const blok = isBlogu(is, ad);
    const adim = blok.split('\n      - ').find((a) => a.includes(komut));
    assert.ok(adim?.includes('\n        shell: bash\n'), ad);
  }
});
