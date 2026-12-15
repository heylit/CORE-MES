import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  GECIS_ANI, HIZLI_SERIT_SATIR, ILK_TUR_ANI, ONIZLEME_KAYNAGI_ANI, bozmaKayitlari, dilimAdi, eksikOlculer, farkSinifi, kurguTestSatirlari, resimOlcusu, ithalCoz, komsuModuller, kontrolEt, modulKosuldu, onizlemeFarkiOku, onizlemeKaynagiOku, planTestleriOku, seritBeyaniOku, seritSinifi, vtModulleri, yamaAyrintisi, yetkiDegisimi,
} from './teslim-kontrolleri.ts';
import type { KontrolGirdisi } from './teslim-kontrolleri.ts';

const SONRA = GECIS_ANI + 60_000;
const ONCE = GECIS_ANI - 60_000;

function girdi(ek: Partial<KontrolGirdisi> = {}): KontrolGirdisi {
  return {
    dosyalar: ['sunucu/moduller/stok/servis.ts'], yamaTarihi: SONRA, komsular: [], testSatirlari: [], vtModuller: [], komsuMuafSatirlari: [],
    yetkiKapilari: [], yetkisizTestler: [], yetkiMuaf: false, onizlemeFarki: null, ...ek,
  };
}
const etiketler = (g: KontrolGirdisi) => kontrolEt(g).map((b) => `${b.duzey}:${b.etiket}`);

test('D1 komsuModuller: değişen dosyayı modül içinden dolaylı ithal eden başka modül bulunur; ötesine geçilmez', () => {
  const dosyalar = new Map([
    ['istemci/src/moduller/atolye/GozPaneli.tsx', 'export const G = 1;'],
    ['istemci/src/moduller/atolye/DepoPaneli.tsx', "import { G } from './GozPaneli.tsx';"],
    ['istemci/src/moduller/atolye/disari.ts', "export * from './DepoPaneli.tsx';"],
    ['istemci/src/moduller/stok/Depo.tsx', "import { D } from '../atolye/disari.ts';"],
    ['istemci/src/moduller/plan/Pano.tsx', "import { X } from '../stok/Depo.tsx';"],
    ['istemci/src/moduller/oee/Ilgisiz.tsx', "import { Y } from '../atolye/kurallar.ts';"],
    ['istemci/src/moduller/atolye/kurallar.ts', 'export const Y = 1;'],
  ]);
  const k = komsuModuller(['istemci/src/moduller/atolye/GozPaneli.tsx'], dosyalar);
  assert.deepEqual(k.map((x) => x.modul), ['stok']);
  assert.equal(k[0]?.neden, 'istemci/src/moduller/stok/Depo.tsx -> istemci/src/moduller/atolye/disari.ts');
});

test('D1 komsuModuller: yama birden çok modüle doğrudan dokunursa her biri istenir; tek modülde istenmez', () => {
  const dosyalar = new Map([
    ['istemci/src/moduller/atolye/A.tsx', 'export const A = 1;'],
    ['sunucu/moduller/stok/disari.ts', 'export const S = 1;'],
  ]);
  assert.deepEqual(komsuModuller(['istemci/src/moduller/atolye/A.tsx', 'sunucu/moduller/stok/disari.ts'], dosyalar).map((x) => x.modul), ['atolye', 'stok']);
  assert.deepEqual(komsuModuller(['istemci/src/moduller/atolye/A.tsx'], dosyalar), []);
});

test('D1 komsuModuller: sözleşme dosyası izlenir; test dosyası ve öteki ortak dosyalar kaynak sayılmaz', () => {
  const dosyalar = new Map([
    ['paylasilan/sozlesme/stok.ts', 'export const S = 1;'],
    ['paylasilan/zaman.ts', 'export const Z = 1;'],
    ['sunucu/moduller/satin-alma/uclar.ts', "import { S } from '#paylasilan/sozlesme/stok.ts';\nimport { Z } from '#paylasilan/zaman.ts';"],
    ['istemci/src/moduller/stok/veri.ts', "import { S } from '#paylasilan/sozlesme/stok.ts';"],
    ['sunucu/moduller/stok/servis.test.ts', 'x'],
    ['sunucu/moduller/plan/a.ts', "import x from '../stok/servis.test.ts';"],
  ]);
  assert.deepEqual(komsuModuller(['paylasilan/sozlesme/stok.ts', 'istemci/src/moduller/stok/veri.ts'], dosyalar).map((x) => x.modul), ['satin-alma']);
  assert.deepEqual(komsuModuller(['paylasilan/zaman.ts'], dosyalar), []);
  assert.deepEqual(komsuModuller(['sunucu/moduller/stok/servis.test.ts'], dosyalar), []);
});

