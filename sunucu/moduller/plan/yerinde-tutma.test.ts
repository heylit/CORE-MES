import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import vm from 'node:vm';
import { TESIS_SAAT_DILIMI } from '#paylasilan/zaman.ts';
import { degerlendirmeKodu } from './degerlendirme.ts';
import { motorYukle } from './plan-motoru.ts';

// Kayıtlı planı çözen "Uygula" ve planı baştan kuran hesap: yerinde tutulan işin yerinde kalabileceği hâller. Vardiya hafta içi 08:00-18:00,
// eksen pazartesi 00:00 (saat 32 = salı 08:00). Parça başına 1 saat, hazırlık yok. Veriler uydurmadır.
type Kayit = Record<string, unknown>;
interface Is { m: string; S: number; C: number }
interface Plan { ops: Record<string, Is>; fail: string[]; warn: { t: string; txt: string }[] }
// Adım: [kod, makine, öncülleri ('10' bitince, '10>' ilk parça gelince)].
type Adim = [string, string, string[]?];
interface Emir { id: string; adet: number; adimlar: Adim[]; oncelik?: number }
const GUN = ['pzt', 'sal', 'car', 'per', 'cum', 'cmt', 'paz'];
const SIMDI = (saat: number) => Date.UTC(2027, 0, 4) + (saat - 3) * 3_600_000;

function calisma(emirler: Emir[], ek: Kayit = {}, w: Kayit = {}): Kayit {
  const makineler = [...new Set(emirler.flatMap((e) => e.adimlar.map((a) => a[1])))];
  return {
    surum: 2, setId: 'tmi',
    D: {
      meta: { ad: 'Ornek', baslangic: '2027-01-04' }, vardiyalar: [{ id: 'V1', bas: '08:00', bit: '18:00', molalar: [] }], calismaGunleri: Object.fromEntries(GUN.map((g, i) => [g, i < 5 ? ['V1'] : []])), tatiller: [],
      tezgahlar: makineler.map((id) => ({ id, ad: id, grup: 'G1', verim: 1, ucret: 100, opOran: 0 })), personel: [{ id: 'P1', ad: 'P1', vardiya: 'V1', gruplar: ['G1'], ayar: true }], devamsizlik: [],
      urunler: emirler.map((e) => ({ id: `U${e.id}`, rota: e.adimlar.map(([k, m, on]) => ({ k, transfer: 1, tezgahlar: [{ id: m, ayar: 0, cevrim: 60 }], bag: (on ?? []).map((x) => (x.endsWith('>') ? [x.slice(0, -1), 'o'] : [x])) })) })),
      siparisler: emirler.map((e) => ({ id: e.id, urun: `U${e.id}`, adet: e.adet, termin: '2027-01-15 23:59', oncelik: e.oncelik ?? 2 })),
      malzemeler: [], satinalma: [], tedarikciler: [], fasoncular: [], aparatlar: [], ayarMatrisi: [], ikincilKaynaklar: [], musteriler: [], opAdet: {}, planDenge: 25,
      ayarlar: { tasimaSaat: 0, transferOran: 0.25, faiSaat: 0, programSaat: 0, ayarciUcret: null, mesaiUcret: null },
    },
    down: [], ekMesai: [], locks: {}, pref: {}, w: { dondurma: 0, famK: 0.3, mat: 'karma', sure: 1, rule: 'atcs', ...w }, param: { tampon: false, tamponZ: 1.28, acilPay: 0, bolmeKip: 'otomatik', bolmeMaks: 3 },
    kapali: [], kisitSurum: 2, bedel: null, olaylar: [], plan: null, dataVer: 1, senaryolar: [], canli: null, canliSurum: 0, tabanSurum: 0, iz: [], rrSavedAt: 0, karar1650: 1, ...ek,
  };
}
function hesapla(c: Kayit, saat: number, istek: Kayit): Plan {
  const b = vm.createContext({ GIRDI_SAAT_DILIMI: TESIS_SAAT_DILIMI }); b['self'] = b;
  const m = vm.runInContext(degerlendirmeKodu(), b) as { degerlendir: (...a: unknown[]) => { sonuc: { plan: Plan } } };
  return JSON.parse(JSON.stringify(m.degerlendir(structuredClone(c), null, null, '2027-01-04', SIMDI(saat), istek).sonuc.plan)) as Plan;
}
const kur = (c: Kayit, saat = 8) => hesapla(c, saat, { tur: 'plan-kur' });
const uygula = (c: Kayit, saat: number, ...isler: string[]) => hesapla(c, saat, { tur: 'plan-uygula', isler });
const yer = (p: Pick<Plan, 'ops'>, id: string): [number, number] => { const r = p.ops[id]; assert.ok(r, `${id} planda`); return [Math.round(r.S * 60) / 60, Math.round(r.C * 60) / 60]; };
const yerler = (p: Pick<Plan, 'ops'>, ...l: string[]) => l.map((id) => yer(p, id));
// İşin sahadaki kaydı: S'de başladı, kalan saat, o ana kadar n parça.
const suruyor = (m: string, S: number, kalan: number, sayim: number, n: number, A: number, planC: number) => ({ m, S, kalan, sayim, n, A, sunucu: 1, planC });

