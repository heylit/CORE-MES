import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type TestContext, test } from 'node:test';
import { setTimeout as bekle } from 'node:timers/promises';
import { ARA_DOSYASI, araSureDoldu, dosyaSatirlari, araAc, araAdimi, araAdimiMi, araAnahtari, araBitir, type AraKaydi, araMetni, araOku, type AraSatiri, type AraSonucu, yarimSureMs } from './teslim-ara.ts';
import { dosyaBulucu } from './teslim-sira.ts';

const SIMDI = Date.now(); // saat-serbest: yalnız kayıt satırının yaşı ölçülür, takvim değeri yok
const once = (dk: number): string => new Date(SIMDI - dk * 60_000).toISOString();
const satir = (ek: Partial<AraSatiri> = {}): AraSatiri => ({ anahtar: 'kod=a kip=hizli', taban: 'eskiuc', baslangic: once(60), zaman: once(30), dosya: 'sunucu/moduller/ornek/a.test.ts', gecti: true, gruplar: [], ...ek });
const DESEN = 'sunucu/moduller/ornek/**/*.test.ts';
const ADIM = { ad: 'test:modul ornek (sunucu)', argv: ['node', '--test', DESEN] };

function klasorAc(t: TestContext): string {
  const k = mkdtempSync(join(tmpdir(), 'tmiv2-ara-'));
  t.after(() => rmSync(k, { recursive: true, force: true }));
  return k;
}
function agacAc(t: TestContext, dosyalar: Record<string, string>): string {
  const agac = klasorAc(t);
  mkdirSync(join(agac, 'sunucu/moduller/ornek'), { recursive: true });
  writeFileSync(join(agac, 'package.json'), '{"type":"module"}');
  for (const [ad, govde] of Object.entries(dosyalar)) writeFileSync(join(agac, 'sunucu/moduller/ornek', ad), `import { after, describe, test } from 'node:test';\nvoid [after, describe];\n${govde}\n`);
  return agac;
}
// Denemenin adımı gibi koşar: gerçek node --test, gerçek raporcu.
function adimKos(kayit: AraKaydi, agac: string, adim = ADIM): AraSonucu & { cagrilar: string[][]; kod: number | null; cikti: string } {
  const cagrilar: string[][] = [];
  let kod: number | null = null;
  let cikti = '';
  const biten = join(agac, 'biten.tsv');
  rmSync(biten, { force: true });
  const ortam = { ...process.env };
  delete ortam.NODE_TEST_CONTEXT;
  const sonuc = araAdimi(kayit, adim, biten, dosyaBulucu(agac), (argv) => {
    cagrilar.push(argv);
    const r = spawnSync(process.execPath, argv.slice(1), { cwd: agac, env: ortam, encoding: 'utf8' });
    kod = r.status;
    cikti = `${r.stdout}${r.stderr}`;
  });
  return { ...sonuc, cagrilar, kod, cikti };
}
const kayitAc = (klasor: string, anahtar = 'kod=a kip=hizli'): AraKaydi => araAc(klasor, anahtar, 'uc', new Date().toISOString()).kayit; // saat-serbest: denemenin başlangıç damgası
const oku = (klasor: string): AraSatiri[] => araOku(readFileSync(join(klasor, ARA_DOSYASI), 'utf8'), Date.now());
const adlar = (s: readonly AraSatiri[], gecti: boolean): string[] => s.filter((x) => x.gecti === gecti).map((x) => x.dosya.split('/').at(-1)!).sort();

test('araOku: yarım satır, ona yapışan satır, bilinmeyen sonuç, bozuk süre ve 24 saatten eski satır okunmaz (K4)', () => {
  const tam = araMetni(satir());
  assert.deepEqual(araOku(tam, SIMDI), [satir()]);
  assert.deepEqual(araOku(tam.slice(0, -1), SIMDI), [], 'satır sonu yazılmadan ölmüş koşu');
  for (let i = 1; i < tam.length - 1; i += 7) assert.deepEqual(araOku(tam.slice(0, i) + tam, SIMDI).filter((s) => s.anahtar === satir().anahtar && JSON.stringify(s) !== JSON.stringify(satir())), [], `yapışan satır ${String(i)}`);
  assert.deepEqual(araOku(tam.replace('\tgecti\t', '\tbelki\t') + tam.replace('[]', '['), SIMDI), []);
  assert.deepEqual(araOku(araMetni(satir({ zaman: once(24 * 60 + 1) })) + araMetni(satir({ zaman: once(-5) })), SIMDI), []);
});

