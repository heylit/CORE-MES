import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { EKRAN_SINIRI, ekranAdimlari, ekranOrtami, ekranSuzgeci, korumaCiktisiniAyir, korumaDenetimiKos, korumaSatirlari, rotaHaritasi, yerelEkranSecimi } from './teslim-ci-adimlari.ts';
import { kumeSecenekleri, sonucMetni, sonucOku, vtDenetle } from './teslim-vt.ts';

const MODULLER = new Set(['uretim-emirleri', 'plan', 'stok']);

test('yerelEkranSecimi (3932): değişen ekran testi, modülün sayfasını açan ve modül adıyla başlayan test; ilgisiz ve modülsüz test girmez', () => {
  const icerikler = new Map([
    ['ekran-testleri/adim-matrisi.spec.ts', "await sayfa.goto(yol);"],
    ['ekran-testleri/uretim-emirleri.spec.ts', "await ac('/stok');"],
    ['ekran-testleri/uretim-emri-parti.spec.ts', "await ac('/uretim-emirleri/1');"],
    ['ekran-testleri/stok.spec.ts', "await ac('/stok');"],
    ['ekran-testleri/sayfalar.spec.ts', 'for (const s of liste) await ac(s.yol);'],
    ['ekran-testleri/hucre.spec.ts', "await ac('/adim-durumu?mercek=hazirlik');"],
  ]);
  const rotalar = rotaHaritasi(new Map([['uretim-emirleri', "export const r = [{ yol: '/adim-durumu', ekran: A }, { yol: '/uretim-emirleri/:id', ekran: B }];"]]));
  assert.deepEqual([...(rotalar.get('adim-durumu') ?? [])], ['uretim-emirleri']);
  const s = yerelEkranSecimi(['ekran-testleri/adim-matrisi.spec.ts', 'istemci/src/moduller/uretim-emirleri/AdimMatrisi.tsx'], icerikler, MODULLER, rotalar);
  assert.deepEqual(s, { dosyalar: ['ekran-testleri/adim-matrisi.spec.ts', 'ekran-testleri/hucre.spec.ts', 'ekran-testleri/uretim-emirleri.spec.ts', 'ekran-testleri/uretim-emri-parti.spec.ts'], atlanan: 0, listeli: 1, ortak: [] });
  // Rota kaydı verilmezse klasör adı olmayan yol modüle bağlanmaz.
  assert.ok(!yerelEkranSecimi(['istemci/src/moduller/uretim-emirleri/AdimMatrisi.tsx'], icerikler, MODULLER).dosyalar.includes('ekran-testleri/hucre.spec.ts'));
  assert.deepEqual(yerelEkranSecimi(['sunucu/moduller/stok/kurallar.ts'], icerikler, MODULLER).dosyalar, ['ekran-testleri/stok.spec.ts', 'ekran-testleri/uretim-emirleri.spec.ts']);
  assert.deepEqual(yerelEkranSecimi(['belgeler/adr/README.md'], icerikler, MODULLER).dosyalar, []);
});

test('yerelEkranSecimi (3932, Test hat 3): sayfa listeli test listesinde değişen modülün yolu varsa girer, yoksa sayılır', () => {
  const icerikler = new Map([
    ['ekran-testleri/erisilebilirlik.spec.ts', "const SAYFALAR = ['/stok', '/sevkiyat'];\nfor (const yol of SAYFALAR) await ac(yol);"],
    ['ekran-testleri/sayfalar.spec.ts', "const S = ['/plan'];\nfor (const s of S) await ac(s);"],
  ]);
  assert.deepEqual(yerelEkranSecimi(['istemci/src/moduller/stok/Stok.tsx'], icerikler, MODULLER), { dosyalar: ['ekran-testleri/erisilebilirlik.spec.ts'], atlanan: 0, listeli: 1, ortak: [] });
  assert.deepEqual(yerelEkranSecimi(['belgeler/x.md'], icerikler, MODULLER).listeli, 2);
  // Modül dışı arayüz dosyası seçime girmez, uyarı için listelenir; modül dosyası listelenmez.
  const ortak = yerelEkranSecimi(['istemci/src/ortak/tasarim.css', 'paylasilan/sozlesme.ts', 'istemci/src/moduller/stok/a.tsx', 'sunucu/ana.ts'], icerikler, MODULLER).ortak;
  assert.deepEqual(ortak, ['istemci/src/ortak/tasarim.css', 'paylasilan/sozlesme.ts']);
});