describe('Uygula: akışlı ardıl, uzayan öncülünden önce bitmez (5187)', () => {
  const BASKA: Emir = { id: 'S2', adet: 2, adimlar: [['10', 'M9']] };
  // Önce plan kurulur, sonra S1'in ilk adımı uzar (4 saat yerine 8 saat: 16:00'da bitecek) ve yalnız S2 için "Uygula" denir.
  const durum = (adimlar: Adim[], ek: (p: Plan) => Kayit = () => ({})) => {
    const c = calisma([{ id: 'S1', adet: 4, adimlar }, BASKA]), p = kur(c);
    return { ilk: p, c: { ...c, plan: p, dataVer: 2, gercek: { 'S1.10': suruyor('M1', 8, 7, 9, 1, 4, 12) }, ...ek(p) } };
  };
  test('ardıl öncülünün son parçasından sonra biter; "hepsi" ve "Planı kur" ile aynı saatlerdedir', () => {
    const { ilk, c } = durum([['10', 'M1'], ['20', 'M2', ['10>']]]);
    assert.deepEqual(yerler(ilk, 'S1.10', 'S1.20'), [[8, 12], [9, 13]]);
    const p = uygula(c, 8.75, 'S2');
    assert.deepEqual(yerler(p, 'S1.10', 'S1.20'), [[8, 16], [13, 17]]);
    assert.deepEqual(yerler(p, 'S1.10', 'S1.20', 'S2.10'), yerler(uygula(c, 8.75, '*'), 'S1.10', 'S1.20', 'S2.10'));
    assert.deepEqual(yerler(p, 'S1.10', 'S1.20'), yerler(kur(c, 8.75), 'S1.10', 'S1.20'));
  });
  test('üç akışlı adım: gecikme zincir boyunca geçer', () => {
    const { ilk, c } = durum([['10', 'M1'], ['20', 'M2', ['10>']], ['30', 'M3', ['20>']]]);
    assert.deepEqual(yerler(ilk, 'S1.20', 'S1.30'), [[9, 13], [10, 14]]);
    assert.deepEqual(yerler(uygula(c, 8.75, 'S2'), 'S1.10', 'S1.20', 'S1.30'), [[8, 16], [13, 17], [14, 18]]);
  });
  test('birleştirmede iki öncülden yalnız biri uzarsa ardıl ona göre kayar, öteki öncül yerinde kalır', () => {
    const { ilk, c } = durum([['10', 'M1'], ['15', 'M4'], ['20', 'M2', ['10>', '15>']]]);
    const p = uygula(c, 8.75, 'S2');
    assert.deepEqual(yer(p, 'S1.15'), yer(ilk, 'S1.15'));
    assert.deepEqual(yer(p, 'S1.20'), [13, 17]);
  });
  test('aynı makinede ardılın arkasındaki iş üst üste kalmaz', () => {
    const c0 = calisma([{ id: 'S1', adet: 4, adimlar: [['10', 'M1'], ['20', 'M2', ['10>']]], oncelik: 1 }, { id: 'S3', adet: 2, adimlar: [['10', 'M2']], oncelik: 3 }, BASKA]), ilk = kur(c0);
    const p = uygula({ ...c0, plan: ilk, dataVer: 2, gercek: { 'S1.10': suruyor('M1', 8, 7, 9, 1, 4, 12) } }, 8.75, 'S2');
    const [a, b] = yerler(p, 'S1.20', 'S3.10') as [[number, number], [number, number]];
    assert.ok(a[1] >= 17 && (a[1] <= b[0] || b[1] <= a[0]), JSON.stringify([a, b]));
  });
  test('öncülü uzamamış ardıl yerinde kalır', () => {
    const { ilk, c } = durum([['10', 'M1'], ['20', 'M2', ['10>']]], () => ({ gercek: { 'S1.10': suruyor('M1', 8, 3, 9, 1, 4, 12) } }));
    assert.deepEqual(yerler(uygula(c, 8.75, 'S2'), 'S1.20'), yerler(ilk, 'S1.20'));
  });
  test('elle kilitli ve sahada başlamış ardıl yerinden oynamaz', () => {
    const adimlar: Adim[] = [['10', 'M1'], ['20', 'M2', ['10>']]];
    const kilitli = durum(adimlar, () => ({ locks: { 'S1.20': { m: 'M2', S: 9 } } }));
    assert.deepEqual(yer(uygula(kilitli.c, 8.75, 'S2'), 'S1.20')[0], 9);
    const basladi = durum(adimlar, () => ({ gercek: { 'S1.10': suruyor('M1', 8, 7, 9, 1, 4, 12), 'S1.20': suruyor('M2', 9, 4, 9.25, 0, 4, 13) } }));
    assert.deepEqual(yer(uygula(basladi.c, 9.25, 'S2'), 'S1.20')[0], 9);
  });
});

