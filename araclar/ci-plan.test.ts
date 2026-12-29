import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { akisModulleri, bol, ekranModulleri, onYuklemeyeUlasir, ekranSureleri, PARCA, planKur, secimHesapla, sureleriBirlestir, tumDosyalar } from './ci-plan.ts';
import type { Etki } from './etki.ts';
import raporla, { dosyaOlayiMi, sureEkle, sureleriSec } from './test-rapor-github.ts';

const KOK = fileURLToPath(new URL('../', import.meta.url));
const MODULLER = new Set(['plan', 'stok', 'siparisler']);

const etki = (e: Partial<Etki>): Etki => ({
  degisenler: [], moduller: [], digerDosyalar: [], nodeTestleri: [], vitestTestleri: [], bilinmeyenler: [], ...e,
});
const TUM = {
  sunucu: ['sunucu/cekirdek/a.test.ts', 'sunucu/moduller/plan/b.test.ts', 'sunucu/moduller/stok/c.test.ts'],
  istemci: ['istemci/src/moduller/plan/P.test.tsx', 'istemci/src/moduller/stok/S.test.tsx'],
  ekran: ['ekran-testleri/plan.spec.ts', 'ekran-testleri/stok.spec.ts', 'ekran-testleri/sayfalar.spec.ts'],
  windows: ['sunucu/cekirdek/a.test.ts', 'sunucu/moduller/plan/b.test.ts'],
};
const ICERIK = new Map([
  ['ekran-testleri/plan.spec.ts', "await ac('/plan/kokpit');\nawait ac(\n  '/plan/proje');"],
  ['ekran-testleri/stok.spec.ts', "await page.goto('/stok');"],
  ['ekran-testleri/sayfalar.spec.ts', 'for (const s of SAYFALAR) await ac(s.yol);'],
]);
const SUNUCU_ICERIK = new Map([
  ['sunucu/cekirdek/a.test.ts', "readFileSync('CLAUDE.md')"],
  ['sunucu/moduller/plan/b.test.ts', "join(KOK, 'sunucu', 'gocler')"],
  ['sunucu/moduller/stok/c.test.ts', "const KLASOR = new URL('./islemler/', import.meta.url);"],
]);
const sec = (degisenler: string[], e: Partial<Etki>) =>
  secimHesapla({ degisenler, etki: etki(e), tum: TUM, ekranIcerikleri: ICERIK, istemciModulleri: MODULLER, sunucuIcerikleri: SUNUCU_ICERIK, onYuklemeDegisti: false });

test('ci-plan: bölme en uzun dosyayı en hafif parçaya verir, her dosya tek parçadadır, plan her koşuda aynıdır', () => {
  const sureler = new Map([['a', 90], ['b', 60], ['c', 50], ['d', 40], ['e', 10]]);
  const p = bol(['e', 'd', 'c', 'b', 'a'], 2, sureler);
  assert.deepEqual(p, [['a', 'd'], ['b', 'c', 'e']]);
  assert.deepEqual(bol(['a', 'b', 'c', 'd', 'e'], 2, sureler), p);
  // Sırayla bölme (a, b, c | d, e) 200'e 50 verirdi; süreyle en uzun parça 130.
  const toplam = (dosyalar: string[]) => dosyalar.reduce((t, d) => t + sureler.get(d)!, 0);
  assert.equal(Math.max(...p.map(toplam)), 130);
});

test('ci-plan: parça listesi ağırdan hafife yazılır; ad sırası uzun dosyayı parçanın sonuna bırakırdı (5331)', () => {
  assert.deepEqual(bol(['a', 'b', 'c', 'z'], 1, new Map([['a', 5], ['b', 40], ['c', 40], ['z', 600]])), [['z', 'b', 'c', 'a']]);
  // İlk parçaya baştan verilen en hafif dosya da sonda kalır.
  assert.deepEqual(bol(['a', 'b', 'c', 'd'], 2, new Map([['a', 1], ['b', 90], ['c', 80], ['d', 30]]), 60), [['c', 'a'], ['b', 'd']]);
});