test('ithalCoz: göreli, #paylasilan, #cekirdek ve uzantısız yol; paket ithali null', () => {
  const var_ = (y: string) => ['istemci/src/moduller/a/b.tsx', 'paylasilan/x.ts', 'sunucu/cekirdek/db.ts', 'istemci/src/moduller/a/c/index.ts'].includes(y);
  assert.equal(ithalCoz('istemci/src/moduller/a/x.tsx', './b', var_), 'istemci/src/moduller/a/b.tsx');
  assert.equal(ithalCoz('istemci/src/moduller/a/x.tsx', './c', var_), 'istemci/src/moduller/a/c/index.ts');
  assert.equal(ithalCoz('sunucu/moduller/a/x.ts', '#paylasilan/x.ts', var_), 'paylasilan/x.ts');
  assert.equal(ithalCoz('sunucu/moduller/a/x.ts', '#cekirdek/db.ts', var_), 'sunucu/cekirdek/db.ts');
  assert.equal(ithalCoz('sunucu/moduller/a/x.ts', 'react', var_), null);
});

test('D1 kontrol (4243): komşu modülün testi yoksa uyarı (CI koşar), kapı değil; DEVIR satırı, VT-SONUC ya da gerekçe kapatır; olumsuz satır sayılmaz', () => {
  const komsular = [{ modul: 'stok', neden: 'stok/Depo.tsx -> atolye/disari.ts' }];
  assert.deepEqual(etiketler(girdi({ komsular })), ['uyari:komsu-test']);
  assert.deepEqual(etiketler(girdi({ komsular, testSatirlari: ['- npm run test:modul -- stok: pass 409 fail 0'] })), []);
  assert.deepEqual(etiketler(girdi({ komsular, vtModuller: ['stok'] })), []);
  assert.deepEqual(etiketler(girdi({ komsular, komsuMuafSatirlari: [' stok yalniz tipi okur'] })), ['uyari:komsu-test']);
  assert.deepEqual(etiketler(girdi({ komsular, testSatirlari: ['- npm run test:modul -- stok calistirilmadi'] })), ['uyari:komsu-test']);
  // "stok-sayim" adı "stok" sayılmaz.
  assert.equal(modulKosuldu('stok', ['npm run test:modul -- stok-sayim: pass 3 fail 0'], []), false);
  // Yalnız yeşil sonuç yazan satır koşu sayılır.
  assert.equal(modulKosuldu('stok', ['npm run test:modul -- stok: pass 406 fail 3'], []), false);
  assert.equal(modulKosuldu('stok', ['npm run test:modul -- stok: 3 failed, 406 passed'], []), false);
  assert.equal(modulKosuldu('stok', ['KIRMIZI test:modul stok (sunucu)'], []), false);
  assert.equal(modulKosuldu('stok', ['npm run test:modul -- stok'], []), false);
  assert.equal(modulKosuldu('stok', ['npm run test:modul -- stok: Tests 321 passed (321)'], []), true);
  assert.equal(modulKosuldu('stok', ['npm run test:modul -- stok: 45/45'], []), true);
  assert.equal(modulKosuldu('stok', ['npm run test:modul -- stok: 44/45'], []), false);
  // Türkçe sonuç sözcükleri: sıfırdan büyük kaldı/başarısız/hata koşu sayılmaz.
  assert.equal(modulKosuldu('stok', ['npm run test:modul -- stok: 118 geçti, 2 kaldı'], []), false);
  assert.equal(modulKosuldu('stok', ['npm run test:modul -- stok: GEÇTİ 118, başarısız: 1'], []), false);
  assert.equal(modulKosuldu('stok', ['npm run test:modul -- stok: 118 geçti, 3 hata'], []), false);
  assert.equal(modulKosuldu('stok', ['npm run test:modul -- stok: 118 geçti, 0 kaldı'], []), true);
  assert.equal(modulKosuldu('stok', ['npm run test:modul -- stok: 118 geçti, hatasız'], []), true);
});