test('korumaSatirlari (3932, Test hat 3): gerçek veri ve tanınmayan hata kırmızı; yalnız korumalı yol uyarısı geçer', () => {
  const t = 'b8a9a2181';
  assert.equal(korumaSatirlari({ veri: ['Gerçek veri deseni (IBAN) a.ts'], korumali: [], diger: [] }, t).kirmizi, true);
  assert.equal(korumaSatirlari({ veri: [], korumali: [], diger: ['koruma denetimi koşmadı'] }, t).kirmizi, true);
  const uyari = korumaSatirlari({ veri: [], korumali: ['Korumalı dosya değişti'], diger: [] }, t);
  assert.equal(uyari.kirmizi, false);
  assert.deepEqual(uyari.satirlar.map((x) => x.split(' ')[0]), ['UYARI', 'GEÇTİ']);
  assert.deepEqual(korumaSatirlari({ veri: ['Gerçek veri deseni (IBAN) a.ts'], korumali: [], diger: [] }, t).satirlar, ['KIRMIZI koruma denetimi: Gerçek veri deseni (IBAN) a.ts']);
});

test('yerelEkranSecimi: sınırı aşan seçimde yalnız değişen ekran testleri koşar, kalanı sayılır', () => {
  const icerikler = new Map<string, string>(Array.from({ length: EKRAN_SINIRI + 1 }, (_, i) => [`ekran-testleri/plan-${String(i)}.spec.ts`, "await ac('/plan');"]));
  icerikler.set('ekran-testleri/kokpit.spec.ts', "await ac('/plan/kokpit');");
  const s = yerelEkranSecimi(['istemci/src/moduller/plan/Kokpit.tsx', 'ekran-testleri/kokpit.spec.ts'], icerikler, MODULLER);
  assert.deepEqual(s, { dosyalar: ['ekran-testleri/kokpit.spec.ts'], atlanan: EKRAN_SINIRI + 1, listeli: 0, ortak: [] });
});

test('ekranSuzgeci CI ile aynı düzenli ifadeyi kurar; ekran adımları CI sırasıyla, seçim boşsa adım yok', () => {
  assert.deepEqual(ekranSuzgeci(['ekran-testleri/adim-matrisi.spec.ts']), ['[\\/]adim-matrisi\\.spec\\.ts$']);
  assert.ok(new RegExp(ekranSuzgeci(['ekran-testleri/stok.spec.ts'])[0]!).test('/a/ekran-testleri/stok.spec.ts'));
  assert.ok(!new RegExp(ekranSuzgeci(['ekran-testleri/stok.spec.ts'])[0]!).test('/a/ekran-testleri/stok-sayfa.spec.ts'));
  assert.deepEqual(ekranAdimlari([]), []);
  assert.deepEqual(ekranAdimlari(['ekran-testleri/stok.spec.ts']).map((a) => a.ad), ['örnek veri (npm run ekran:hazirla)', 'arkon derlemesi', 'istemci derlemesi', 'ekran testleri (1 dosya)']);
  const o = ekranOrtami({ TMIV2_PG_PORT: '5', TMPDIR: '/tmp' }, '/d/tmp', '/usr/bin/chrome');
  assert.deepEqual(o, { TMIV2_PG_PORT: '5', CI: '1', TMIV2_EKRAN_YALITIM: '1', TMPDIR: '/d/tmp', TMP: '/d/tmp', TEMP: '/d/tmp', TMIV2_EKRAN_TARAYICI: '/usr/bin/chrome' });
  assert.equal(ekranOrtami({}, '/d/tmp', null)['TMIV2_EKRAN_TARAYICI'], undefined);
});

