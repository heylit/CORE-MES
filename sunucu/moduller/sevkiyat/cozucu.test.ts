import assert from 'node:assert/strict';
import { test } from 'node:test';
import { aracOranlari, FABRIKA_YOLA_BAGLANMIYOR, filoPlani, NOKTA_TURKIYE_DISINDA, rotaMaliyeti, YOL_BAGLANTISI_NEDENLERI } from './cozucu.ts';
import { ARAC_HIZ_KATSAYISI, EN_COK_SEFER } from './kurallar.ts';
import type { CozucuAraci, CozucuIsi, CozucuNoktasi, FiloSecenegi } from './cozucu.ts';
import { izgaraYolVerisi } from './test-agi.ts';
import { YUK_ORNEKLERI } from '#paylasilan/test-fiksturleri/sevk-yuku-ornekleri.ts';
import { metreArasi, yolAgiKur } from './yol-agi.ts';

const ag = yolAgiKur(izgaraYolVerisi());
const nokta = (anahtar: string, satir: number, sutun: number): CozucuNoktasi =>
  ({ anahtar, ad: anahtar, boylam: 32.70 + sutun * 0.01, enlem: 39.90 + satir * 0.01, durakSuresiDakika: 10 });
const FABRIKA = nokta('F', 0, 0);
const NOKTALAR = [nokta('A', 2, 9), nokta('B', 9, 3), nokta('C', 6, 6), nokta('D', 10, 10), nokta('E', 4, 1)];
const is = (anahtar: string, g: Partial<CozucuIsi> = {}): CozucuIsi => ({
  anahtar, tur: 'teslimat', alisNoktasi: null, birakisNoktasi: 'A', kilogram: 100, palet: 1, durakSuresiDakika: null,
  alisPenceresi: null, birakisPenceresi: null, sabitArac: null, ...g,
});
const arac = (anahtar: string, g: Partial<CozucuAraci> = {}): CozucuAraci => ({
  anahtar, ad: anahtar, tur: 'kamyonet', kapasiteKilogram: 1500, kapasitePalet: 4, musaitBaslangic: 480, musaitBitis: 1080, sabitCikis: null, oranlar: {}, ...g,
});
const SECENEK: FiloSecenegi = { gun: 'hafta-ici', amac: 'sure', kip: 'dagit', yinelemeSiniri: 300, tohum: 7 };
const coz = (isler: CozucuIsi[], araclar: CozucuAraci[], g: Partial<FiloSecenegi> = {}) =>
  filoPlani(ag, FABRIKA, NOKTALAR, isler, araclar, { ...SECENEK, ...g });
const rotasi = (p: ReturnType<typeof coz>, a: string) => p.rotalar.find((r) => r.arac === a);
const islerOf = (p: ReturnType<typeof coz>, a: string) => rotasi(p, a)?.duraklar.filter((d) => d.is !== null).map((d) => d.is) ?? [];

test('hiçbir aracın kapasitesine sığmayan iş atanamaz, nedeni yazılır', () => {
  const p = coz([is('agir', { kilogram: 5000 }), is('hafif')], [arac('K1')]);
  assert.deepEqual(p.atanamayan, [{ is: 'agir', neden: 'Hiçbir aracın kapasitesi yetmiyor' }]);
  assert.deepEqual(islerOf(p, 'K1'), ['hafif']);
});

test('süre sınırı dolunca arama durur, eldeki geçerli çözüm döner; sınır yoksa yineleme bütçesi kullanılır', () => {
  const isler = [is('t1'), is('t2', { birakisNoktasi: 'B' }), is('t3', { birakisNoktasi: 'C' }), is('t4', { birakisNoktasi: 'D' })];
  const sinirli = coz(isler, [arac('K1'), arac('K2')], { sureSiniriMs: 0 });
  assert.equal(sinirli.yineleme, 0);
  assert.deepEqual(sinirli.atanamayan, []);
  assert.equal(sinirli.rotalar.flatMap((r) => r.duraklar.filter((d) => d.is !== null)).length, 4);
  assert.equal(coz(isler, [arac('K1'), arac('K2')]).yineleme, SECENEK.yinelemeSiniri);
});