test('vtModulleri: VT-SONUC.md GEÇTİ satırlarından modül adları', () => {
  assert.deepEqual(vtModulleri('GEÇTİ   test:modul atolye (sunucu)\nGEÇTİ   test:modul atolye (istemci)\nKIRMIZI test:modul stok (sunucu)\n'), ['atolye']);
  assert.deepEqual(vtModulleri(null), []);
  // Bir tarafı kırmızı olan modül sayılmaz.
  assert.deepEqual(vtModulleri('GEÇTİ   test:modul stok (sunucu)\nKIRMIZI test:modul stok (istemci)\n'), []);
});

const YAMA_YETKI = [
  'From 1 Mon Sep 17 00:00:00 2001', 'Date: Wed, 11 Nov 2026 22:00:00 +0000', '',
  'diff --git a/istemci/src/moduller/geometri/Atolye3B.tsx b/istemci/src/moduller/geometri/Atolye3B.tsx',
  '--- a/istemci/src/moduller/geometri/Atolye3B.tsx', '+++ b/istemci/src/moduller/geometri/Atolye3B.tsx',
  '-      sag={<Dugme>Yeniden hesapla</Dugme>}>', '+      sag={<Yetkili islem="geometri.hesapla"><Dugme>Yeniden hesapla</Dugme></Yetkili>}>', '',
].join('\n');
const YAMA_SPEC = (satir: string) => [
  'diff --git a/ekran-testleri/geometri-roller.spec.ts b/ekran-testleri/geometri-roller.spec.ts',
  '--- a/ekran-testleri/geometri-roller.spec.ts', '+++ b/ekran-testleri/geometri-roller.spec.ts', `+${satir}`, '',
].join('\n');

test('yamaAyrintisi: yazar tarihi ve dosya başına eklenen/silinen satırlar', () => {
  const a = yamaAyrintisi(YAMA_YETKI);
  assert.equal(a.tarih, Date.parse('2026-11-11T22:00:00Z'));
  assert.equal(a.satirlar.get('istemci/src/moduller/geometri/Atolye3B.tsx')?.eklenen.length, 1);
  assert.equal(a.satirlar.get('istemci/src/moduller/geometri/Atolye3B.tsx')?.silinen.length, 1);
  assert.equal(yamaAyrintisi('diff --git a/x b/x\n').tarih, null);
});

test('D2 yetkiDegisimi: yetki kapısı satırı bulunur; yetkisiz test yalnız yönetici dışı hesapla sayılır', () => {
  const bos = () => null;
  assert.deepEqual(yetkiDegisimi([yamaAyrintisi(YAMA_YETKI)], bos), { kapilar: ['istemci/src/moduller/geometri/Atolye3B.tsx'], yetkisizTestler: [] });
  assert.deepEqual(yetkiDegisimi([yamaAyrintisi(YAMA_SPEC("  test.use({ hesap: 'ornek.yonetici' });"))], bos).yetkisizTestler, []);
  assert.deepEqual(yetkiDegisimi([yamaAyrintisi(YAMA_SPEC("  test.use({ hesap: 'ornek.mudur' });"))], bos).yetkisizTestler, ['ekran-testleri/geometri-roller.spec.ts']);
  // Hesap satırı dosyada zaten varsa yeni test o bloğa eklenmiş sayılır.
  const dosyada = (y: string) => (y.endsWith('.spec.ts') ? "test.use({ hesap: 'ornek.kalite' });" : null);
  assert.deepEqual(yetkiDegisimi([yamaAyrintisi(YAMA_SPEC('  expect(sayi).toBe(0);'))], dosyada).yetkisizTestler, ['ekran-testleri/geometri-roller.spec.ts']);
  // Test dosyasındaki yetki çağrısı kapı sayılmaz.
  const testte = YAMA_YETKI.replace(/Atolye3B\.tsx/g, 'Atolye3B.test.tsx');
  assert.deepEqual(yetkiDegisimi([yamaAyrintisi(testte)], bos).kapilar, []);
});

