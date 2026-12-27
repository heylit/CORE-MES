import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { borcaGore, borcOku, saatIhlalleri, yamaSaatIhlalleri } from './saat-denetimi.ts';

const satirlar = (dosya: string, icerik: string): number[] => saatIhlalleri(dosya, icerik).map((i) => i.satir);

test('4119-16 kalıbı: olay zamanı olarak argümansız new Date() yakalanır', () => {
  const icerik = [
    "test('mesai dışı red kaydı engel önerir', async () => {",
    "  retKaydet({ zaman: new Date(), neden, kisiId, yontem: 'GET', yol, ip: '10.0.0.40' });",
    '});',
  ].join('\n');
  assert.deepEqual(satirlar('sunucu/moduller/guvenlik/red-olayi.test.ts', icerik), [2]);
});

test('4129-duz kalıbı: ekran testinde şimdiye göre toplantı başlangıcı yakalanır', () => {
  const icerik = [
    'const baslangic = new Date(Date.now() + 3_600_000);',
    'const bitis = new Date(baslangic.getTime() + 3_600_000).toISOString();',
  ].join('\n');
  assert.deepEqual(satirlar('ekran-testleri/toplanti-cizim-yetki.spec.ts', icerik), [1]);
});

test('Date.now() ile takvim işlemi ve "şimdi" adından kurulan an yakalanır', () => {
  const icerik = [
    'const bugun = new Date(Date.now()).toISOString().slice(0, 10);',
    'const gun = tesisGunu(Date.now());',
    'const simdi = Date.now();',
    'const yarin = new Date(simdi + 86_400_000);',
    'const an = Temporal.Now.instant();',
  ].join('\n');
  assert.deepEqual(satirlar('istemci/src/a.test.tsx', icerik), [1, 2, 4, 5]);
});

test('Test1 4155: ofsetli "şimdi" adı ve adın takvim işlemine verilmesi yakalanır', () => {
  const icerik = [
    'const an = Date.now() + 3_600_000;',
    'const iso = new Date(an).toISOString();',
    'const simdi = Date.now();',
    'const gun = tesisGunu(simdi);',
    'const saat = tesisSaati(simdi + 60_000);',
  ].join('\n');
  assert.deepEqual(satirlar('sunucu/moduller/x/x.test.ts', icerik), [2, 4, 5]);
});

test('Test1 4155: bugünün saatine bağlanan an yakalanır, gelecek güne bağlanan geçer', () => {
  const icerik = [
    'const bugunAksam = new Date(tesisGunBasi(tesisGunu(Date.now())) + 18.5 * 3_600_000);',
    'const yarin = new Date(tesisGunBasi(tesisGunu(Date.now() + 86_400_000)) + 10 * 3_600_000);',
    'const ikiGunSonra = new Date(tesisGunBasi(tesisGunu(Date.now() + 2 * GUN)) + 10 * SAAT);',
  ].join('\n');
  assert.deepEqual(satirlar('ekran-testleri/x.spec.ts', icerik), [1]);
});

test('Test1 4155: tek ve çift tırnak içindeki metin sayılmaz, şablon içindeki kod sayılır', () => {
  const icerik = [
    "const sql = 'SELECT new Date()';",
    'const ileti = "new Date(Date.now() + 1)";',
    'const sablon = `a-${new Date().getFullYear()}`;',
  ].join('\n');
  assert.deepEqual(satirlar('sunucu/moduller/x/x.test.ts', icerik), [3]);
});

test('saatten bağımsız kullanım geçer: benzersiz ad, geçen süre, önce/sonra aralığı', () => {
  const icerik = [
    'const ad = `ORN-${Date.now()}`;',
    'const once = Date.now();',
    'await komut();',
    'const sonra = Date.now();',
    'assert.ok(kayit.zaman >= once && kayit.zaman <= sonra);',
    'const bitis = Date.now() + 5_000;',
    'while (Date.now() < bitis) await bekle(50);',
    '// new Date() yorumda sayılmaz',
    'const sabit = new Date(\'2026-03-04T10:00:00+03:00\');',
    'const yarin10 = new Date(tesisGunBasi(tesisGunu(Date.now() + 86_400_000)) + 10 * 3_600_000);',
  ].join('\n');
  assert.deepEqual(satirlar('sunucu/moduller/x/x.test.ts', icerik), []);
});