test('kumeSecenekleri (5278): bağlantı sınırı yalnız ekran testlerinde yükselir; sunucu testleri ve göçler CI gibi varsayılan sınırla koşar', () => {
  const sunucu = kumeSecenekleri(5, '/d/kume', false, 'linux');
  assert.ok(!sunucu.some((s) => s.includes('max_connections')));
  assert.deepEqual(kumeSecenekleri(5, '/d/kume', true, 'linux').filter((s) => !sunucu.includes(s)), ['-c max_connections=300']);
  assert.deepEqual(sunucu.filter((s) => !kumeSecenekleri(5, '/d/kume', false, 'win32').includes(s)), ['-k /d/kume']);
  const ci = readFileSync(join(import.meta.dirname, '..', '.github', 'workflows', 'kontrol.yml'), 'utf8');
  assert.equal(ci.match(/max_connections/g)?.length, 1);
  assert.match(ci, /ALTER SYSTEM SET max_connections = 300/);
});

test('korumaCiktisiniAyir: gerçek veri ve korumalı yol ayrılır, değer içermeyen başka hata ayrı kalır', () => {
  const s = korumaCiktisiniAyir('::error::Gerçek veri deseni (ipv4) a.ts\n::error::Korumalı dosya gövdede anılmıyor (onay kartı dosyayı anmalı): CLAUDE.md\n::error::baska\nnot\n');
  assert.deepEqual(s, { veri: ['Gerçek veri deseni (ipv4) a.ts'], korumali: ['Korumalı dosya gövdede anılmıyor (onay kartı dosyayı anmalı): CLAUDE.md'], diger: ['baska'] });
});

test('vt sonucu (3932): koruma alanı yazılır ve okunur; koruma denetimi koşmamış eski sonuç uyarı verir', () => {
  const sha = 'a'.repeat(64);
  const yeni = sonucOku(sonucMetni({ pg: 18, yamalar: [sha], gecti: true, koruma: true }, []));
  assert.equal(yeni?.koruma, true);
  assert.deepEqual(vtDenetle(yeni, [sha]), []);
  const eski = sonucOku(sonucMetni({ pg: 18, yamalar: [sha], gecti: true }, []));
  assert.deepEqual(vtDenetle(eski, [sha]).map((b) => `${b.duzey} ${b.etiket}`), ['uyari vt-koruma']);
});

// #2597'deki durum: test dosyasına eklenen nokta ayraçlı tutar CI'da IPv4 deseni sayıldı. Denetim tabanın dosyalarıyla koşar.
test('korumaDenetimiKos (3932): tabanın koruma dosyalarıyla koşar, eklenen IPv4 desenini yakalar, yama denetimi gevşetemez', () => {
  const kok = mkdtempSync(join(tmpdir(), 'teslim-koruma-'));
  const git = (...a: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@yerel', ...a], { cwd: join(kok, 'agac'), encoding: 'utf8' });
  try {
    mkdirSync(join(kok, 'agac', 'araclar'), { recursive: true });
    for (const f of ['koruma.ts', 'koruma-denetimi.ts', 'koruma-izin.json']) {
      writeFileSync(join(kok, 'agac', 'araclar', f), readFileSync(join(import.meta.dirname, f)));
    }
    writeFileSync(join(kok, 'agac', 'a.ts'), 'export const a = 1;\n');
    git('init', '-q', '-b', 'main');
    git('add', '-A');
    git('commit', '-q', '-m', 'taban');
    const taban = git('rev-parse', 'HEAD').trim();
    // #2597'deki nokta ayraçlı tutar; çalışırken kurulur ki bu dosyanın kendisi desene takılmasın.
    writeFileSync(join(kok, 'agac', 'a.ts'), `export const tutar = '${['1', '044', '000', '000'].join('.')}';\n`);
    // Yama koruma betiğini her şeyi geçirecek biçimde değiştirse de taban sürümü koşar.
    writeFileSync(join(kok, 'agac', 'araclar', 'koruma-denetimi.ts'), 'console.log("gecti");\n');
    git('commit', '-q', '-am', 'yama');
    const s = korumaDenetimiKos(join(kok, 'agac'), taban, join(kok, 'gecici'), '', { PATH: process.env['PATH'] ?? '' });
    assert.notEqual(s.kod, 0);
    assert.ok(s.veri.some((v) => v.includes('a.ts')), JSON.stringify(s));
    assert.ok(s.korumali.length > 0, 'araclar/ korumalı yoldur, gövde boş');
  } finally {
    rmSync(kok, { recursive: true, force: true });
  }
});