test('D2 kontrol: kapı değişip yetkisiz test yoksa kırmızı; test ya da gerekçe kapatır', () => {
  const kapi = { yetkiKapilari: ['istemci/src/moduller/geometri/Atolye3B.tsx'] };
  assert.deepEqual(etiketler(girdi(kapi)), ['kirmizi:yetkisiz-test']);
  assert.deepEqual(etiketler(girdi({ ...kapi, yetkisizTestler: ['ekran-testleri/a.spec.ts'] })), []);
  assert.deepEqual(etiketler(girdi({ ...kapi, yetkiMuaf: true })), ['uyari:yetkisiz-test']);
});

test('D3 onizlemeFarkiOku ve farkSinifi: "yok", madde listesi ve tek satırlık fark', () => {
  assert.deepEqual(onizlemeFarkiOku('# Teslim\n\nÖn izlemeden fark: yok\n'), { yok: true, maddeler: [] });
  const f = onizlemeFarkiOku('## Ön izlemeden fark\n- Düğme adı "Kaydet" oldu (kartta var)\n- Yazım düzeltmesi, 3020 a\n- Yeni sütun — kart ister\n- Renk koyulaştı\n\n## Sonra\n- bu sayılmaz\n');
  assert.deepEqual(f?.maddeler.map((m) => m.sinif), ['kartta-var', '3020a', 'kart-ister', null]);
  assert.deepEqual(onizlemeFarkiOku('On izlemeden fark: on izleme yok, 3020 a hata duzeltmesi')?.maddeler.map((m) => m.sinif), ['3020a']);
  assert.equal(onizlemeFarkiOku('fark yok'), null);
  assert.deepEqual(onizlemeFarkiOku('Önizlemeden fark: yok'), { yok: true, maddeler: [] });
  assert.equal(farkSinifi('KARTTA VAR'), 'kartta-var');
  assert.equal(farkSinifi('30201 a'), null);
});

test('D3 kontrol: yalnız arayüz dosyasında; satır yoksa, sınıfsızsa ya da "kart ister" varsa kırmızı', () => {
  const ekran = { dosyalar: ['istemci/src/moduller/stok/Liste.tsx'] };
  assert.deepEqual(etiketler(girdi(ekran)), ['kirmizi:onizleme-farki']);
  assert.deepEqual(etiketler(girdi({ ...ekran, onizlemeFarki: { yok: true, maddeler: [] } })), []);
  assert.deepEqual(etiketler(girdi({ ...ekran, onizlemeFarki: { yok: false, maddeler: [{ metin: 'a', sinif: 'kartta-var' }, { metin: 'b', sinif: '3020a' }] } })), []);
  assert.deepEqual(etiketler(girdi({ ...ekran, onizlemeFarki: { yok: false, maddeler: [{ metin: 'a', sinif: null }] } })), ['kirmizi:onizleme-farki']);
  assert.deepEqual(etiketler(girdi({ ...ekran, onizlemeFarki: { yok: false, maddeler: [{ metin: 'a', sinif: 'kart-ister' }] } })), ['kirmizi:onizleme-farki']);
  assert.deepEqual(etiketler(girdi({ ...ekran, onizlemeFarki: { yok: false, maddeler: [] } })), ['kirmizi:onizleme-farki']);
  // Sunucu ve test dosyası ekran sayılmaz.
  assert.deepEqual(etiketler(girdi({ dosyalar: ['sunucu/moduller/stok/servis.ts', 'istemci/src/moduller/stok/Liste.test.tsx'] })), []);
});

test('geçiş: karardan önce yazılmış yamada iki kapı da uyarıya iner; tarihsiz yama geçiş sayılmaz; komşu her zaman uyarı (4243)', () => {
  const hepsi = { dosyalar: ['istemci/src/moduller/stok/Liste.tsx'], komsular: [{ modul: 'plan', neden: 'x' }], yetkiKapilari: ['istemci/src/moduller/stok/Liste.tsx'] };
  assert.deepEqual(etiketler(girdi({ ...hepsi, yamaTarihi: ONCE })), ['uyari:komsu-test', 'uyari:yetkisiz-test', 'uyari:onizleme-farki']);
  assert.deepEqual(etiketler(girdi({ ...hepsi, yamaTarihi: null })), ['uyari:komsu-test', 'kirmizi:yetkisiz-test', 'kirmizi:onizleme-farki']);
});