test('ci-plan: parça sayısı dosya sayısını aşmaz; süresi bilinmeyen dosya ortanca sayılır, hiç ölçü yoksa sayıyla bölünür', () => {
  assert.equal(bol(['a', 'b'], 8).length, 2);
  assert.deepEqual(bol([], 8), [[]]);
  assert.deepEqual(bol(['a', 'b', 'c', 'd'], 2).map((x) => x.length), [2, 2]);
  // Ortanca 50: bilinmeyen 'x' 50 sayılır ve 100'lük 'a''nın yanına değil hafif parçaya gider.
  assert.deepEqual(bol(['a', 'b', 'c', 'x'], 2, new Map([['a', 100], ['b', 50], ['c', 10]])), [['a', 'c'], ['x', 'b']]);
});

test('ci-plan: ekran testinin modülleri açtığı yoldan okunur; değişkenle ya da modülü olmayan yolla açan test modülsüzdür', () => {
  assert.deepEqual(ekranModulleri(ICERIK.get('ekran-testleri/plan.spec.ts')!, MODULLER), ['plan']);
  assert.deepEqual(ekranModulleri(ICERIK.get('ekran-testleri/stok.spec.ts')!, MODULLER), ['stok']);
  assert.equal(ekranModulleri(ICERIK.get('ekran-testleri/sayfalar.spec.ts')!, MODULLER), null);
  assert.equal(ekranModulleri("await ac('/uretim-terminali');", MODULLER), null);
  assert.equal(ekranModulleri("await ac('/plan'); await ac('/yok');", MODULLER), null);
  assert.equal(ekranModulleri('const x = 1;', MODULLER), null);
});

test('ci-plan: grafiğin bilmediği değişiklik her dosyayı koşturur', () => {
  assert.deepEqual(sec(['eslint.config.js'], { bilinmeyenler: ['eslint.config.js'] }), TUM);
  // Plan motoru .js betikleri dosya okunarak birleştirilir; ithal grafiği okuyanı göremez (#2017: istemci testi kaçtı).
  assert.deepEqual(sec(['sunucu/moduller/plan/motor/engine.js'], { digerDosyalar: ['sunucu/moduller/plan/motor/engine.js'] }), TUM);
  assert.deepEqual(sec(['istemci/src/moduller/cnc-kurulum/yeni/hesap/a.mjs'], {}), TUM);
  assert.deepEqual(sec(['paylasilan/b.cjs'], {}), TUM);
  assert.deepEqual(sec(['arkon/web/calisan/c.js'], {}), TUM);
  // Arkon testleri arkon/web/src dosyalarını değişkenle kurulan yoldan ithal eder (esitlik.test.ts, cizim/kurallar.test.ts).
  assert.deepEqual(sec(['arkon/web/src/app/istasyonlar.ts'], {}), TUM);
  assert.deepEqual(sec(['eslint.config.mjs'], {}).sunucu, [], 'kök yapılandırma betiği bu kuralla değil kapsamla yönetilir');
});

test('ci-plan: modül değişikliği etkilenen testleri, o modülün ve modülsüz ekran testlerini, Windows kümesindeki kesişimi seçer', () => {
  const s = sec(['sunucu/moduller/plan/servis.ts'], {
    moduller: [{ taraf: 'sunucu', ad: 'plan', nedenler: [] }], nodeTestleri: ['sunucu/moduller/plan/b.test.ts'],
    digerDosyalar: ['sunucu/ana.ts'],
  });
  assert.deepEqual(s, {
    sunucu: ['sunucu/moduller/plan/b.test.ts'], istemci: [], windows: ['sunucu/moduller/plan/b.test.ts'],
    ekran: ['ekran-testleri/plan.spec.ts', 'ekran-testleri/sayfalar.spec.ts'],
  });
});

test('ci-plan (4230): akış testi bildirdiği sunucu modülü etkilenince koşar; başka modül ya da istemci tarafı onu seçmez', () => {
  const akis = 'sunucu/akis-x.test.ts';
  const tum = { ...TUM, sunucu: [...TUM.sunucu, akis] };
  const icerik = new Map([...SUNUCU_ICERIK, [akis, "import x from 'y';\n// akis-modulleri: stok, satin-alma\n"]]);
  const secim = (ad: string, taraf: 'sunucu' | 'istemci') => secimHesapla({
    degisenler: [`${taraf}/moduller/${ad}/a.ts`], etki: etki({ moduller: [{ taraf, ad, nedenler: [] }] }), tum, ekranIcerikleri: ICERIK,
    istemciModulleri: MODULLER, sunucuIcerikleri: icerik, onYuklemeDegisti: false,
  }).sunucu;
  assert.deepEqual(secim('satin-alma', 'sunucu'), [akis]);
  assert.deepEqual(secim('plan', 'sunucu'), []);
  assert.deepEqual(secim('stok', 'istemci'), []);
  assert.deepEqual(akisModulleri('// akis-modulleri: a,  b ,\n'), ['a', 'b']);
  assert.deepEqual(akisModulleri('// akis-modulleri a'), []);
});