describe('dondurulmuş bölge: süren iş gecikince donuk işler sırayla itilir (5189)', () => {
  // S1 pazartesi 08:00'de başladı; 2 saatlik iş 4 saat sürüyor (12:00'de bitecek). Arkasında S2 (10:00-12:00) ve S3 (12:00-14:00) donuktur.
  const tekAdim = (id: string, adet: number, m = 'M1', oncelik = 2): Emir => ({ id, adet, adimlar: [['10', m]], oncelik });
  const UC = [tekAdim('S1', 2, 'M1', 1), tekAdim('S2', 2), tekAdim('S3', 2, 'M1', 3)];
  const GEC = { 'S1.10': suruyor('M1', 8, 3, 9, 0, 2, 10) };
  const durum = (emirler: Emir[], bolge: number, ek: Kayit = {}) => {
    const c = calisma(emirler, {}, { dondurma: bolge }), ilk = kur(c);
    return { ilk, c: { ...c, plan: ilk, dataVer: 2, gercek: GEC, ...ek } as Kayit };
  };
  const yollar = (c: Kayit, saat = 9): [string, Plan][] => [['Planı kur', kur(c, saat)], ['Uygula S1', uygula(c, saat, 'S1')], ['Uygula hepsi', uygula(c, saat, '*')]];
  for (const bolge of [8, 3]) {
    test(`bölge ${String(bolge)} saat: süren işin arkasına sırayla geçerler, bölgeden taşsalar da`, () => {
      const { ilk, c } = durum(UC, bolge);
      assert.deepEqual(yerler(ilk, 'S1.10', 'S2.10', 'S3.10'), [[8, 10], [10, 12], [12, 14]]);
      for (const [ad, p] of yollar(c)) {
        assert.deepEqual(yerler(p, 'S1.10', 'S2.10', 'S3.10'), [[8, 12], [12, 14], [14, 16]], ad);
        assert.deepEqual(p.warn.filter((w) => w.txt.includes('üst üste')), [], ad);
      }
    });
  }
  test('itilen işin öteki makinedeki ardılı da öncülünün arkasına gider', () => {
    const { ilk, c } = durum([UC[0]!, { id: 'S2', adet: 2, adimlar: [['10', 'M1'], ['20', 'M2', ['10']]] }], 8);
    assert.deepEqual(yer(ilk, 'S2.20'), [12, 14]);
    for (const [ad, p] of yollar(c)) assert.deepEqual(yerler(p, 'S2.10', 'S2.20'), [[12, 14], [14, 16]], ad);
  });
  test('uzayan süren işin donuk akışlı ardılı öncülünden önce bitmez', () => {
    const c0 = calisma([{ id: 'S1', adet: 4, adimlar: [['10', 'M1'], ['20', 'M2', ['10>']]] }], {}, { dondurma: 8 }), ilk = kur(c0);
    assert.deepEqual(yer(ilk, 'S1.20'), [9, 13]);
    for (const [ad, p] of yollar({ ...c0, plan: ilk, dataVer: 2, gercek: { 'S1.10': suruyor('M1', 8, 7, 9, 1, 4, 12) } })) assert.deepEqual(yerler(p, 'S1.10', 'S1.20'), [[8, 16], [13, 17]], ad);
  });
  test('makinesi bir daha açılmayan donuk iş başka makineye geçer, donuk ardılı da serbest kalır ve arkasından gelir', () => {
    const m = motorYukle(), c = calisma([UC[0]!, { id: 'S2', adet: 2, adimlar: [['10', 'M1'], ['20', 'M2', ['10']]] }, tekAdim('S3', 1, 'M5')]);
    (c['D'] as { urunler: { rota: { tezgahlar: unknown[] }[] }[] }).urunler[1]!.rota[0]!.tezgahlar.push({ id: 'M5', ayar: 0, cevrim: 150 });
    const coz = (now: number, taban: Parameters<typeof m.schedule>[2], ek: Kayit) => m.schedule(m.stHazirla({
      D: structuredClone(c['D']), now, down: [], ekMesai: [], eksik: [], locks: {}, pref: {}, boost: {}, gercek: {}, sapma: {}, saGecik: {}, ogren: {}, w: { ...m.W0, tampon: false, mat: 'sert', dondurma: 8 }, ...ek,
    }), 'dagit', taban);
    const ilk = coz(8, null, {});
    assert.deepEqual(yerler(ilk, 'S1.10', 'S2.10', 'S2.20'), [[8, 10], [10, 12], [12, 14]]);
    const p = coz(9, ilk, { gercek: GEC, down: [{ id: 'd1', m: 'M1', from: 12, to: 1e6, neden: 'ariza' }] });
    assert.equal(p.ops['S2.10']!.m, 'M5');
    assert.deepEqual([yer(p, 'S2.10'), yer(p, 'S2.20')], [[10, 15], [15, 17]]);
  });
  test('elle kilitli iş oynamaz; itilen iş araya sığmıyorsa onun arkasına geçer', () => {
    const { c } = durum(UC, 8, { locks: { 'S3.10': { m: 'M1', S: 13 } } });
    for (const [ad, p] of yollar(c)) assert.deepEqual(yerler(p, 'S2.10', 'S3.10'), [[15, 17], [13, 15]], ad);
  });
  test('itilen iş duruşun üstüne binmez, vardiya sonunda ertesi güne sürer', () => {
    const { c } = durum(UC, 8, { down: [{ id: 'd1', m: 'M1', from: 12, to: 15, neden: 'ariza' }] });
    for (const [ad, p] of yollar(c)) assert.deepEqual(yerler(p, 'S2.10', 'S3.10'), [[15, 17], [17, 33]], ad);
  });
  test('süren iş erken biterse donuk işler öne çekilmez; bölge 0 iken motor öne çeker', () => {
    const erken = { gercek: { 'S1.10': suruyor('M1', 8, 0.25, 9, 1, 2, 10) } };
    const { c } = durum(UC, 8, erken);
    for (const [ad, p] of yollar(c)) assert.deepEqual(yerler(p, 'S2.10', 'S3.10'), [[10, 12], [12, 14]], ad);
    assert.deepEqual(yer(kur(durum(UC, 0, erken).c, 9), 'S2.10'), [9.25, 11.25]);
  });
  test('çakışmayan makinedeki donuk iş yerinden oynamaz', () => {
    const { ilk, c } = durum([...UC, tekAdim('S4', 3, 'M2', 1), tekAdim('S5', 3, 'M2', 3)], 8, { gercek: { ...GEC, 'S4.10': suruyor('M2', 8, 2, 9, 1, 3, 11) } });
    for (const [ad, p] of yollar(c)) assert.deepEqual(yer(p, 'S5.10'), yer(ilk, 'S5.10'), ad);
  });
});