test('aynı noktada art arda iki iş tek yanaşmadır: durak en uzun işin süresi kadar sürer', () => {
  const p = coz([is('t1', { birakisNoktasi: 'C' }), is('t2', { birakisNoktasi: 'C', durakSuresiDakika: 25 })], [arac('K1')]);
  const r = rotasi(p, 'K1')!, [ilk, ikinci] = r.duraklar.filter((d) => d.is !== null);
  assert.equal(ilk!.nokta, ikinci!.nokta);
  assert.equal(ikinci!.ayrilis - ilk!.baslama, 25, 'toplam 10 + 25 değil, en uzunu 25');
  assert.deepEqual(r.seferler[0]!.durakSureleri, [25]);
});

test('palet kapasitesi de sınırdır: sefer yükü kapasiteyi aşmaz, gerekirse ara dönüşle ikinci sefer açılır', () => {
  const p = coz([is('t1', { palet: 3, birakisNoktasi: 'A' }), is('t2', { palet: 3, birakisNoktasi: 'C' })], [arac('K1')]);
  const r = rotasi(p, 'K1')!;
  assert.equal(p.atanamayan.length, 0);
  assert.equal(r.seferler.length, 2);
  for (const s of r.seferler) assert.ok(s.yukPalet <= 4);
  assert.equal(r.kurallaraUygun, true);
});

test('al-bırak işinde alış ve bırakış aynı araçta, aynı seferde ve alış önce', () => {
  const p = coz([is('ab', { tur: 'aktarma', alisNoktasi: 'D', birakisNoktasi: 'E' }), is('t', { birakisNoktasi: 'B' })], [arac('K1'), arac('K2')]);
  const r = p.rotalar.find((x) => x.duraklar.some((d) => d.is === 'ab'))!;
  const al = r.duraklar.findIndex((d) => d.is === 'ab' && d.alis), birak = r.duraklar.findIndex((d) => d.is === 'ab' && !d.alis);
  assert.ok(al >= 0 && birak > al);
  assert.equal(r.duraklar.slice(al, birak).some((d) => d.is === null), false, 'arada fabrikaya dönüş yok');
});

test('zaman penceresi: varış pencere sonundan sonra değildir; erken gelen bekler', () => {
  const p = coz([is('erken', { birakisNoktasi: 'D', birakisPenceresi: [720, 780] }), is('serbest', { birakisNoktasi: 'E' })], [arac('K1')]);
  const d = rotasi(p, 'K1')!.duraklar.find((x) => x.is === 'erken')!;
  assert.ok(d.baslama >= 720 && d.baslama <= 780.01, `${d.baslama}`);
  assert.ok(d.varis <= 780.01);
});

test('yetişilemeyen pencere atanamaz, nedeni zaman penceresidir', () => {
  const p = coz([is('imkansiz', { birakisNoktasi: 'D', birakisPenceresi: [400, 420] }), is('t')], [arac('K1')]);
  assert.deepEqual(p.atanamayan, [{ is: 'imkansiz', neden: 'Zaman penceresine yetişilemiyor' }]);
});

test('SVK-28: araç müsaitlik bitişinden önce fabrikaya döner; sığmayan iş atanamaz', () => {
  // Her iş aracın paletini doldurur (ayrı sefer); müsaitlik tek seferin bitişine kadar.
  const isler = [is('t1', { birakisNoktasi: 'D', palet: 4 }), is('t2', { birakisNoktasi: 'D', palet: 4 })];
  const tekSefer = rotasi(coz(isler.slice(0, 1), [arac('K1')]), 'K1')!;
  const p = coz(isler, [arac('K1', { musaitBaslangic: 480, musaitBitis: tekSefer.donus + 5 })]);
  const r = rotasi(p, 'K1')!;
  assert.ok(r.donus <= tekSefer.donus + 5.01, `${r.donus}`);
  assert.equal(p.atanamayan.length, 1);
  assert.match(p.atanamayan[0]!.neden, /[Mm]üsaitlik/);
});