test('ci-plan: göç bütün sunucu testlerini koşturur; içe aktarılmayan başka dosya (kural metni) onu adıyla anan testi seçer; kod dosyası adıyla seçmez', () => {
  const goc = sec(['sunucu/gocler/20990101000000_x.sql'], { digerDosyalar: ['sunucu/gocler/20990101000000_x.sql'] });
  assert.deepEqual([goc.sunucu, goc.windows], [TUM.sunucu, TUM.windows], 'göç bütün sunucu testlerini koşturur');
  assert.deepEqual(sec(['CLAUDE.md'], { digerDosyalar: ['CLAUDE.md'] }).sunucu, ['sunucu/cekirdek/a.test.ts']);
  assert.deepEqual(sec(['sunucu/cekirdek/CLAUDE.md.ts'], {}).sunucu, []);
  // Klasörü readdir ile tarayan test, o klasöre eklenen (kimsenin ithal etmediği) dosyayla seçilir; başka klasörün eşi seçilmez.
  assert.deepEqual(sec(['sunucu/moduller/stok/islemler/yeni.ts'], {}).sunucu, ['sunucu/moduller/stok/c.test.ts']);
  assert.deepEqual(sec(['sunucu/moduller/plan/islemler/yeni.ts'], {}).sunucu, []);
});

test('ci-plan: her sunucu testine --import ile giren ön yüklemeye ulaşan değişiklik bütün sunucu testlerini koşturur', () => {
  const ters = new Map([['araclar/ortam.ts', new Set(['araclar/ortam-yukle-goc.ts', 'araclar/ortam.test.ts'])], ['sunucu/kablolama.ts', new Set(['araclar/kablolama-yukle.ts'])]]);
  assert.equal(onYuklemeyeUlasir(['araclar/ortam-yukle-goc.ts'], ters), true);
  assert.equal(onYuklemeyeUlasir(['araclar/kablolama-yukle.ts'], ters), true);
  assert.equal(onYuklemeyeUlasir(['araclar/ortam.ts'], ters), true);
  assert.equal(onYuklemeyeUlasir(['sunucu/moduller/plan/servis.ts'], ters), false);
  // Kablolama her modülü ithal eder; ondan geçen yol sayılmaz (yoksa her değişiklik tam küme olurdu).
  const kablolu = new Map([...ters, ['sunucu/moduller/plan/servis.ts', new Set(['sunucu/kablolama.ts'])]]);
  assert.equal(onYuklemeyeUlasir(['sunucu/moduller/plan/servis.ts'], kablolu), false);
  assert.equal(onYuklemeyeUlasir(['sunucu/kablolama.ts'], kablolu), false);
  // Modül başına bağ dosyası da kablolamadır (4028): ondan geçen yol da sayılmaz.
  const parcali = new Map([...ters, ['sunucu/moduller/plan/servis.ts', new Set(['sunucu/kablolama/plan.ts'])], ['sunucu/kablolama/plan.ts', new Set(['araclar/kablolama-yukle.ts'])]]);
  assert.equal(onYuklemeyeUlasir(['sunucu/moduller/plan/servis.ts'], parcali), false);
  const s = secimHesapla({ degisenler: ['araclar/ortam-yukle-goc.ts'], etki: etki({}), tum: TUM, ekranIcerikleri: ICERIK,
    istemciModulleri: MODULLER, sunucuIcerikleri: SUNUCU_ICERIK, onYuklemeDegisti: true });
  assert.deepEqual([s.sunucu, s.windows], [TUM.sunucu, TUM.windows]);
});

test('ci-plan: değişen ekran testi koşar; ortak ekran dosyası ya da modül dışı istemci dosyası bütün ekran testlerini koşturur', () => {
  assert.deepEqual(sec(['ekran-testleri/stok.spec.ts'], {}).ekran, ['ekran-testleri/stok.spec.ts', 'ekran-testleri/sayfalar.spec.ts']);
  assert.deepEqual(sec(['ekran-testleri/ortak.ts'], {}).ekran, TUM.ekran);
  assert.deepEqual(sec(['istemci/src/moduller/stok/a.ts'], { digerDosyalar: ['istemci/src/App.tsx'] }).ekran, TUM.ekran);
});