test('araAnahtari: kod, araç klasöründeki her dosya, kurulu paket, Node, PostgreSQL, harf sırası ve kip ayrı ayrı değiştirir (K2)', (t) => {
  const k = klasorAc(t);
  mkdirSync(join(k, 'araclar/alt'), { recursive: true });
  writeFileSync(join(k, 'araclar/alt/ithal.ts'), 'a');
  writeFileSync(join(k, 'kilit.json'), '{}');
  const g = { agacKimligi: 'a1', aracKlasoru: join(k, 'araclar'), paketKilidi: join(k, 'kilit.json'), node: 'v24.1.0', pg: 18, siralama: 'en_US.UTF-8', kip: 'hizli' };
  const ilk = araAnahtari(g);
  assert.equal(araAnahtari(g), ilk);
  for (const ek of [{ agacKimligi: 'b1' }, { node: 'v24.2.0' }, { pg: 16 }, { siralama: 'C.UTF-8' }, { kip: 'tam' }]) assert.notEqual(araAnahtari({ ...g, ...ek }), ilk, JSON.stringify(ek));
  writeFileSync(join(k, 'araclar/alt/ithal.ts'), 'b');
  assert.notEqual(araAnahtari(g), ilk, 'aracın ithal ettiği dosya');
  writeFileSync(join(k, 'araclar/alt/ithal.ts'), 'a');
  assert.equal(araAnahtari(g), ilk);
  writeFileSync(join(k, 'kilit.json'), '{"x":1}');
  assert.notEqual(araAnahtari(g), ilk, 'kurulu paket');
});

test('araAc: başka anahtarın kaydı alınmaz, neyin değiştiği yazılır; ana dal ilerlediyse eski uçla sürdürme yolu gösterilir ve kaydı durur', (t) => {
  const k = klasorAc(t);
  assert.deepEqual(araAc(k, 'kod=a kip=hizli', 'uc', once(0)).satirlar, []);
  writeFileSync(join(k, ARA_DOSYASI), `${araMetni(satir())}${araMetni(satir()).slice(0, 20)}`);
  const yeni = araAc(k, 'kod=b kip=hizli', 'yeniuc', once(0), SIMDI);
  assert.deepEqual(yeni.kayit.gecerli, []);
  assert.deepEqual(yeni.satirlar, ['Yarım kalan denemenin kaydı alınmadı, değişen: kod. Ana dal ilerledi; o denemeyi sürdürmek için: --taban-dal eskiuc']);
  assert.deepEqual(araAc(k, 'kod=b kip=hizli', 'eskiuc', once(0), SIMDI).satirlar, ['Yarım kalan denemenin kaydı alınmadı, değişen: kod.']);
  assert.deepEqual(araAc(k, 'kod=a kip=hizli', 'eskiuc', once(0), SIMDI).kayit.gecerli, [satir()]);
  assert.equal(readFileSync(join(k, ARA_DOSYASI), 'utf8'), araMetni(satir()), 'yarım satır atıldı');
});

test('yarimSureMs: her yarım deneme başlangıcından son yazdığına kadar bir kez sayılır', () => {
  assert.equal(yarimSureMs([satir({ baslangic: once(200), zaman: once(150) }), satir({ baslangic: once(200), zaman: once(100) }), satir({ baslangic: once(60), zaman: once(30) })]), 130 * 60_000);
  assert.equal(yarimSureMs([]), 0);
});