test('SVK-16: sabit araçlı iş yalnız o araca gider', () => {
  const p = coz([is('s1', { sabitArac: 'K2', birakisNoktasi: 'E' }), is('s2', { birakisNoktasi: 'E' })], [arac('K1'), arac('K2')]);
  assert.ok(islerOf(p, 'K2').includes('s1'));
  assert.equal(islerOf(p, 'K1').includes('s1'), false);
});

test('dağıtım kilitli aracın rotasına dokunmaz; kilitsiz aracın elle dizilmiş rotasını yeniden kurar', () => {
  const isler = [is('a', { birakisNoktasi: 'A' }), is('b', { birakisNoktasi: 'B' }), is('c', { birakisNoktasi: 'C' })];
  const baslangic = [{ arac: 'K1', ogeler: [{ is: 'b', alis: false }, { is: 'a', alis: false }] }];
  const p = coz(isler, [arac('K1'), arac('K2')], { baslangic, kilitliAraclar: ['K1'] });
  assert.deepEqual(islerOf(p, 'K1'), ['b', 'a']);
  assert.deepEqual(islerOf(p, 'K2'), ['c']);
});

test('değerlendirme kipi rotayı değiştirmez, kural ihlalini uyarıyla gösterir', () => {
  const isler = [is('a', { birakisNoktasi: 'A', palet: 3 }), is('b', { birakisNoktasi: 'B', palet: 3 })];
  const p = coz(isler, [arac('K1')], { kip: 'degerlendir', baslangic: [{ arac: 'K1', ogeler: [{ is: 'b', alis: false }, { is: 'a', alis: false }] }] });
  const r = rotasi(p, 'K1')!;
  assert.deepEqual(islerOf(p, 'K1'), ['b', 'a']);
  assert.equal(r.kurallaraUygun, false);
  assert.equal(r.uyarilar.length, 1);
  assert.equal(p.yineleme, 0);
});

test('değerlendirmede en çok sefer aşımı uyarıdır', () => {
  const isler = ['a', 'b', 'c', 'd'].map((x, i) => is(x, { birakisNoktasi: NOKTALAR[i]!.anahtar }));
  const ogeler = isler.flatMap((x, i) => (i ? [{ araDonus: true as const }, { is: x.anahtar, alis: false }] : [{ is: x.anahtar, alis: false }]));
  const p = coz(isler, [arac('K1', { musaitBitis: 1440 })], { kip: 'degerlendir', baslangic: [{ arac: 'K1', ogeler }] });
  assert.equal(rotasi(p, 'K1')!.seferler.length, EN_COK_SEFER + 1);
  assert.ok(rotasi(p, 'K1')!.uyarilar.some((u) => u.includes(`En çok ${EN_COK_SEFER} sefer`)));
});

test('çözüm tohumla belirlenimcidir', () => {
  const isler = NOKTALAR.map((n, i) => is(`t${i}`, { birakisNoktasi: n.anahtar, kilogram: 300 + i * 50 }));
  const iki = [coz(isler, [arac('K1'), arac('K2')]), coz(isler, [arac('K1'), arac('K2')])];
  assert.deepEqual(iki[0]!.rotalar.map((r) => [r.arac, r.duraklar.map((d) => d.is)]), iki[1]!.rotalar.map((r) => [r.arac, r.duraklar.map((d) => d.is)]));
  assert.equal(iki[0]!.toplamDakika, iki[1]!.toplamDakika);
});

test('zaman çizelgesi: teslimat seferi yükleme süresiyle başlar, duraklar sırayla ilerler, dönüş son ayrılıştan sonradır', () => {
  const p = coz([is('a', { birakisNoktasi: 'A' }), is('c', { birakisNoktasi: 'C' })], [arac('K1')]);
  const r = rotasi(p, 'K1')!;
  assert.equal(r.seferler[0]!.cikis - r.seferler[0]!.baslangic, 15, 'fabrikada 15 dk yükleme');
  assert.equal(r.seferler[0]!.durakSureleri.length, r.seferler[0]!.noktalar.length);
  let t = r.seferler[0]!.cikis;
  for (const d of r.duraklar) { assert.ok(d.varis > t - 1e-9); assert.ok(d.ayrilis >= d.baslama); t = d.ayrilis; }
  assert.ok(r.donus > t);
});