test('ci-plan: ölçüsüz dosya klasörünün ortalaması sayılır; klasörde ölçü yoksa bütün ölçülerin ortalaması (5308)', () => {
  // stok ortalaması 300, plan 10: yeni stok dosyası ağır sayılıp tek başına kalır, yeni plan dosyası öteki parçaya gider.
  const sureler = new Map([['stok/a', 500], ['stok/b', 100], ['plan/a', 10], ['plan/b', 10]]);
  assert.deepEqual(bol(['stok/a', 'stok/b', 'stok/yeni', 'plan/a', 'plan/b', 'plan/yeni'], 2, sureler),
    [['stok/a'], ['stok/yeni', 'stok/b', 'plan/a', 'plan/b', 'plan/yeni']]);
  // Daraltılmış koşu: klasörün ölçülmüş dosyaları seçilmese de ortalamaları kullanılır.
  assert.deepEqual(bol(['stok/yeni', 'plan/yeni', 'plan/yeni2', 'plan/yeni3'], 2, sureler), [['stok/yeni'], ['plan/yeni', 'plan/yeni2', 'plan/yeni3']]);
  // Ortalama 155: ölçüsüz klasörün dosyası 100'lükten önce, 500'lükten sonra yerleşir.
  assert.deepEqual(bol(['stok/a', 'stok/b', 'plan/a', 'plan/b', 'baska/yeni'], 3, sureler), [['stok/a'], ['baska/yeni'], ['stok/b', 'plan/a', 'plan/b']]);
});

test('ci-plan: ilk parçanın ek işi yükünden düşülür; az dosyada da hiçbir parça boş kalmaz (5308)', () => {
  const dosyalar = ['a', 'b', 'c', 'd', 'e', 'f'];
  const sureler = new Map(dosyalar.map((d) => [d, 100]));
  assert.deepEqual(bol(dosyalar, 2, sureler).map((p) => p.length), [3, 3]);
  assert.deepEqual(bol(dosyalar, 2, sureler, 200).map((p) => p.length), [2, 4]);
  for (const n of [1, 2, 3, 6, 12]) {
    const parcalar = bol(dosyalar, n, sureler, 1_000_000);
    assert.equal(parcalar.length, Math.min(n, 6));
    assert.ok(parcalar.every((p) => p.length > 0), `${String(n)} parçada boş parça`);
    assert.deepEqual(parcalar.flat().sort(), dosyalar);
  }
  assert.deepEqual(bol(dosyalar, 2, new Map(), 200).map((p) => p.length), [3, 3], 'ölçü yokken dosya sayısıyla bölünür');
  const plan = planKur({ ...TUM, windows: dosyalar }, { sunucu: false, istemci: false, ekran: false, windows: true }, { windows: Object.fromEntries(dosyalar.map((d) => [d, 200_000])) });
  assert.equal(plan[0]!.parcalar[0]!.length, 1, 'Windows planı ek işi sayar');
});

test('ci-plan: kapalı iş ve boş seçim plana girmez', () => {
  const plan = planKur({ ...TUM, istemci: [] }, { sunucu: true, istemci: true, ekran: false, windows: true }, {});
  assert.deepEqual(plan.map((p) => p.is), ['sunucu', 'windows']);
});

test('ci-plan: playwright raporu dosya başına toplam süreye çevrilir; süre birleşiminde yeni ölçü eskiyi ezer, ölçülmeyen kalır', () => {
  const rapor = { suites: [{ file: 'stok.spec.ts', specs: [{ file: 'stok.spec.ts', tests: [{ results: [{ duration: 100 }] }, { results: [{ duration: 50 }] }] }],
    suites: [{ specs: [{ file: 'stok.spec.ts', tests: [{ results: [{ duration: 25 }] }] }] }] }] };
  assert.deepEqual(ekranSureleri(rapor), { 'ekran-testleri/stok.spec.ts': 175 });
  // Ortak yardımcıda tanımlanan test: `file` yardımcıyı gösterir, süre onu koşan dosyanındır (5400).
  const ortak = (dosya: string, duration: number) => ({ file: dosya, specs: [{ file: 'gosterim-testleri.ts', tests: [{ results: [{ duration }] }] }],
    suites: [{ file: 'gosterim-testleri.ts', specs: [{ file: 'gosterim-testleri.ts', tests: [{ results: [{ duration }] }] }] }] });
  assert.deepEqual(ekranSureleri({ suites: [ortak('gosterim-a.spec.ts', 30), ortak('gosterim-b.spec.ts', 7)] }),
    { 'ekran-testleri/gosterim-a.spec.ts': 60, 'ekran-testleri/gosterim-b.spec.ts': 14 });
});

