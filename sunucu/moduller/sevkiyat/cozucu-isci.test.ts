import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { filoPlani } from './cozucu.ts';
import type { CozucuAraci, CozucuIsi, CozucuNoktasi, FiloSecenegi } from './cozucu.ts';
import { ayriCoz, ESZAMANLI_COZUM, sirayiCoz, type CozumIstegi } from './cozucu-isci.ts';
import { izgaraYolVerisi } from './test-agi.ts';
import { yolAgiKur } from './yol-agi.ts';

const ag = yolAgiKur(izgaraYolVerisi(40));
const nokta = (anahtar: string, satir: number, sutun: number): CozucuNoktasi =>
  ({ anahtar, ad: anahtar, boylam: 32.70 + sutun * 0.004, enlem: 39.90 + satir * 0.003, durakSuresiDakika: 10 });
const FABRIKA = nokta('F', 0, 0);
const NOKTALAR = Array.from({ length: 12 }, (_, i) => nokta(`N${String(i)}`, (i * 7) % 38, (i * 11) % 38));
const isler: CozucuIsi[] = NOKTALAR.map((n, i) => ({
  anahtar: `t${String(i)}`, tur: 'teslimat', alisNoktasi: null, birakisNoktasi: n.anahtar, kilogram: 100, palet: 1, durakSuresiDakika: null,
  alisPenceresi: null, birakisPenceresi: null, sabitArac: null,
}));
const araclar: CozucuAraci[] = ['K1', 'K2'].map((a) => ({ anahtar: a, ad: a, tur: 'kamyonet', kapasiteKilogram: 1500, kapasitePalet: 8, musaitBaslangic: 480, musaitBitis: 1080, sabitCikis: null, oranlar: {} }));
const secenek = (amac: FiloSecenegi['amac']): FiloSecenegi => ({ gun: 'hafta-ici', amac, kip: 'dagit', yinelemeSiniri: 400, tohum: 7 });
// Süre sınırını denemeyen çağrılar bol süre alır: CI'da eşzamanlı test dosyaları altında açılış ve hesap saniyeler sürebiliyor (4193).
const BOL = 120_000;
const istek = (amac: FiloSecenegi['amac']): CozumIstegi => ({ fabrika: FABRIKA, noktalar: NOKTALAR, isler, araclar, secenek: secenek(amac) });

test('4115: iş parçacığındaki çözüm ana iş parçacığındakiyle aynı plandır; süre matrisi geri döner', async () => {
  const { matris: _m, ...dogrudan } = filoPlani(ag, FABRIKA, NOKTALAR, isler, araclar, secenek('sure'));
  const { planlar, matris } = await ayriCoz({ ag, istekler: [istek('sure'), istek('mesafe')] }, BOL);
  assert.deepEqual(planlar[0], dogrudan);
  assert.equal(planlar.length, 2);
  assert.equal(planlar[1]!.amac, 'mesafe');
  assert.equal(matris?.noktaSayisi, NOKTALAR.length + 1);
  // Matris sonraki çözüme verilince yeniden kurulmaz, plan değişmez.
  assert.deepEqual(sirayiCoz({ ag, istekler: [istek('sure')], matris }).planlar[0], dogrudan);
});

test('5104: iş parçacığı sürecin --import dosyalarını yüklemez (sunucunun açılışı her hesapta yinelenmez)', () => {
  const onYukleme = "data:text/javascript,import { isMainThread } from 'node:worker_threads'; console.log(isMainThread ? 'surec' : 'isci');";
  const kod = `import(${JSON.stringify(new URL('./cozucu-isci.ts', import.meta.url).href)}).then((m) => m.ayriCoz({ ag: {}, istekler: [] }, ${String(BOL)}));`;
  const s = spawnSync(process.execPath, ['--import', onYukleme, '-e', kod], { encoding: 'utf8', timeout: BOL });
  assert.equal(s.status, 0, s.stderr);
  assert.equal(s.stdout.trim(), 'surec');
});

test('4115: çözüm sürerken ana iş parçacığı başka işi yürütür', async () => {
  const sure = performance.now();
  sirayiCoz({ ag, istekler: [istek('sure'), istek('mesafe'), istek('maliyet')] });
  const hesapMs = performance.now() - sure;
  assert.ok(hesapMs > 60, `deneme hesabı ölçülebilir uzunlukta olmalı (${hesapMs.toFixed(0)} ms)`);
  let enUzunAra = 0, son = performance.now();
  const sayac = setInterval(() => { const simdi = performance.now(); enUzunAra = Math.max(enUzunAra, simdi - son); son = simdi; }, 5);
  try {
    await ayriCoz({ ag, istekler: [istek('sure'), istek('mesafe'), istek('maliyet')] }, BOL);
  } finally { clearInterval(sayac); }
  enUzunAra = Math.max(enUzunAra, performance.now() - son);
  // Ana iş parçacığında koşsaydı olay döngüsü hesap süresince dururdu.
  assert.ok(enUzunAra < hesapMs / 2, `olay döngüsü ${enUzunAra.toFixed(0)} ms durdu (hesap ${hesapMs.toFixed(0)} ms)`);
});