test('4252 onizlemeKaynagiOku: gercek sha, gerekçeli yok, geçersiz ve satırsız', () => {
  assert.deepEqual(onizlemeKaynagiOku('a\nÖn izleme kaynağı: gercek 19256AD2809d prototip.diff 2103a4\n'), { tur: 'gercek', main: '19256ad2809d' });
  assert.deepEqual(onizlemeKaynagiOku('- **On izleme kaynagi:** yok (kartsiz kucuk is, 2.4)'), { tur: 'yok', neden: 'kartsiz kucuk is, 2.4' });
  assert.deepEqual(onizlemeKaynagiOku('Önizleme kaynağı: yok'), { tur: 'gecersiz', metin: 'yok' });
  assert.deepEqual(onizlemeKaynagiOku('On izleme kaynagi: elle cizim'), { tur: 'gecersiz', metin: 'elle cizim' });
  assert.equal(onizlemeKaynagiOku('Ön izlemeden fark: yok'), null);
  assert.deepEqual(onizlemeKaynagiOku('Ön izleme kaynağı: gercek elle'), { tur: 'gecersiz', metin: 'gercek elle' });
  assert.deepEqual(onizlemeKaynagiOku('Ön izleme kaynağı: gercek abc12'), { tur: 'gecersiz', metin: 'gercek abc12' });
  assert.equal(onizlemeKaynagiOku('Not: ön izleme kaynağı: gercek abcdef1 satır başında değil'), null);
});

test('4252 ekran değişen dilimde ön izleme kaynağı: yoksa ya da geçersizse kırmızı, karardan önceki yamada uyarı, ekran yoksa aranmaz', () => {
  const ekran = { dosyalar: ['istemci/src/moduller/stok/Stok.tsx'], onizlemeFarki: { yok: true, maddeler: [] }, yamaTarihi: ONIZLEME_KAYNAGI_ANI + 60_000 };
  assert.deepEqual(etiketler(girdi({ ...ekran, onizlemeKaynagi: { tur: 'gercek', main: 'abc1234' } })), []);
  assert.deepEqual(etiketler(girdi({ ...ekran, onizlemeKaynagi: { tur: 'yok', neden: 'kartsiz kucuk is' } })), []);
  assert.deepEqual(etiketler(girdi({ ...ekran, onizlemeKaynagi: null })), ['kirmizi:onizleme-kaynagi']);
  assert.deepEqual(etiketler(girdi({ ...ekran, onizlemeKaynagi: { tur: 'gecersiz', metin: 'elle' } })), ['kirmizi:onizleme-kaynagi']);
  assert.deepEqual(etiketler(girdi({ ...ekran, onizlemeKaynagi: null, yamaTarihi: ONIZLEME_KAYNAGI_ANI - 1 })), ['uyari:onizleme-kaynagi']);
  assert.deepEqual(etiketler(girdi({ ...ekran, onizlemeKaynagi: null, yamaTarihi: ONIZLEME_KAYNAGI_ANI + 1 })), ['kirmizi:onizleme-kaynagi']);
  // Tarihsiz yama geçiş sayılmaz (3041 a ile aynı).
  assert.deepEqual(etiketler(girdi({ ...ekran, onizlemeKaynagi: null, yamaTarihi: null })), ['kirmizi:onizleme-kaynagi']);
  assert.deepEqual(etiketler(girdi({ dosyalar: ['sunucu/moduller/stok/kurallar.ts'], onizlemeKaynagi: null })), []);
});

test('4252 KURGU "Testler": yalnız bölümdeki depo yollu test dosyaları; eksik plan testi uyarıdır', () => {
  const kurgu = '# Plan\nsunucu/a/eski.test.ts\n## Testler\n| 1 | sunucu/moduller/stok/kurallar.test.ts | kural |\n| 2 | ekran-testleri/stok.spec.ts, kurallar.test.ts |\n| 3 | ekran-testleri/yuk/a.test.mjs |\n## Butun yollar\nsunucu/b/c.test.ts\n';
  assert.deepEqual(planTestleriOku(kurgu), ['sunucu/moduller/stok/kurallar.test.ts', 'ekran-testleri/stok.spec.ts', 'ekran-testleri/yuk/a.test.mjs']);
  assert.deepEqual(planTestleriOku('# Plan\nTestler yok'), []);
  assert.deepEqual(etiketler(girdi({ planTestiEksik: ['ekran-testleri/stok.spec.ts'] })), ['uyari:plan-testi']);
  assert.deepEqual(etiketler(girdi({ planTestiEksik: [] })), []);
});