test('raporcu: yalnız yeşil biten dosya yeşil yazılır; after hatası, geç fırlayan hata ve sıfırdan farklı çıkış kodu düşer (K6)', (t) => {
  const agac = agacAc(t, {
    'a.test.ts': "test('a', () => new Promise((r) => { setTimeout(r, 300); }));",
    'b.test.ts': "test('b', () => {}); after(() => { throw new Error('after'); });",
    'b2.test.ts': "describe('b2', () => { test('x', () => {}); after(() => { throw new Error('after'); }); });",
    'c.test.ts': "test('c', () => {}); setTimeout(() => { throw new Error('gec'); }, 50);",
    'd.test.ts': "test('d', () => {}); process.on('exit', () => { process.exitCode = 3; });",
    'e.test.ts': "test('e dusen', () => { throw new Error('x'); });",
    'f.test.ts': "test('f', () => {}); test('bekleyen iş', { todo: true }, () => { throw new Error('x'); });",
    'g.test.ts': 'process.exit(0);',
    'h.test.ts': '',
    'i.test.ts': "import { kur } from './yardimci.ts'; kur(); test('i', () => {});",
    'yardimci.ts': "export const kur = () => { after(() => { throw new Error('yardimcidaki after'); }); };",
  });
  const k = klasorAc(t);
  const r = adimKos(kayitAc(k), agac);
  assert.deepEqual(adlar(oku(k), true), ['a.test.ts', 'f.test.ts', 'g.test.ts', 'h.test.ts']);
  assert.deepEqual(adlar(oku(k), false), ['b.test.ts', 'b2.test.ts', 'c.test.ts', 'd.test.ts', 'e.test.ts', 'i.test.ts'], 'hatası başka dosyada tanımlı after da kendi dosyasını düşürür');
  assert.notEqual(r.kod, 0);
  assert.match(r.cikti, /e dusen/, 'düşen testin adı çıktıda kalır (K7)');
  assert.deepEqual(r.cagrilar[0]?.at(-1), DESEN, 'kesilmemiş denemenin komutu desenle kalır (K7)');
});

test('araAdimi: yeşil yazılan dosya koşmaz, kalan adla koşar; grup süreleri kayıttan gelir (K1, K5)', (t) => {
  const agac = agacAc(t, { 'a.test.ts': "test('a', () => { throw new Error('koşmamalı'); });", 'b.test.ts': "test('b', () => {});", 'c.test.ts': "test('c', () => {});" });
  const k = klasorAc(t);
  const grup = { dosya: 'sunucu/moduller/ornek/a.test.ts', satir: 3, sutun: 1, ms: 5000 };
  writeFileSync(join(k, ARA_DOSYASI), araMetni(satir({ gruplar: [grup] })) + araMetni(satir()).replace('\t[]', `\t${JSON.stringify([grup])}`));
  const r = adimKos(kayitAc(k), agac);
  assert.deepEqual([r.gecti, r.kod], [true, 0]);
  assert.deepEqual(r.gruplar.map((g) => [g.dosya.slice(-9), g.satir]), [['a.test.ts', 3], ['b.test.ts', 3], ['c.test.ts', 3]], 'iki kez yazılmış satır bir kez sayılır');
  assert.doesNotMatch(r.cikti, /MaxListeners/, 'uyarı sonuçtaki özet satırlarının yerini almasın');
  assert.deepEqual(r.cagrilar[0]?.slice(-2), ['sunucu/moduller/ornek/b.test.ts', 'sunucu/moduller/ornek/c.test.ts']);
  assert.match(r.satirlar.join('\n'), /alınan 1 dosya .* şimdi koşan 2\./);
  assert.deepEqual(adlar(oku(k), true), ['a.test.ts', 'a.test.ts', 'b.test.ts', 'c.test.ts']);
});

test('araAdimiMi: yalnız sunucu modülünün kendi adımı taşınır (K9)', () => {
  assert.deepEqual([
    ADIM.argv, ['node', '--test', 'sunucu/cekirdek/**/*.test.ts'], ['node', '--test', 'araclar/teslim-vt.test.ts'],
    ['vitest', 'run', DESEN], ['node', 'sunucu/cekirdek/goc-calistir.ts'],
  ].map(araAdimiMi), [true, false, false, false, false]);
});

test('araAdimi: ne kayıttan ne koşudan gelen dosya adıyla kırmızıdır (K5)', (t) => {
  const agac = agacAc(t, { 'a.test.ts': '', 'b.test.ts': '', 'c.test.ts': '' });
  const k = klasorAc(t);
  writeFileSync(join(k, ARA_DOSYASI), araMetni(satir()) + araMetni(satir()));
  const r = araAdimi(kayitAc(k), ADIM, join(agac, 'biten.tsv'), dosyaBulucu(agac), () => { writeFileSync(join(agac, 'biten.tsv'), `${JSON.stringify({ dosya: 'sunucu/moduller/ornek/b.test.ts', gecti: true, gruplar: [] })}\n`); });
  assert.equal(r.gecti, false);
  assert.match(r.satirlar.join('\n'), /KIRMIZI test:modul ornek \(sunucu\): 1 dosya .*c\.test\.ts/);
});