test('4115: süre aşılırsa iş parçacığı durur, meşgul hatası döner; sonraki çözüm yine çalışır', async () => {
  await assert.rejects(ayriCoz({ ag, istekler: [istek('sure'), istek('mesafe'), istek('maliyet')] }, 1), (e: Error & { kod?: string }) => /saniyede hesaplanamadı/.test(e.message));
  const { planlar } = await ayriCoz({ ag, istekler: [istek('sure')] }, BOL);
  assert.equal(planlar.length, 1);
});

test('4115: süre sırada beklerken de işler; sıradan düşen çözüm yer tutmaz', async () => {
  const uzun = () => ayriCoz({ ag, istekler: [istek('sure'), istek('mesafe'), istek('maliyet')] }, BOL);
  let ilklerBitti = false;
  const ilkler = Promise.all([uzun(), uzun()].map((p) => p.finally(() => { ilklerBitti = true; })));
  await assert.rejects(ayriCoz({ ag, istekler: [istek('sure')] }, 50), /saniyede hesaplanamadı/);
  assert.equal(ilklerBitti, false, 'sıradaki çözüm süresi dolunca öndekileri beklemeden döner');
  await ilkler;
  assert.equal((await ayriCoz({ ag, istekler: [istek('sure')] }, BOL)).planlar.length, 1);
});

test('4115: sınırdan fazla eşzamanlı çözüm sırayla hepsi biter (yer bırakılınca bekleyen uyanır)', async () => {
  const sonuclar = await Promise.all(Array.from({ length: 5 }, () => ayriCoz({ ag, istekler: [istek('sure')] }, BOL)));
  assert.equal(sonuclar.length, 5);
  for (const s of sonuclar) assert.deepEqual(s.planlar[0], sonuclar[0]!.planlar[0]);
});

test('4115: kurulamayan iş parçacığı ve sırada süresi dolan çözüm yer tutmaz', async () => {
  const yerler = Array.from({ length: ESZAMANLI_COZUM }, (_, i) => i);
  // Kopyalanamayan girdi iş parçacığını kurulmadan düşürür; yer sayısı kadar olsa da bütün yerler geri gelir.
  const bozuk = { ag, istekler: [{ ...istek('sure'), secenek: { ...secenek('sure'), bozuk: () => 0 } as FiloSecenegi }] };
  for (const _ of yerler) await assert.rejects(ayriCoz(bozuk, BOL), /could not be cloned|DataCloneError/);
  // Bütün yerler doluyken sırada bekleyen çözümlerin süresi dolar; yer boşalınca onlar yer almaz.
  const ilkler = Promise.all(yerler.map(() => ayriCoz({ ag, istekler: [istek('sure'), istek('mesafe'), istek('maliyet')] }, BOL)));
  await Promise.all(yerler.map(() => assert.rejects(ayriCoz({ ag, istekler: [istek('sure')] }, 50), /saniyede hesaplanamadı/)));
  await ilkler;
  // Yer sızsaydı bu çözümler sırada kalır, süre dolardı.
  const sonra = await Promise.all(yerler.map(() => ayriCoz({ ag, istekler: [istek('sure')] }, 30_000)));
  assert.equal(sonra.length, ESZAMANLI_COZUM);
});

test('5638: hesaplar açık iş parçacığını yeniden kullanır; süresi dolan ve hesabı düşen kapanır, yol ağı değişince yenisiyle hesaplanır', async () => {
  let acilan = 0;
  const say = () => { acilan++; };
  const tek = (g: Partial<Parameters<typeof ayriCoz>[0]> = {}, sureMs = BOL) => ayriCoz({ ag, istekler: [istek('sure')], ...g }, sureMs);
  // Önceki testlerden boşta kalanlar kapatılır: sayım bu testin açtıklarınadır.
  await Promise.all(Array.from({ length: ESZAMANLI_COZUM }, () => assert.rejects(tek({}, 1), /saniyede hesaplanamadı/)));
  process.on('worker', say);
  try {
    const ilk = await tek();
    for (let i = 0; i < 4; i++) assert.deepEqual((await tek()).planlar, ilk.planlar);
    assert.equal(acilan, 1, 'art arda hesap yeni iş parçacığı açmaz');
    const seyrek = yolAgiKur(izgaraYolVerisi(20));
    const { matris: _m, ...beklenen } = filoPlani(seyrek, FABRIKA, NOKTALAR, isler, araclar, secenek('sure'));
    assert.notDeepEqual(beklenen, ilk.planlar[0], 'deneme ağları farklı plan vermeli');
    assert.deepEqual((await tek({ ag: seyrek })).planlar[0], beklenen);
    assert.deepEqual((await tek()).planlar, ilk.planlar);
    assert.equal(acilan, 1);
    await assert.rejects(tek({ istekler: [{ ...istek('sure'), noktalar: null as unknown as CozucuNoktasi[] }] }), TypeError);
    assert.deepEqual((await tek()).planlar, ilk.planlar);
    assert.equal(acilan, 2, 'hesabı düşen iş parçacığının yerine yenisi açılır');
    await assert.rejects(tek({}, 1), /saniyede hesaplanamadı/);
    assert.deepEqual((await tek()).planlar, ilk.planlar);
    assert.equal(acilan, 3, 'süresi dolan iş parçacığının yerine yenisi açılır');
  } finally { process.off('worker', say); }
});