test('maliyet: km x TL/km + saat x TL/saat + günlük sabit; girilmeyen oran araç türünden', () => {
  const o = aracOranlari({ tur: 'kamyon', oranlar: { saat: 500 } });
  assert.equal(o.saat, 500);
  assert.equal(rotaMaliyeti({ kilometre: 10, saat: 300, gunluk: 1000 }, 20, 90), 200 + 450 + 1000);
  const p = coz([is('a', { birakisNoktasi: 'A' })], [arac('K1')], { amac: 'maliyet' });
  const r = rotasi(p, 'K1')!;
  assert.ok(Math.abs(r.maliyet - rotaMaliyeti(r.oranlar, r.kilometre, r.donus - r.cikis)) < 1e-6);
});

test('en kısa amacında toplam km en hızlı amacındakinden fazla değildir', () => {
  const isler = NOKTALAR.map((n, i) => is(`t${i}`, { birakisNoktasi: n.anahtar }));
  const hizli = coz(isler, [arac('K1')], { amac: 'sure' }), kisa = coz(isler, [arac('K1')], { amac: 'mesafe' });
  assert.ok(kisa.kilometre <= hizli.kilometre + 1e-6, `${kisa.kilometre} <= ${hizli.kilometre}`);
});

test('alım dönüşünde fabrikada 15 dk boşaltma vardır (teslimatın dönüşünde yoktur)', () => {
  // Gece trafiği yok: aynı noktadan fabrikaya dönüş süresi iki araçta aynıdır, fark boşaltmadır.
  const gece = { musaitBaslangic: 60, musaitBitis: 300 };
  const p = coz([is('alim', { tur: 'alim', alisNoktasi: 'C', birakisNoktasi: null, sabitArac: 'K1' }), is('teslim', { birakisNoktasi: 'C', sabitArac: 'K2' })],
    [arac('K1', gece), arac('K2', gece)], { kip: 'dagit' });
  const donusSuresi = (a: string) => { const r = rotasi(p, a)!; return r.donus - r.duraklar[r.duraklar.length - 1]!.ayrilis; };
  assert.ok(Math.abs(donusSuresi('K1') - donusSuresi('K2') - 15) < 0.5, `${donusSuresi('K1')} - ${donusSuresi('K2')}`);
});

test('çözücü bir araca günde en çok 3 sefer verir; dördüncü seferlik iş yerleşemez', () => {
  // Her iş aracın palet kapasitesini doldurur: her iş ayrı sefer ister.
  const isler = ['A', 'B', 'C', 'D'].map((n) => is(`dolu${n}`, { birakisNoktasi: n, palet: 4 }));
  const p = coz(isler, [arac('K1', { musaitBaslangic: 300, musaitBitis: 1440 })]);
  assert.equal(rotasi(p, 'K1')!.seferler.length, 3);
  assert.equal(p.atanamayan.length, 1);
});

// Izgaranın çok dışındaki nokta en yakın düğümü bulamaz (dugum -1); çözücü bunu matrise sokmamalı.
const UZAK = { anahtar: 'U', ad: 'U', boylam: 29.0, enlem: 41.0, durakSuresiDakika: 10 } satisfies CozucuNoktasi;