test('ilk tur resimOlcusu: beş ölçünün yazarlarda görülen adları; kart no ve yapışık sayı ölçü değildir', () => {
  const ornek: [string, string | null][] = [
    ['1280x1000-isler.png', '1280x1000'], ['1280x800-isler.png', '1280x800'], ['768-isler.png', '768'], ['360-isler.png', '360'],
    ['360-130-isler.png', '360-130'], ['768x1000-a.png', '768'], ['360x740-a.png', '360'], ['360x740-130-a.png', '360-130'],
    ['satinalma-1280x800-a-acik.png', '1280x800'], ['g360-4410-menu-360-130.png', '360-130'], ['g360-4410-menu.png', '360'],
    ['1280x1000/isler.png', '1280x1000'], ['1280-isler.png', null], ['4360-fason.png', null], ['1280x720-130-a.png', null], ['ORN-ST-2026-003.png', null],
  ];
  for (const [ad, olcu] of ornek) assert.equal(resimOlcusu(ad), olcu, ad);
  assert.deepEqual(eksikOlculer(['1280x1000-a.png', '1280x800-a.png', '768-a.png', '360-a.png', '360-130-a.png']), []);
  assert.deepEqual(eksikOlculer(['1280-a.png', '360-a.png', '360-130-a.png', '768-a.png']), ['1280x1000', '1280x800']);
  assert.deepEqual(eksikOlculer([]), ['1280x1000', '1280x800', '768', '360', '360-130']);
});

test('ilk tur kurguTestSatirlari: dilim sütunu ya da başlıktaki dilim; alt dilim harfi; bozma beklemeyen satır düşer', () => {
  const kurgu = [
    '## Testler',
    '| No | Dilim | Beklenen | Yer | Bozunca dusmeli |',
    '|---|---|---|---|---|',
    '| T1 | D1 | menu | saf | madde silinince |',
    '| T2 | D2 | uc | PG | yetki kalkinca |',
    '| T3 | D2a | goc | PG | kisit kalkinca |',
    '| T4 | D2 | sekme | istemci | - |',
    '| T5 | D2, D3 | ortak | saf | esleme bozulunca |',
    '| T6 | D20 | baska | saf | x |',
    '### D3 Testler',
    '| No | Ne olcer | Dosya |',
    '|---|---|---|',
    '| T7 | bitir | PG |',
    '| Yol | Beklenen |',
    '| T8 yazili satir degil | x |',
  ].join('\n');
  assert.deepEqual(kurguTestSatirlari(kurgu, 'D2'), ['T2', 'T3', 'T5']);
  assert.deepEqual(kurguTestSatirlari(kurgu, 'd3'), ['T5', 'T7']);
  assert.deepEqual(kurguTestSatirlari(kurgu, 'D2a'), ['T3']);
  assert.deepEqual(kurguTestSatirlari('# Plan\nTestler yok', 'D1'), []);
  assert.equal(dilimAdi('D2'), 'd2');
  assert.equal(dilimAdi('4471-D1b'), 'd1b');
  assert.equal(dilimAdi('onizleme'), null);
});

test('ilk tur bozmaKayitlari: T no ve bozma ya da gerekçeli kapsam dışı aynı satırda; aralık açılır', () => {
  const devir = [
    'Testler: depo.test 8/8 (T1, T2)',
    '- Bozma T3: suzgec kalkinca 7/8',
    '- T4-T6 bozuldu: her biri kirmizi, geri alindi',
    '- T7 kapsam dışı: D7 diliminde',
    '- T8 kapsam disi',
    '- Bozma denemesi: kosul kaldirildi -> kirmizi',
  ].join('\n');
  assert.deepEqual([...bozmaKayitlari(devir)].sort(), ['T3', 'T4', 'T5', 'T6', 'T7']);
});