test('ci-plan: süreler parçanın makine hızından arındırılıp eskiyle ortalanır; ağırlaşan dosya hemen, yanındakiler değişmeden görünür (5567)', () => {
  const eski = { ekran: { a: 100, b: 200, c: 300, d: 400 } };
  const birlestir = (olcu: Record<string, number>, once: Parameters<typeof sureleriBirlestir>[0] = eski) => sureleriBirlestir(once, [{ is: 'ekran', olcu }]).ekran;
  assert.deepEqual(birlestir({ a: 130, b: 260, c: 390 }), eski.ekran, 'yavaş makine ağırlığı değiştirmez, ölçülmeyen kalır');
  assert.deepEqual(birlestir({ a: 75, b: 150, c: 225, d: 300 }), eski.ekran, 'hızlı makine de değiştirmez');
  // Çift sayıda ortak dosyada iki ortanca oranın ortası.
  assert.deepEqual(birlestir({ a: 100, b: 200, c: 450, d: 600 }), { a: 90, b: 180, c: 330, d: 440 });
  assert.deepEqual(birlestir({ a: 100, b: 200, c: 300, d: 800 }), { a: 100, b: 200, c: 300, d: 600 }, 'ikiye katlanan dosya ilk koşuda 1,5 kat');
  assert.deepEqual(birlestir({ a: 200, b: 400, c: 600, d: 1600 }), { a: 100, b: 200, c: 300, d: 600 }, 'yavaş makinede de aynı');
  // Üçten az ortak dosyada makine ile dosya ayırt edilemez: oran 1.
  assert.deepEqual(birlestir({ a: 200, b: 400 }), { a: 150, b: 300, c: 300, d: 400 });
  assert.deepEqual(birlestir({ x: 50 }), { ...eski.ekran, x: 50 });
  assert.deepEqual(birlestir({ a: 200, b: 400, c: 600, x: 50 }), { ...eski.ekran, x: 25 }, 'yeni dosya da hızdan arındırılır');
  assert.deepEqual(birlestir({ a: 200, b: 400, c: 600, s: 90 }, { ekran: { ...eski.ekran, s: 0 } }), { ...eski.ekran, s: 45 }, 'eskisi 0 olan oranı bozmaz, ortalanmaz');
  assert.deepEqual(birlestir({ a: 0, b: 200, c: 300, d: 400 }), { a: 50, b: 200, c: 300, d: 400 }, 'yenisi 0 olan oranı bozmaz');
  assert.deepEqual(birlestir({ a: 7, b: 9 }, {}), { a: 7, b: 9 }, 'eski ölçü yokken ölçü aynen');
  assert.deepEqual(sureleriBirlestir({ sunucu: { a: 1 } }, [{ is: 'ekran', olcu: { c: 3 } }]), { sunucu: { a: 1 }, ekran: { c: 3 } });
});