test('K23: yolların dışındaki nokta her amaçta kuş uçuşu x 1,3 km ve 75 km/sa ile hesaplanır; içerdeki rota tahmin sayılmaz', () => {
  for (const amac of ['sure', 'mesafe', 'maliyet'] as const) {
    const p = filoPlani(ag, FABRIKA, [...NOKTALAR, UZAK], [is('uzak', { birakisNoktasi: 'U' }), is('yakin')], [arac('K1'), arac('K2')], { ...SECENEK, amac, kip: 'degerlendir',
      baslangic: [{ arac: 'K1', ogeler: [{ is: 'uzak', alis: false }] }, { arac: 'K2', ogeler: [{ is: 'yakin', alis: false }] }] });
    assert.deepEqual(p.atanamayan, [], amac);
    const [uzak, yakin] = [p.rotalar.find((r) => r.arac === 'K1')!, p.rotalar.find((r) => r.arac === 'K2')!];
    const beklenen = 2 * 1.3 * metreArasi([FABRIKA.boylam, FABRIKA.enlem], [UZAK.boylam, UZAK.enlem]) / 1000;
    assert.ok(Math.abs(uzak.kilometre - beklenen) < 0.1, `${amac} ${uzak.kilometre} ${beklenen}`);
    assert.ok(Math.abs(uzak.surusDakika * ARAC_HIZ_KATSAYISI[arac('K1').tur] - (beklenen / 75) * 60) < 0.1, amac);
    assert.deepEqual([uzak.yaklasik, yakin.yaklasik], [true, false], amac);
  }
});

test('K23: Türkiye dışında görünen konum tahmin edilmez, konumu düzeltilsin diye nedeniyle döner', () => {
  const TERS = { ...UZAK, enlem: UZAK.boylam, boylam: UZAK.enlem };
  const p = filoPlani(ag, FABRIKA, [...NOKTALAR, TERS], [is('ters', { birakisNoktasi: 'U' }), is('yakin')], [arac('K1')], { ...SECENEK, kip: 'degerlendir', baslangic: [{ arac: 'K1', ogeler: [{ is: 'ters', alis: false }, { is: 'yakin', alis: false }] }] });
  assert.deepEqual([p.atanamayan, p.rotalar[0]!.duraklar.map((d) => d.is), YOL_BAGLANTISI_NEDENLERI.has(NOKTA_TURKIYE_DISINDA)], [[{ is: 'ters', neden: NOKTA_TURKIYE_DISINDA }], ['yakin'], true]);
});

test('K23: tahmini rotada saat uyarısı kural ihlali sayılmaz, kapasite aşımı sayılır; bilinen yolda ikisi de sayılır', () => {
  const uygun = (nokta: string, ek: Partial<CozucuIsi>, a = arac('K1')) => {
    const p = filoPlani(ag, FABRIKA, [...NOKTALAR, UZAK], [is('x', { birakisNoktasi: nokta, ...ek })], [a], { ...SECENEK, kip: 'degerlendir', baslangic: [{ arac: 'K1', ogeler: [{ is: 'x', alis: false }] }] });
    const r = p.rotalar[0]!;
    const uyarilar = [...r.uyarilar, ...r.duraklar.flatMap((d) => d.uyarilar)];
    const notlu = uyarilar.filter((u) => u.endsWith('(yol tahmini, onayı durdurmaz)'));
    assert.equal(notlu.some((u) => u.includes('kapasite')), false, 'kapasite aşımı durdurur');
    return [uyarilar.length > 0, r.kurallaraUygun, notlu.length > 0];
  };
  assert.deepEqual(uygun('U', { birakisPenceresi: [480, 485] }), [true, true, true]);
  assert.deepEqual(uygun('U', { kilogram: 1e6 }), [true, false, true], 'kapasite yine engel');
  assert.deepEqual(uygun('A', { birakisPenceresi: [1, 2] }), [true, false, false]);
});