test('ilk tur kontrolEt: ekran değişen dilimde eksik ölçü ve bozmasız T satırı kırmızı, kapıdan önceki yamada uyarı', () => {
  const ekran = { dosyalar: ['istemci/src/moduller/stok/Isler.tsx'], onizlemeFarki: { yok: true, maddeler: [] } };
  assert.deepEqual(etiketler(girdi({ ...ekran, yamaTarihi: ILK_TUR_ANI, resimEksik: ['768'], bozmaEksik: ['T2'] })), ['kirmizi:resim', 'kirmizi:bozma']);
  assert.deepEqual(etiketler(girdi({ ...ekran, yamaTarihi: ILK_TUR_ANI - 1, resimEksik: ['768'], bozmaEksik: ['T2'] })), ['uyari:resim', 'uyari:bozma']);
  assert.deepEqual(etiketler(girdi({ yamaTarihi: ILK_TUR_ANI, resimEksik: ['768'] })), [], 'ekran değişmeyen dilim resim istemez');
  assert.deepEqual(etiketler(girdi({ ...ekran, yamaTarihi: ILK_TUR_ANI, resimEksik: [], bozmaEksik: [] })), []);
});

test('4505 P6 seritSinifi: kilit listesine dokunan ya da büyük yama tam, istemci modülündeki küçük iş hızlı', () => {
  const satirli = (f: string, n: number) => yamaAyrintisi(`diff --git a/${f} b/${f}\n--- a/${f}\n+++ b/${f}\n${'+x\n'.repeat(n)}`);
  const sinif = (dosyalar: string[], ek: { ayrintilar?: ReturnType<typeof yamaAyrintisi>[]; yetkiKapilari?: string[]; ortak?: string[]; yeniEkran?: string[] } = {}) =>
    seritSinifi({ dosyalar, ayrintilar: ek.ayrintilar ?? [], yetkiKapilari: ek.yetkiKapilari ?? [], ortak: ek.ortak ?? [], yeniEkran: ek.yeniEkran ?? [] });
  const ekran = 'istemci/src/moduller/stok/Isler.tsx';
  assert.deepEqual(sinif([ekran, 'istemci/src/moduller/stok/Isler.test.tsx'], { ayrintilar: [satirli(ekran, 40)] }), { tur: 'hizli' });
  const nedenler = (dosyalar: string[], ek = {}) => { const s = sinif(dosyalar, ek); return s.tur === 'tam' ? s.nedenler.map((n) => n.split(':')[0]) : []; };
  assert.deepEqual(nedenler(['sunucu/gocler/20261215000000_a.sql']), ['göç']);
  assert.deepEqual(nedenler(['sunucu/moduller/stok/sorgular.ts']), ['sorgu']);
  assert.deepEqual(nedenler(['sunucu/moduller/stok/kurallar.ts']), ['veri']);
  assert.deepEqual(nedenler(['sunucu/moduller/stok/kurallar.test.ts']), []);
  assert.deepEqual(nedenler([ekran], { yetkiKapilari: [ekran] }), ['yetki']);
  assert.deepEqual(nedenler(['istemci/src/moduller/yetki-merkezi/Roller.tsx']), ['yetki']);
  assert.deepEqual(nedenler(['paylasilan/sozlesme/stok.ts'], { ortak: ['paylasilan/sozlesme/stok.ts'] }), ['paylaşılan']);
  assert.deepEqual(nedenler(['araclar/x.ts'], { ortak: ['araclar/x.ts'] }), ['ortak nokta']);
  assert.deepEqual(nedenler([ekran], { yeniEkran: [ekran] }), ['yeni ekran']);
  assert.deepEqual(nedenler([ekran], { ayrintilar: [satirli(ekran, HIZLI_SERIT_SATIR + 1)] }), ['büyük']);
  assert.deepEqual(nedenler([ekran], { ayrintilar: [satirli(ekran, HIZLI_SERIT_SATIR)] }), []);
  assert.deepEqual(nedenler(['ekran-testleri/stok.spec.ts'], { ayrintilar: [satirli('ekran-testleri/stok.spec.ts', 900)] }), []);
});

test('4505 P6 seritBeyaniOku: "Serit: hizli|tam", Türkçe harfle de; başka söz sayılmaz', () => {
  assert.equal(seritBeyaniOku('a\n- **Şerit: hızlı**\n'), 'hizli');
  assert.equal(seritBeyaniOku('Serit: tam (veri)'), 'tam');
  assert.equal(seritBeyaniOku('hizli serit beklenir'), null);
});