test('ci-plan: birlestir komutu hızı parça parça ayırır; hızlı ve yavaş makinenin parçaları birbirini bozmaz (5567)', () => {
  const klasor = mkdtempSync(join(tmpdir(), 'ci-sure-'));
  try {
    const yaz = (ad: string, icerik: unknown): string => { writeFileSync(join(klasor, ad), JSON.stringify(icerik)); return join(klasor, ad); };
    const eski = yaz('sureler.json', { ekran: { a: 100, b: 200, c: 300, d: 100, e: 200, f: 300 } });
    const r = spawnSync(process.execPath, ['araclar/ci-plan.ts', 'birlestir', eski, eski,
      `ekran=${yaz('1.json', { a: 125, b: 250, c: 375 })}`, `ekran=${yaz('2.json', { d: 75, e: 150, f: 225 })}`], { cwd: KOK, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(JSON.parse(readFileSync(eski, 'utf8')), { ekran: { a: 100, b: 200, c: 300, d: 100, e: 200, f: 300 } });
  } finally {
    rmSync(klasor, { recursive: true, force: true });
  }
});

test('ci-plan: raporcu dosya süresini yalnız en üst düzey test ve takımlardan toplar', () => {
  const sureler = new Map<string, number>();
  const dosya = join(KOK, 'sunucu/cekirdek/a.test.ts');
  sureEkle(sureler, { nesting: 0, file: dosya, details: { duration_ms: 10 } });
  sureEkle(sureler, { nesting: 1, file: dosya, details: { duration_ms: 99 } });
  sureEkle(sureler, { nesting: 0, file: dosya, details: { duration_ms: 5 } });
  assert.deepEqual([...sureler], [['sunucu/cekirdek/a.test.ts', 15]]);
});

test('ci-plan: dosya olayı (adı dosyanın yolu) dosyanın tam süresidir; olayı gelmeyen dosyada toplam kalır (4339)', () => {
  const dosya = join(KOK, 'sunucu/cekirdek/a.test.ts');
  assert.equal(dosyaOlayiMi({ nesting: 0, name: 'sunucu/cekirdek/a.test.ts', file: dosya }, KOK), true);
  assert.equal(dosyaOlayiMi({ nesting: 0, name: 'bir test', file: dosya }, KOK), false, 'en üst düzey test dosya değildir');
  assert.equal(dosyaOlayiMi({ nesting: 1, name: 'sunucu/cekirdek/a.test.ts', file: dosya }, KOK), false);
  assert.deepEqual(sureleriSec(new Map([['a', 10.4], ['b', 3]]), new Map([['a', 40.6]])), { a: 41, b: 3 });
});

// Gerçek node koşusu: üst düzey bekleme (ithal ve kurulum yerine) yalnız testleri sayan toplamda görünmezdi; dosya süresine girmeli.
test('ci-plan: raporcu gerçek koşuda dosyanın üst düzey beklemesini de ölçer (4339)', () => {
  const klasor = mkdtempSync(join(tmpdir(), 'rapor-sure-'));
  try {
    writeFileSync(join(klasor, 'yavas.test.mjs'), "import { test } from 'node:test';\nawait new Promise((r) => setTimeout(r, 400));\ntest('a', () => {});\n");
    writeFileSync(join(klasor, 'hizli.test.mjs'), "import { test } from 'node:test';\ntest('b', () => {});\n");
    const cikti = join(klasor, 'sure.json');
    const r = spawnSync(process.execPath, ['--test', '--test-concurrency=2', `--test-reporter=${join(KOK, 'araclar/test-rapor-github.ts')}`,
      `--test-reporter-destination=${join(klasor, 'rapor.txt')}`, 'yavas.test.mjs', 'hizli.test.mjs'],
    // NODE_TEST_CONTEXT kalırsa iç koşu kendini bu testin alt testi sayar ve raporcuyu hiç çağırmaz.
    { cwd: klasor, encoding: 'utf8', env: { ...process.env, NODE_TEST_CONTEXT: undefined, TMIV2_TEST_SURE_DOSYASI: cikti } });
    assert.equal(r.status, 0, r.stderr + r.stdout);
    const sureler = Object.entries(JSON.parse(readFileSync(cikti, 'utf8')) as Record<string, number>);
    const sure = (ad: string): number | undefined => sureler.find(([d]) => d.endsWith(`/${ad}`))?.[1];
    assert.equal(sureler.length, 2, JSON.stringify(sureler));
    assert.ok((sure('yavas.test.mjs') ?? 0) >= 400, JSON.stringify(sureler));
    assert.ok(sure('hizli.test.mjs') !== undefined);
  } finally {
    rmSync(klasor, { recursive: true, force: true });
  }
});

test('ci-plan: koşu kesilirse biten dosyanın süresi yazılı kalır, süren dosya yazılmaz (5308)', async () => {
  const klasor = mkdtempSync(join(tmpdir(), 'rapor-kesik-'));
  try {
    writeFileSync(join(klasor, 'biten.test.mjs'), "import { test } from 'node:test';\ntest('a', () => {});\n");
    writeFileSync(join(klasor, 'suren.test.mjs'), "import { test } from 'node:test';\ntest('b', () => {});\ntest('c', () => new Promise((r) => setTimeout(r, 60_000)));\n");
    const cikti = join(klasor, 'sure.json');
    const surec = spawn(process.execPath, ['--test', '--test-concurrency=2', `--test-reporter=${join(KOK, 'araclar/test-rapor-github.ts')}`,
      `--test-reporter-destination=${join(klasor, 'rapor.txt')}`, 'biten.test.mjs', 'suren.test.mjs'],
    { cwd: klasor, stdio: 'ignore', env: { ...process.env, NODE_TEST_CONTEXT: undefined, TMIV2_TEST_SURE_DOSYASI: cikti } });
    const kapandi = new Promise((r) => { surec.once('close', r); });
    for (let i = 0; i < 200 && !existsSync(cikti); i += 1) await new Promise((r) => { setTimeout(r, 100); });
    surec.kill('SIGKILL');
    await kapandi;
    assert.deepEqual(Object.keys(JSON.parse(readFileSync(cikti, 'utf8')) as object).map((d) => d.split('/').at(-1)), ['biten.test.mjs']);
  } finally {
    rmSync(klasor, { recursive: true, force: true });
  }
});

test('ci-plan: Windows planı ilk parçanın ek işini hesaba katar, öteki işler katmaz (5308)', () => {
  // Ek iş üç dosyalık süredir: ek işle birlikte her parçaya dört dosyalık iş düşer.
  const dosyalar = Array.from({ length: 4 * PARCA.windows - 3 }, (_, i) => `sunucu/moduller/stok/d${String(i).padStart(2, '0')}.test.ts`);
  const olcu = Object.fromEntries(dosyalar.map((d) => [d, 212_000]));
  const plan = planKur({ sunucu: dosyalar, istemci: [], ekran: [], windows: dosyalar },
    { sunucu: true, istemci: false, ekran: false, windows: true }, { sunucu: olcu, windows: olcu });
  const adet = (is: string): number[] => plan.find((p) => p.is === is)!.parcalar.map((p) => p.length);
  assert.deepEqual(adet('windows'), [1, ...Array.from({ length: PARCA.windows - 1 }, () => 4)]);
  const sunucu = adet('sunucu');
  assert.ok(Math.max(...sunucu) - Math.min(...sunucu) <= 1, JSON.stringify(sunucu));
});

test('ci-plan: geçen testi olsa da süren dosya, başka dosya biterken süre dosyasına yazılmaz (5308)', async () => {
  const olay = (type: string, name: string, dosya: string, nesting: number) =>
    ({ type, data: { name, file: join(KOK, dosya), nesting, details: { duration_ms: 50 } } });
  const klasor = mkdtempSync(join(tmpdir(), 'rapor-suren-'));
  const eski = process.env['TMIV2_TEST_SURE_DOSYASI'];
  const cikti = join(klasor, 'sure.json');
  process.env['TMIV2_TEST_SURE_DOSYASI'] = cikti;
  try {
    const kesik = async function* () {
      yield olay('test:pass', 'geçen test', 'sunucu/suren.test.ts', 0);
      yield olay('test:complete', join(KOK, 'sunucu/biten.test.ts'), 'sunucu/biten.test.ts', 0);
      throw new Error('kesildi');
    };
    await assert.rejects(async () => { for await (const _ of raporla(kesik() as never)) { /* satır beklenmez */ } }, /kesildi/);
    assert.deepEqual(JSON.parse(readFileSync(cikti, 'utf8')), { 'sunucu/biten.test.ts': 50 });
  } finally {
    if (eski === undefined) delete process.env['TMIV2_TEST_SURE_DOSYASI']; else process.env['TMIV2_TEST_SURE_DOSYASI'] = eski;
    rmSync(klasor, { recursive: true, force: true });
  }
});

test('ci-plan: düşen dosyanın süresi yazılmaz, geçeninki yazılır (5308)', () => {
  const klasor = mkdtempSync(join(tmpdir(), 'rapor-dusen-'));
  try {
    writeFileSync(join(klasor, 'dusen.test.mjs'), "import { test } from 'node:test';\ntest('a', () => {});\ntest('b', () => { throw new Error('x'); });\n");
    writeFileSync(join(klasor, 'gecen.test.mjs'), "import { test } from 'node:test';\ntest('c', () => {});\n");
    const kos = (hedef: string, ...dosyalar: string[]) => spawnSync(process.execPath, ['--test', `--test-reporter=${join(KOK, 'araclar/test-rapor-github.ts')}`,
      `--test-reporter-destination=${join(klasor, 'rapor.txt')}`, ...dosyalar],
    { cwd: klasor, encoding: 'utf8', env: { ...process.env, NODE_TEST_CONTEXT: undefined, TMIV2_TEST_SURE_DOSYASI: hedef } });
    const cikti = join(klasor, 'sure.json');
    assert.equal(kos(cikti, 'dusen.test.mjs', 'gecen.test.mjs').status, 1);
    assert.deepEqual(Object.keys(JSON.parse(readFileSync(cikti, 'utf8')) as object).map((d) => d.split('/').at(-1)), ['gecen.test.mjs']);
  } finally {
    rmSync(klasor, { recursive: true, force: true });
  }
});

test('ci-plan: ara yazma hata verirse sonraki dosyada yinelenir, raporcu düşmez (5308)', async () => {
  const klasor = mkdtempSync(join(tmpdir(), 'rapor-tutulan-'));
  const eski = process.env['TMIV2_TEST_SURE_DOSYASI'];
  const cikti = join(klasor, 'sure.json');
  process.env['TMIV2_TEST_SURE_DOSYASI'] = cikti;
  const biten = (dosya: string) => ({ type: 'test:complete', data: { name: join(KOK, dosya), file: join(KOK, dosya), nesting: 0, details: { duration_ms: 50, passed: true } } });
  try {
    // Hedefte klasör durduğu sürece ad değiştirme hata verir.
    mkdirSync(cikti);
    const olaylar = async function* () {
      yield biten('sunucu/a.test.ts');
      rmSync(cikti, { recursive: true });
      yield biten('sunucu/b.test.ts');
    };
    for await (const _ of raporla(olaylar() as never)) { /* satır beklenmez */ }
    assert.deepEqual(JSON.parse(readFileSync(cikti, 'utf8')), { 'sunucu/a.test.ts': 50, 'sunucu/b.test.ts': 50 });
  } finally {
    if (eski === undefined) delete process.env['TMIV2_TEST_SURE_DOSYASI']; else process.env['TMIV2_TEST_SURE_DOSYASI'] = eski;
    rmSync(klasor, { recursive: true, force: true });
  }
});

test('ci-plan: ana dalda her test dosyası bir kez, parça sınırını aşmadan plana girer', () => {
  const klasor = mkdtempSync(join(tmpdir(), 'ci-plan-'));
  try {
    const r = spawnSync(process.execPath, ['araclar/ci-plan.ts', 'plan', '--olay', 'push', '--cikti', klasor], {
      cwd: KOK, encoding: 'utf8', input: '', env: { ...process.env, SUNUCU: 'true', ISTEMCI: 'true', EKRAN: 'true' },
    });
    assert.equal(r.status, 0, r.stderr);
    const tum = tumDosyalar(KOK);
    for (const is of ['sunucu', 'istemci', 'ekran', 'windows'] as const) {
      const listeler = readdirSync(klasor).filter((d) => d.startsWith(`${is}-`));
      assert.equal(listeler.length, Math.min(PARCA[is], tum[is].length), is);
      const kosan = listeler.flatMap((d) => readFileSync(join(klasor, d), 'utf8').split('\n').filter(Boolean)).sort();
      assert.deepEqual(kosan, [...tum[is]].sort(), is);
      assert.match(r.stdout, new RegExp(`^${is}=true$`, 'm'));
    }
    assert.ok(tum.ekran.every((d) => !/(^|\/)(portal|mesaj)(-[^/]*)?\.spec\.ts$/.test(d)), 'kapalı modülün ekran testi plana girmez');
  } finally {
    rmSync(klasor, { recursive: true, force: true });
  }
});

test('ci-plan: çekme isteğinde gerçek ithal grafiğiyle istemci dosyası kendi testini seçer, bütün istemci testlerini koşturmaz', () => {
  const klasor = mkdtempSync(join(tmpdir(), 'ci-plan-'));
  try {
    const r = spawnSync(process.execPath, ['araclar/ci-plan.ts', 'plan', '--olay', 'pull_request', '--cikti', klasor], {
      cwd: KOK, encoding: 'utf8', input: 'istemci/src/moduller/siparisler/ana-sayfa.tsx\n',
      env: { ...process.env, SUNUCU: 'false', ISTEMCI: 'true', EKRAN: 'false' },
    });
    assert.equal(r.status, 0, r.stderr);
    const kosan = readdirSync(klasor).filter((d) => d.startsWith('istemci-'))
      .flatMap((d) => readFileSync(join(klasor, d), 'utf8').split('\n').filter(Boolean));
    assert.ok(kosan.includes('istemci/src/moduller/siparisler/ana-sayfa.test.tsx'), kosan.join(', '));
    assert.ok(kosan.length < tumDosyalar(KOK).istemci.length, String(kosan.length));
    assert.match(r.stdout, /^sunucu=false$/m);
  } finally {
    rmSync(klasor, { recursive: true, force: true });
  }
});