test('K23: elle yazılan yol iki yönde de tahminin yerine geçer, süresi araç hızına bölünmez; şehirdeki yerle arası yine tahmindir', () => {
  const elleli = (elleYol: { kilometre: number; dakika: number }) => ({ ...UZAK, elleYol });
  const coz2 = (u: CozucuNoktasi, ogeler: string[], amac: 'sure' | 'mesafe' | 'maliyet', oncekiMatris?: Parameters<typeof filoPlani>[6], a = arac('K1')) => {
    const p = filoPlani(ag, FABRIKA, [...NOKTALAR, u, { ...UZAK, anahtar: 'V', enlem: 40.5 }], [is('uzak', { birakisNoktasi: 'U' }), is('yakin'), is('obur', { birakisNoktasi: 'V' })].filter((i) => ogeler.includes(i.anahtar)), [a],
      { ...SECENEK, amac, kip: 'degerlendir', baslangic: [{ arac: 'K1', ogeler: ogeler.map((x) => ({ is: x, alis: false })) }] }, oncekiMatris);
    return { r: p.rotalar[0]!, matris: p.matris };
  };
  for (const amac of ['sure', 'mesafe', 'maliyet'] as const) {
    const { r, matris } = coz2(elleli({ kilometre: 450.5, dakika: 300 }), ['uzak'], amac);
    assert.deepEqual([r.kilometre, r.surusDakika, r.yaklasik], [901, 600, false], amac);
    const uyarilar = [...r.uyarilar, ...r.duraklar.flatMap((d) => d.uyarilar)];
    assert.deepEqual([uyarilar.length > 0, uyarilar.every((u) => u.endsWith('(il dışı sefer, onayı durdurmaz)')), r.kurallaraUygun], [true, true, true], `${amac}: saat aşımı yazar, durdurmaz`);
    const yeni = coz2(elleli({ kilometre: 460, dakika: 320 }), ['uzak'], amac, matris);
    assert.deepEqual([yeni.r.kilometre, yeni.r.surusDakika], [920, 640], `${amac}: değişen yol saklı hesaptan okunmaz`);
  }
  const { r: karisik } = coz2(elleli({ kilometre: 450.5, dakika: 300 }), ['yakin', 'uzak'], 'sure');
  assert.deepEqual([karisik.yaklasik, karisik.ayaklar.map((a) => [a.tahmin ?? false, a.duz !== undefined])], [true, [[false, false], [true, true], [false, true]]]);
  assert.equal(karisik.ayaklar[1]!.metre, 450500);
  const { r: ikiUzak } = coz2(elleli({ kilometre: 450.5, dakika: 300 }), ['uzak', 'obur'], 'sure');
  assert.equal(ikiUzak.ayaklar[1]!.metre, 1.3 * metreArasi([29, 41], [29, 40.5]), 'iki il dışı yerin arası kuş uçuşundan');
  const kapasite = coz2(elleli({ kilometre: 450.5, dakika: 300 }), ['uzak'], 'sure', undefined, arac('K1', { kapasiteKilogram: 1 })).r;
  assert.equal(kapasite.kurallaraUygun, false, 'kapasite yine engel');
});

test('K23: elle yazılan yol, yer sokak haritasına bağlansa da hesabın yerine geçer; öteki yerlerle arası haritadan kalır', () => {
  const YOL = { kilometre: 77, dakika: 60 };
  for (const [ad, yer] of [['haritanın kenarı', nokta('U', 10, 12)], ['haritanın içi', nokta('U', 2, 8)], ['haritanın dışı', UZAK]] as const) {
    const coz2 = (u: CozucuNoktasi, ogeler: string[], amac: 'sure' | 'mesafe' | 'maliyet' = 'sure') => filoPlani(ag, FABRIKA, [...NOKTALAR, u], [is('yazili', { birakisNoktasi: 'U' }), is('yakin')].filter((i) => ogeler.includes(i.anahtar)), [arac('K1')],
      { ...SECENEK, amac, kip: 'degerlendir', baslangic: [{ arac: 'K1', ogeler: ogeler.map((x) => ({ is: x, alis: false })) }] }).rotalar[0]!;
    const bagli = ad !== 'haritanın dışı';
    assert.equal(coz2(yer, ['yazili']).ayaklar[0]!.kenarlar.length > 0, bagli, `${ad}: km yazılmadan`);
    for (const amac of ['sure', 'mesafe', 'maliyet'] as const) {
      const r = coz2({ ...yer, elleYol: YOL }, ['yazili'], amac);
      assert.deepEqual([r.kilometre, r.surusDakika, r.yaklasik, r.ayaklar.map((a) => a.duz !== undefined)], [154, 120, false, [true, true]], `${ad} ${amac}`);
    }
    const ara = coz2({ ...yer, elleYol: YOL }, ['yakin', 'yazili']);
    assert.deepEqual([ara.ayaklar[1]!.kenarlar.length > 0, ara.ayaklar[2]!.metre], [bagli, 77_000], `${ad}: iki yer arası`);
  }
});