test('saat sabit bir ana kurulmuşsa dosya geçer; gerçek saatle kurulmuşsa kurulum satırı yakalanır', () => {
  const vitest = ['beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(Date.parse(\'2026-03-04T10:00:00+03:00\')); });', 'const an = new Date();'].join('\n');
  assert.deepEqual(satirlar('istemci/src/a.test.tsx', vitest), []);
  const dugum = ["mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-03-04T07:00:00Z') });", 'const an = new Date();'].join('\n');
  assert.deepEqual(satirlar('sunucu/moduller/x/x.test.ts', dugum), []);
  const ekran = ["await page.clock.setFixedTime(new Date('2026-03-04T10:00:00+03:00'));", 'const an = new Date();'].join('\n');
  assert.deepEqual(satirlar('ekran-testleri/x.spec.ts', ekran), []);
  const gercekle = ["mock.timers.enable({ apis: ['Date'], now: Date.now() });", 'const an = new Date();'].join('\n');
  assert.deepEqual(satirlar('sunucu/moduller/x/x.test.ts', gercekle), [1]);
  // Sabit ana kurulduktan sonra sahte saat şimdiye göre ilerletilebilir.
  const ilerlet = ["vi.setSystemTime(new Date('2026-11-27T08:00:00Z'));", 'vi.setSystemTime(new Date(Date.now() + 1));'].join('\n');
  assert.deepEqual(satirlar('istemci/src/a.test.ts', ilerlet), []);
  // Yalnız sahte zamanlayıcı saati sabitlemez: vitest sahte saati gerçek andan başlatır.
  const yalniz = ['vi.useFakeTimers();', 'const an = new Date();'].join('\n');
  assert.deepEqual(satirlar('istemci/src/a.test.tsx', yalniz), [2]);
});

const SABIT = "vi.setSystemTime(Date.parse('2026-03-04T10:00:00+03:00'));";

test('5302: sabitleme yalnız kendi testini kapsar; aynı dosyanın başka testi yakalanır', () => {
  const icerik = [
    "test('sabit saatli', () => {",
    `  ${SABIT}`,
    '  const an = new Date();',
    '});',
    "test('açıkta', () => {",
    '  const an = new Date();',
    '});',
    "it.each([1, 2])('açıkta %i', (n) => {",
    '  const an = new Date(Date.now() + n);',
    '});',
    'const dosyaDuzeyi = new Date();',
  ].join('\n');
  assert.deepEqual(satirlar('istemci/src/a.test.tsx', icerik), [6, 9, 11]);
});

test('5302: hazırlık bloğundaki sabitleme yalnız kendi grubunu, dosya düzeyindeki bütün dosyayı kapsar', () => {
  const grup = (hazirlik: string, disarida: string) => [
    disarida,
    "describe('sabit saatli grup', () => {",
    `  ${hazirlik}(() => { ${SABIT} });`,
    "  test('a', () => { const an = new Date(); });",
    '});',
    "test('b', () => { const an = new Date(); });",
  ].join('\n');
  assert.deepEqual(satirlar('istemci/src/a.test.ts', grup('beforeEach', '')), [6]);
  assert.deepEqual(satirlar('istemci/src/a.test.ts', grup('test.beforeEach', '')), [6]);
  assert.deepEqual(satirlar('istemci/src/a.test.ts', grup('beforeEach', `beforeEach(() => { ${SABIT} });`)), []);
  // Dosya düzeyindeki yardımcının hangi testte çağrıldığı izlenmez: bütün dosyayı kapsar.
  assert.deepEqual(satirlar('istemci/src/a.test.ts', grup('beforeEach', `function kur() { ${SABIT} }`)), []);
});

test('5302: başka testteki gerçek saatle kurulum kapsam saymaz', () => {
  const icerik = [
    `test('a', () => { ${SABIT} });`,
    "test('b', () => {",
    '  vi.setSystemTime(Date.now());',
    '  const an = new Date();',
    '});',
  ].join('\n');
  assert.deepEqual(satirlar('istemci/src/a.test.ts', icerik), [4]);
});