test('araAdimi: bütün dosyalar kayıttan gelince süreç başlamaz ve adım öyle yazar; dosyasız modül desenle koşar (K10)', (t) => {
  const agac = agacAc(t, { 'a.test.ts': "test('a', () => { throw new Error('koşmamalı'); });" });
  const k = klasorAc(t);
  writeFileSync(join(k, ARA_DOSYASI), araMetni(satir()));
  const r = adimKos(kayitAc(k), agac);
  assert.deepEqual([r.cagrilar, r.gecti], [[], true]);
  assert.match(r.satirlar[0] ?? '', /^GEÇTİ {3}test:modul ornek \(sunucu\) \(bütün dosyalar yarım denemeden/);

  const bos = adimKos(kayitAc(k), agac, { ad: 'test:modul bos (sunucu)', argv: ['node', '--test', 'sunucu/moduller/bos/**/*.test.ts'] });
  assert.equal(bos.cagrilar[0]?.at(-1), 'sunucu/moduller/bos/**/*.test.ts');
  assert.match(bos.cikti, /tests 0/, 'sıfır test koruması bu satırı arar');

});

test('araAdimi: yarım denemede düşen dosya yeniden koşar, geçerse ilk düşme sonuçta yazar (K3)', (t) => {
  const agac = agacAc(t, { 'a.test.ts': "test('a', () => {});", 'b.test.ts': "test('b', () => { throw new Error('x'); });" });
  const k = klasorAc(t);
  const [a, b] = ['sunucu/moduller/ornek/a.test.ts', 'sunucu/moduller/ornek/b.test.ts'];
  writeFileSync(join(k, ARA_DOSYASI), [satir({ dosya: a, gecti: false }), satir({ dosya: b }), satir({ dosya: b, gecti: false })].map(araMetni).join(''));
  const r = adimKos(kayitAc(k), agac);
  assert.notEqual(r.kod, 0, 'sonradan düşen yeşil sayılmaz ve koşar');
  assert.deepEqual(r.satirlar, [`UYARI   yarım denemede düştü, şimdi geçti: ${a}`]);
  writeFileSync(join(k, ARA_DOSYASI), [satir({ dosya: b, gecti: false }), satir({ dosya: b })].map(araMetni).join(''));
  assert.ok(adimKos(kayitAc(k), agac).satirlar.includes(`UYARI   bir yarım denemede düştü, sonrakinde geçti: ${b}`));
});

// Denemeyi yürüten süreci taklit eder: koşucuyu başlatır, öldürülünce koşucu yetim kalır.
function yarimDeneme(k: AraKaydi, agac: string): ReturnType<typeof spawn> {
  let argv: string[] = [];
  araAdimi(k, ADIM, join(agac, 'biten.tsv'), dosyaBulucu(agac), (a) => { argv = ['--test-concurrency=1', ...a.slice(1)]; });
  const ortam = { ...process.env, TMIV2_ARA_ARGV: JSON.stringify(argv) };
  delete (ortam as NodeJS.ProcessEnv).NODE_TEST_CONTEXT;
  return spawn(process.execPath, ['-e', "require('node:child_process').spawnSync(process.execPath, JSON.parse(process.env.TMIV2_ARA_ARGV), { stdio: 'ignore' })"], { cwd: agac, env: ortam, stdio: 'ignore' });
}
async function satirBekle(klasor: string, n: number): Promise<void> {
  const son = Date.now() + 20_000;
  while (Date.now() < son) {
    if (existsSync(join(klasor, ARA_DOSYASI)) && oku(klasor).length >= n) return;
    await bekle(50);
  }
  assert.fail(`${String(n)} satır yazılmadı`);
}

test('öldürülen deneme: biten dosya kayıtta kalır, yetim koşucu artık yazmaz, yeni deneme yalnız kalanı koşar (K1, K8)', { skip: process.platform === 'win32' }, async (t) => {
  const uyu = (ad: string): string => `test('${ad}', () => new Promise((r) => { setTimeout(r, 1500); }));`;
  const agac = agacAc(t, { 'a.test.ts': "test('a', () => {});", 'b.test.ts': uyu('b'), 'c.test.ts': uyu('c') });
  const k = klasorAc(t);
  const surec = yarimDeneme(kayitAc(k), agac);
  await satirBekle(k, 1);
  const bitti = new Promise((r) => surec.once('exit', r));
  surec.kill('SIGKILL');
  await bitti;
  await bekle(4000);
  assert.deepEqual(adlar(oku(k), true), ['a.test.ts'], 'yetim koşucu yazmadı');
  const r = adimKos(kayitAc(k), agac);
  assert.deepEqual(r.cagrilar[0]?.slice(-2), ['sunucu/moduller/ornek/b.test.ts', 'sunucu/moduller/ornek/c.test.ts']);
  assert.deepEqual([r.kod, r.gecti], [0, true]);
  appendFileSync(join(k, ARA_DOSYASI), araMetni(satir({ anahtar: 'kod=eski kip=hizli', dosya: 'sunucu/moduller/ornek/c.test.ts' })));
  assert.deepEqual(kayitAc(k, 'kod=yeni kip=hizli').gecerli, [], 'eski kodun koşucusu geç yazsa da alınmaz');
});

test('araBitir: sonuna varan deneme kaydı siler; kayıt yoksa hata vermez', (t) => {
  const k = klasorAc(t);
  writeFileSync(join(k, ARA_DOSYASI), araMetni(satir()));
  const kayit = kayitAc(k);
  araBitir(kayit);
  araBitir(kayit);
  assert.equal(existsSync(join(k, ARA_DOSYASI)), false);
});

test('süreli deneme: parçalar aynı taban ucundan olmalı, süresiz deneme bugünkü gibi ağaca bakar (5553 K8)', (t) => {
  const k = klasorAc(t);
  writeFileSync(join(k, ARA_DOSYASI), araMetni(satir()));
  const ac = (taban: string, son?: number): ReturnType<typeof araAc> => araAc(k, 'kod=a kip=hizli', taban, once(0), Date.now(), son);
  assert.equal(ac('eskiuc', SIMDI).kayit.gecerli.length, 1);
  assert.equal(ac('yeniuc').kayit.gecerli.length, 1);
  const baska = ac('yeniuc', SIMDI);
  assert.deepEqual(baska.kayit.gecerli, []);
  assert.deepEqual(baska.satirlar, ['Yarım kalan denemenin kaydı alınmadı, değişen: taban. Ana dal ilerledi; o denemeyi sürdürmek için: --taban-dal eskiuc']);
});

test('süre dolunca yazılan damga dosya sayılmaz, geçen süreyi tamamlar; yalnız bu denemenin satırları sayılır (5553)', (t) => {
  const k = klasorAc(t);
  writeFileSync(join(k, ARA_DOSYASI), araMetni(satir({ gecti: false })));
  const kayit = araAc(k, 'kod=a kip=hizli', 'eskiuc', once(10), Date.now(), SIMDI).kayit;
  appendFileSync(kayit.yol, araMetni(satir({ baslangic: once(10), zaman: once(5), dosya: 'b' })) + araMetni(satir({ baslangic: once(10), zaman: once(5), dosya: 'c', gecti: false })));
  assert.deepEqual(araSureDoldu(kayit), { biten: ['b'], dusen: ['c'] }, 'dışarıdan kesilen eski denemenin düşeni bu denemeyi kızartmaz');
  const sonra = oku(k);
  assert.deepEqual(dosyaSatirlari(sonra).map((s) => s.dosya), ['sunucu/moduller/ornek/a.test.ts', 'b', 'c']);
  assert.ok(yarimSureMs(sonra) >= 40 * 60_000, 'eski 30 dk ve bu denemenin 10 dakikası; damgasız 35 olurdu');
});

test('süresi geçen koşucu dosyayı kayda yazmaz: kesilen dosya düştü sayılmaz (5553 K15)', (t) => {
  const agac = agacAc(t, { 'a.test.ts': "test('a', () => { throw new Error('kesildi'); });" });
  const kos = (son: number): AraSatiri[] => {
    const k = klasorAc(t);
    adimKos(araAc(k, 'kod=a kip=hizli', 'uc', once(0), Date.now(), son).kayit, agac);
    return existsSync(join(k, ARA_DOSYASI)) ? oku(k) : [];
  };
  assert.deepEqual(adlar(kos(Date.now() + 600_000), false), ['a.test.ts'], 'süre dolmadan düşen yazılır'); // saat-serbest: uzak bitiş
  assert.deepEqual(kos(SIMDI - 1), []);
});