test('K23: haritaya bağlanan yere km yazılınca saat sınırı kalkmaz, aynı seferdeki öteki işin geç kalması da durdurur; yalnız dışarıdaki yer serbesttir', () => {
  const YOL = { kilometre: 12, dakika: 20 };
  for (const [yer, uygun] of [[nokta('U', 10, 12), false], [nokta('U', 2, 8), false], [UZAK, true]] as const) for (const elleYol of [YOL, null]) {
    const olc = (yakin: Partial<CozucuIsi>, a: CozucuAraci) => {
      const r = filoPlani(ag, FABRIKA, [...NOKTALAR, { ...yer, elleYol }], [is('yazili', { birakisNoktasi: 'U' }), is('yakin', yakin)], [a],
        { ...SECENEK, kip: 'degerlendir', baslangic: [{ arac: 'K1', ogeler: [{ is: 'yazili', alis: false }, { is: 'yakin', alis: false }] }] }).rotalar[0]!;
      const uyarilar = [...r.uyarilar, ...r.duraklar.flatMap((d) => d.uyarilar)];
      return [uyarilar.length > 0, uyarilar.some((u) => u.endsWith('onayı durdurmaz)')), r.kurallaraUygun];
    };
    const ad = `${yer.enlem} ${elleYol === null ? 'km yok' : 'km yazılı'}`;
    assert.deepEqual(olc({ birakisPenceresi: [480, 485] }, arac('K1')), [true, uygun, uygun], `${ad}: geç kalma`);
    assert.deepEqual(olc({}, arac('K1', { musaitBitis: 500 })), [true, uygun, uygun], `${ad}: müsaitlik`);
  }
});

test('fabrika ağa bağlanamıyorsa bütün işler atanamaz ve çözücü çökmez', () => {
  const p = filoPlani(ag, { ...UZAK, anahtar: 'F' }, NOKTALAR, [is('t1'), is('t2', { birakisNoktasi: 'C' })], [arac('K1')], SECENEK);
  assert.deepEqual(p.atanamayan.map((a) => a.neden), [FABRIKA_YOLA_BAGLANMIYOR, FABRIKA_YOLA_BAGLANMIYOR]);
  assert.equal(p.rotalar.length, 0);
});

// 4935: örnek tablosu ekranın hesabıyla ortaktır (paylasilan/test-fiksturleri/sevk-yuku-ornekleri.ts).
const ORNEK_NOKTALARI = new Map([[1, 'A'], [2, 'B'], [3, 'C']]);
for (const o of YUK_ORNEKLERI) test(`4935 rota hesabının yükü: ${o.ad}`, () => {
  const isler = o.isler.map((i) => is(String(i.id), {
    tur: i.tur, alisNoktasi: ORNEK_NOKTALARI.get(i.alisNoktasiId ?? 0) ?? null, birakisNoktasi: ORNEK_NOKTALARI.get(i.birakisNoktasiId ?? 0) ?? null,
    kilogram: i.agirlikKilogram === null ? null : Number(i.agirlikKilogram), palet: i.paletSayisi, durakPaleti: i.durakPaleti,
  }));
  const r = rotasi(coz(isler, [arac('K1', { kapasiteKilogram: 1000 })], { kip: 'degerlendir', baslangic: [{ arac: 'K1', ogeler: o.ogeler.map((x) => ('araDonus' in x ? x : { is: String(x.isId), alis: x.alis })) }] }), 'K1')!;
  assert.deepEqual({ kilogram: r.enCokKilogram, palet: r.enCokPalet, bilinmeyenKilogram: r.bilinmeyenKilogram, bilinmeyenPalet: r.bilinmeyenPalet }, o.beklenen);
  const uyarilar = [...r.uyarilar, ...r.duraklar.flatMap((d) => d.uyarilar)];
  assert.equal(uyarilar.length > 0, o.uyari, uyarilar.join(' | '));
  assert.equal(r.kurallaraUygun, !o.uyari, 'bilinmeyen yük tek başına uyarı değildir');
});