test('5302: sabit saatli dosyada şablon metnindeki örnek kod sayılmaz, içine gömülen kod sayılır', () => {
  const icerik = [
    `test('a', () => { ${SABIT} });`,
    'const ornek = `+const an = new Date();`;',
    'const yil = `yıl ${new Date().getFullYear()} new Date()`;',
  ].join('\n');
  assert.deepEqual(satirlar('araclar/a.test.ts', icerik), [3]);
});

test('saat-serbest yorumu nedenle yazılırsa satır geçer; nedensiz yorum geçmez', () => {
  const icerik = [
    'const a = new Date(); // saat-serbest: yalnız tür denetimi',
    '// saat-serbest: kayıt anı yalnız sıralama için',
    'const b = new Date();',
    'const c = new Date(); // saat-serbest:',
  ].join('\n');
  assert.deepEqual(satirlar('sunucu/moduller/x/x.test.ts', icerik), [4]);
});

test('test olmayan dosya denetlenmez', () => {
  assert.deepEqual(satirlar('sunucu/moduller/x/kurallar.ts', 'const an = new Date();'), []);
});

const YAMA = [
  'diff --git a/sunucu/moduller/x/x.test.ts b/sunucu/moduller/x/x.test.ts',
  '--- a/sunucu/moduller/x/x.test.ts',
  '+++ b/sunucu/moduller/x/x.test.ts',
  '@@ -1,2 +1,3 @@',
  ' const eski = new Date();',
  '+const yeni = new Date();',
  ' const ad = 1;',
  'diff --git a/sunucu/moduller/x/kurallar.ts b/sunucu/moduller/x/kurallar.ts',
  '--- a/sunucu/moduller/x/kurallar.ts',
  '+++ b/sunucu/moduller/x/kurallar.ts',
  '@@ -0,0 +1 @@',
  '+export const simdi = () => new Date();',
].join('\n');

test('teslimde yalnız yamanın test dosyasına eklediği satır sayılır, yeni dosyadaki satır numarasıyla', () => {
  const ihlaller = yamaSaatIhlalleri([YAMA], () => 'const eski = new Date();\nconst ad = 1;');
  assert.deepEqual(ihlaller.map((i) => `${i.dosya}:${String(i.satir)}`), ['sunucu/moduller/x/x.test.ts:2']);
});

test('ana daldaki dosya saati sabitliyorsa eklenen satır geçer', () => {
  const ihlaller = yamaSaatIhlalleri([YAMA], () => "beforeEach(() => vi.setSystemTime(Date.parse('2026-03-04T10:00:00Z')));");
  assert.deepEqual(ihlaller, []);
});

const ANA = ["test('a', () => {", `  ${SABIT}`, '});', "test('b', () => {", '  hazirla();', '});', ''].join('\n');
const DOSYA = 'istemci/src/a.test.ts';
const yama = (...parcalar: string[]) => [`diff --git a/${DOSYA} b/${DOSYA}`, `--- a/${DOSYA}`, `+++ b/${DOSYA}`, ...parcalar].join('\n');
const yerler = (yamalar: string[], hal: string | null = ANA) => yamaSaatIhlalleri(yamalar, () => hal).map((i) => i.satir);

test('5302: yamanın sabitlemesiz teste eklediği satır teslimde yakalanır, sabit saatli teste eklediği geçer', () => {
  assert.deepEqual(yerler([yama('@@ -4,2 +4,3 @@', " test('b', () => {", '   hazirla();', '+  const an = new Date();')]), [6]);
  assert.deepEqual(yerler([yama('@@ -1,2 +1,3 @@', " test('a', () => {", `   ${SABIT}`, '+  const an = new Date();')]), []);
});

test('5302: yama sabitlemeyi siler ya da ekleme parçası bağlamsızsa kapsam yamadan sonraki dosyadan okunur', () => {
  assert.deepEqual(yerler([yama('@@ -1,2 +1,2 @@', " test('a', () => {", `-  ${SABIT}`, '+  const an = new Date();')]), [2]);
  assert.deepEqual(yerler([yama('@@ -5,0 +6 @@', '+  const an = new Date();')]), [6]);
  assert.deepEqual(yerler([yama('@@ -2,0 +3 @@', '+  const an = new Date();')]), []);
  // Yeni dosya: ana dalda hali yok.
  assert.deepEqual(yerler([yama('@@ -0,0 +1,4 @@', "+test('a', () => {", `+  ${SABIT}`, '+});', '+const an = new Date();')], null), [4]);
});