test('4935: kapasite uyarısı yalnız aşanı yazar; bilinmeyen kalem varsa sayı en az diye geçer', () => {
  const uyarilar = (...isler: Partial<CozucuIsi>[]) => rotasi(coz(isler.map((g, i) => is(`t${i}`, g)), [arac('K1', { kapasiteKilogram: 1500 })], { kip: 'degerlendir', baslangic: [{ arac: 'K1', ogeler: isler.map((_, i) => ({ is: `t${i}`, alis: false })) }] }), 'K1')!.uyarilar;
  const bas = '1. sefer yüklemesi kapasiteyi aşıyor: ';
  assert.deepEqual(uyarilar({ kilogram: 1800.5, palet: 2 }), [`${bas}1.800,5 / 1.500 kg`]);
  assert.deepEqual(uyarilar({ kilogram: 1800, palet: 2 }, { kilogram: null, palet: null }), [`${bas}en az 1.800 / 1.500 kg`]);
  assert.deepEqual(uyarilar({ kilogram: null, palet: 5 }), [`${bas}5 / 4 palet`]);
  assert.deepEqual(uyarilar({ kilogram: 1800, palet: 5 }, { kilogram: 10, palet: null }), [`${bas}1.810 / 1.500 kg, en az 5 / 4 palet`]);
});

test('4935: bilinmeyen yük yerleştirmeyi engellemez; bilinen kısmı sığmayan iş o araca verilmez', () => {
  const p = coz([is('bos1', { kilogram: null, palet: null }), is('bos2', { kilogram: null, palet: null, birakisNoktasi: 'B' }), is('agir', { kilogram: 5000, palet: null, birakisNoktasi: 'C' })], [arac('K1', { kapasitePalet: 0 })]);
  assert.deepEqual(p.atanamayan, [{ is: 'agir', neden: 'Hiçbir aracın kapasitesi yetmiyor' }]);
  assert.deepEqual([rotasi(p, 'K1')!.bilinmeyenKilogram, rotasi(p, 'K1')!.bilinmeyenPalet], [2, 2]);
});

test('4935: durağın paleti dağıtımda bir kez sayılır; iki kalemlik durak 4 paletlik araca 3 paletle sığar', () => {
  const g = { palet: null, durakPaleti: { grup: 'g', toplam: 3, kalem: 2 } };
  const p = coz([is('t1', g), is('t2', g)], [arac('K1')]);
  assert.deepEqual(p.atanamayan, []);
  assert.deepEqual([rotasi(p, 'K1')!.enCokPalet, rotasi(p, 'K1')!.bilinmeyenPalet, rotasi(p, 'K1')!.seferler.length], [3, 0, 1]);
  // Dağıtım da toplamı görür: 3 paletlik ikinci durak aynı sefere konmaz.
  const iki = rotasi(coz([is('t1', g), is('t2', g), is('t3', { palet: 3, birakisNoktasi: 'B' })], [arac('K1')]), 'K1')!;
  assert.deepEqual([iki.enCokPalet, iki.seferler.length, iki.kurallaraUygun], [3, 2, true]);
});

test('4935: ağırlığı ve paleti bilinmeyen teslimatın da yükleme süresi vardır', () => {
  const sure = (g: Partial<CozucuIsi>) => {
    const r = rotasi(coz([is('t', g)], [arac('K1')]), 'K1')!, d = r.duraklar[0]!;
    // Sürüş, yükleme bitip araç çıkınca başlar; yol süresi saate bağlıdır.
    assert.ok(Math.abs(r.surusDakika - (d.varis - r.seferler[0]!.cikis) - (r.donus - d.ayrilis)) < 0.01, `sürüş ${r.surusDakika}`);
    return [r.yuklemeDakika, d.varis - r.seferler[0]!.baslangic];
  };
  assert.deepEqual(sure({ kilogram: null, palet: null }), sure({ kilogram: 100, palet: 1 }));
  assert.deepEqual(sure({ kilogram: null, palet: 0 }), sure({ kilogram: 100, palet: 1 }));
});