test('5302: teslim yaması `git format-patch` imzasıyla biter; yamanın son dosyasındaki açık satır da yakalanır', () => {
  const govde = yama('@@ -4,3 +4,4 @@', " test('b', () => {", '   hazirla();', '+  const an = new Date();', ' });');
  assert.deepEqual(yerler([`${govde}\n-- \n2.43.0\n\n`]), [6]);
  // Silinen satırın kendisi "- " ile başlıyorsa imza sanılmaz.
  const eskiHal = [...ANA.split('\n').slice(0, 5), '- madde', '});'].join('\n');
  assert.deepEqual(yerler([`${yama('@@ -4,4 +4,4 @@', " test('b', () => {", '   hazirla();', '-- madde', '+  const an = new Date();', ' });')}\n-- \n2.43.0\n`], eskiHal), [6]);
});

test('5302: sonraki yama öncekinin bıraktığı dosyaya uygulanır', () => {
  const ilk = yama('@@ -4,2 +4,3 @@', " test('b', () => {", `+  ${SABIT}`, '   hazirla();');
  const ikinci = yama('@@ -5,2 +5,3 @@', `   ${SABIT}`, '   hazirla();', '+  const an = new Date();');
  assert.deepEqual(yerler([ilk, ikinci]), []);
  // Açık satır da birleşik dosyada aranır; ikinci yama ana daldaki hale oturmadığı için dosya düzeyine dönülmez.
  const acik = yama('@@ -4,2 +4,3 @@', " test('b', () => {", '+  bekle();', '   hazirla();');
  assert.deepEqual(yerler([acik, yama('@@ -5,2 +5,3 @@', '   bekle();', '   hazirla();', '+  const an = new Date();')]), [7]);
});

test('5302: yama ana daldaki hale oturmuyorsa dosya düzeyine dönülür', () => {
  const oturmayan = yama('@@ -4,2 +4,3 @@', " test('başka', () => {", '   hazirla();', '+  const an = new Date();');
  assert.deepEqual(yerler([oturmayan]), []);
  assert.deepEqual(yerler([oturmayan], 'const x = 1;'), [6]);
});

test('borç: dosya başına sayıyı aşan dosya ve listede olmayan dosya ihlaldir; azalan dosya bildirilir', () => {
  const i = (dosya: string, satir: number) => ({ dosya, satir, mesaj: 'm' });
  const sonuc = borcaGore([i('a.test.ts', 1), i('a.test.ts', 2), i('b.test.ts', 1), i('b.test.ts', 2), i('c.test.ts', 9)], { 'a.test.ts': 2, 'b.test.ts': 1, 'd.test.ts': 3 });
  assert.deepEqual(sonuc.yeni.map((x) => `${x.dosya}:${String(x.satir)}`), ['b.test.ts:1', 'b.test.ts:2', 'c.test.ts:9']);
  assert.equal(sonuc.borclu, 2);
  assert.deepEqual(sonuc.azalan, ['d.test.ts']);
});

test('borcOku: "$" ile başlayan açıklama anahtarı atlanır, bozuk sayı reddedilir, dosya yoksa boş', () => {
  const kok = mkdtempSync(join(tmpdir(), 'saat-borcu-'));
  try {
    assert.deepEqual(borcOku(kok), {});
    mkdirSync(join(kok, 'araclar'));
    const yaz = (v: unknown) => { writeFileSync(join(kok, 'araclar', 'saat-borcu.json'), JSON.stringify(v)); };
    yaz({ $aciklama: 'not', 'a.test.ts': 2 });
    assert.deepEqual(borcOku(kok), { 'a.test.ts': 2 });
    yaz({ 'a.test.ts': 0 });
    assert.throws(() => borcOku(kok), /pozitif tam sayı/);
    yaz(['a.test.ts']);
    assert.throws(() => borcOku(kok), /nesne olmalı/);
  } finally {
    rmSync(kok, { recursive: true, force: true });
  }
});
