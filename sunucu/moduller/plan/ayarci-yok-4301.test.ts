import assert from 'node:assert/strict';
import vm from 'node:vm';
import { describe, test } from 'node:test';
import { TESIS_SAAT_DILIMI } from '#paylasilan/zaman.ts';
import { degerlendirmeKodu } from './degerlendirme.ts';
import { cozumGirdisi } from './plan-girdisi.ts';

// 4301: tezgâhın açık saatlerinin hiçbirinde ayarcı yoksa ayarlı adım o tezgâha yerleşmez; neden 'ayarci'dır, motor takvim boyunca
// aramaz ve takvimi büyütmez. Deneme: yalnız gündüz açık tezgâh, gündüzcü operatör, akşamcı ayarcı. Veriler uydurmadır.
const V = '3', N = '4';
type Adim = Record<string, unknown>;
const adim = (setup: number, ek: Adim = {}): Adim => ({
  id: '50-o10', opNo: 10, seq: 10, opId: '13', name: 'Taslama', stationId: '10', machineId: null, kisiId: null, fasonId: null, terminGun: null,
  setup, proc: 60, chg: null, cycle: 60, dep: 'bagimli', depQty: 1, rejectPct: 0, split: 'tek', minLot: 0, resetup: false, alts: [], altTimes: {},
  digerAdaylar: [], ins: [], outs: [], ...ek,
});
// ayarciVardiyasi: ayarcının vardiyası; ikinciMerkez: aynı adımın alternatifi olarak gündüz+akşam açık ikinci istasyon.
interface Secenek { ikinciMerkez?: boolean; kapali?: string[]; makineVardiyasi?: string[]; ikinciMakine?: boolean; ikinciEmir?: boolean }
function kaynak(adimlar: Adim[], ayarciVardiyasi: string | null, sec: Secenek = {}) {
  const { ikinciMerkez = false, kapali = [], makineVardiyasi = [V], ikinciMakine = false, ikinciEmir = false } = sec;
  const hafta = (l: string[]) => Object.fromEntries([1, 2, 3, 4, 5].map((g) => [g, l]));
  return {
    calisma: {
      surum: 2, rrSavedAt: 5, dataVer: 1, down: [], ekMesai: [], locks: {}, gercek: {}, kapali, kisitSurum: 99, olaylar: [], plan: null,
      w: { famK: 0.3, mat: 'uyari', dondurma: 4 }, param: { tampon: false, tamponZ: 0, acilPay: 0 },
      D: { meta: { ad: 'Ornek', baslangic: '2026-10-19' }, vardiyalar: [{ id: V, bas: '08:00', bit: '16:00' }, { id: N, bas: '16:00', bit: '24:00' }],
        calismaGunleri: {}, tatiller: [], urunler: [], malzemeler: [], tezgahlar: [], personel: [], siparisler: [], ayarlar: {} },
    },
    kayit: { version: 7, savedAt: 9, items: [], opdefs: [], machines: [], routes: {}, orders: [] },
    kaynak: {
      durum: {
        items: [{ id: '50', code: 'MM-1', name: 'Ornek mil', type: 'mamul', unit: 'ad', stock: 0 }],
        opdefs: [{ id: '13', code: 'TAS', name: 'Taslama' }],
        routes: { 50: { base: null, steps: adimlar } },
        routeRevs: [{ id: '7', itemId: '50', no: 'A', status: 'yururlukte', surum: 1, note: '', created: 0, approvedAt: null, data: { base: null, steps: [] } }],
        wcs: [{ id: '1', code: 'GM', name: 'Gunduz merkezi', aktif: true }, ...(ikinciMerkez ? [{ id: '2', code: 'IM', name: 'Iki vardiya', aktif: true }] : [])],
        stations: [{ id: '10', code: 'TAS', name: 'Taslama', wcId: '1', eff: 100, opPer: 1, count: 1, aktif: true },
          ...(ikinciMerkez ? [{ id: '11', code: 'TOR', name: 'Torna', wcId: '2', eff: 100, opPer: 1, count: 1, aktif: true }] : [])],
        machines: [{ id: '100', code: 'T1', name: 'Taslama 1', stationId: '10', status: 'aktif', aktif: true },
          ...(ikinciMakine ? [{ id: '102', code: 'T2', name: 'Taslama 2', stationId: '10', status: 'aktif', aktif: true }] : []),
          ...(ikinciMerkez ? [{ id: '101', code: 'R1', name: 'Torna 1', stationId: '11', status: 'aktif', aktif: true }] : [])],
        cal: { shifts: [{ id: V, name: 'Gunduz', start: '08:00', end: '16:00', breaks: [] }, { id: N, name: 'Aksam', start: '16:00', end: '24:00', breaks: [] }], holidays: [] },
        people: [{ id: '7', name: 'Deneme operator', code: 'P7', wcId: '1', stationId: '10', skills: ['10', '11'], active: true },
          { id: '9', name: 'Deneme operator 2', code: 'P9', wcId: '2', stationId: '11', skills: ['10', '11'], active: true },
          { id: '8', name: 'Deneme ayarci', code: 'A8', wcId: '1', stationId: '10', skills: ['10', '11'], active: true }],
        emirler: { orders: [{ id: '1', no: 'E-1', itemId: '50', qty: 1, start: '2026-10-19', due: '2026-12-30', priority: 2, status: 'serbest' },
          ...(ikinciEmir ? [{ id: '2', no: 'E-2', itemId: '50', qty: 1, start: '2026-10-19', due: '2026-12-30', priority: 2, status: 'serbest' }] : [])], opStatus: {}, opProg: {} },
        calisanAdimlar: [],
      },
      ek: { takvim: { hafta: { 1: hafta(makineVardiyasi), ...(ikinciMerkez ? { 2: hafta([V, N]) } : {}) },
        kisiVardiyasi: { 7: V, 9: N, ...(ayarciVardiyasi === null ? {} : { 8: ayarciVardiyasi }) } },
        makineNotu: null, kisiGorevi: { 7: 'Operatör', 9: 'Operatör', 8: 'Ayarcı' } },
    },
  };
}
const ISTEK0 = { simdi: '2026-10-19T05:00:00.000Z', kuyruklar: [{ makineId: 100, anahtarlar: ['E-1|10'] }], sabitler: [], calisanlar: [] };

interface Sonuc {
  warn: string[]; h0: number; h1: number; dar: boolean; dizme: number; fail: string[]; ops: Record<string, { m: string; S: number; Su: number; C: number }>;
  neden: Record<string, { kod: string; m?: string; ad?: string | null }>; kayit: Record<string, { kod: string; tani?: Record<string, unknown> }>; metin: string;
}
// fai: ilk parça onayı hazırlığa çevrim ekler; rotada hazırlık 0 olsa da motor ayarcı arar (ölçünün rota hazırlığıyla yanıldığı yol).
// izinGun: ayarcı (8) başlangıçtan bu kadar gün izinli (motor devamsızlığı).
function coz(k: ReturnType<typeof kaynak>, fai = false, simdi = ISTEK0.simdi, izinGun = 0): Sonuc {
  const anahtarlar = k.kaynak.durum.emirler.orders.map((e) => `${e.no}|10`);
  const g = cozumGirdisi({ ...k, istek: { ...ISTEK0, simdi, kuyruklar: [{ makineId: 100, anahtarlar }] } } as never);
  assert.ok(g !== null);
  const b = vm.createContext({ GIRDI_SAAT_DILIMI: TESIS_SAAT_DILIMI }); b['self'] = b;
  vm.runInContext(degerlendirmeKodu(), b);
  b['durum'] = g.st; b['fai'] = fai;
  b['izin'] = Array.from({ length: izinGun }, (_, i) => ({ personel: '8', gun: new Date(Date.UTC(2026, 9, 19 + i)).toISOString().slice(0, 10) }));
  return JSON.parse(vm.runInContext(`(() => {
    const st = stHazirla({ ...durum, w: { ...W0, ...(durum.w || {}) } });
    if (fai) for (const u of st.D.urunler) for (const o of u.rota) o.fai = true;
    st.D.devamsizlik = [...(st.D.devamsizlik || []), ...izin];
    const h0 = HDAYS, cx = compile(st), p = schedule(st, 'dagit', null, { cx }), dar = takvimDarMi(p, cx);
    const asil = schedule; let dizme = 0; schedule = (...a) => { dizme++; return asil(...a); };
    try { takvimliCoz(st, 'dagit', null, {}); } finally { schedule = asil; }
    const n = Object.values(p.failNeden)[0];
    return JSON.stringify({ warn: evaluate(p, st).warn.map((x) => x.txt), h0, h1: HDAYS, dar, dizme, fail: p.fail, ops: p.ops, neden: p.failNeden, kayit: failNedenKaydi(p, st), metin: failNedenMetni(n) });
  })()`, b) as string) as Sonuc;
}

describe('Ayarcısız tezgâh nedeni (4301)', () => {
  test('AY-01: gündüz tezgâh, akşamcı ayarcı: neden ayarci, takvim büyümez, tek dizme; Kokpit kaydı ayarcı-yok tanısı taşır', () => {
    const r = coz(kaynak([adim(30)], N));
    assert.deepEqual(r.fail, ['1.10']);
    assert.deepEqual(r.neden['1.10'], { kod: 'ayarci', m: '100', ad: 'Taslama 1' });
    assert.equal(r.metin, 'bu istasyonun açık saatlerinde ayarcı yok');
    assert.equal(r.dar, false);
    assert.equal(r.h1, r.h0);
    assert.equal(r.dizme, 1);
    assert.equal(r.kayit['1.10']?.kod, 'ayarci');
    assert.deepEqual(r.kayit['1.10']?.tani, { alt: 'ayarci', m: '100', ad: 'Taslama 1', gerek: null, mevcut: 0, ufukGun: r.h0 });
  });
  test('AY-02: rotada hazırlık yok ama ilk parça onayı ayarcı istiyor: neden ayarci, takvim büyümez (önce 730 güne büyüyordu)', () => {
    const r = coz(kaynak([adim(0)], N), true);
    assert.equal(r.neden['1.10']?.kod, 'ayarci');
    assert.equal(r.dar, false);
    assert.equal(r.h1, r.h0);
    assert.equal(r.dizme, 1);
  });
  test('AY-03: ayarcı gündüzcü: adım yerleşir, neden yok', () => {
    const r = coz(kaynak([adim(30)], V));
    assert.deepEqual(r.fail, []);
    assert.equal(r.ops['1.10']?.m, '100');
  });
  test('AY-04 (1310 a): ayarsız adım ayarcısız tezgâhta yerleşir (yerleşim denetimi adımın ayarsızlığını okumuyordu)', () => {
    const r = coz(kaynak([adim(30, { ayarli: false })], N));
    assert.deepEqual(r.fail, []);
    assert.equal(r.ops['1.10']?.m, '100');
  });
  test('AY-05: alternatif tezgâhın açık saatinde ayarcı var: ayarci nedeni yazılmaz, adım oraya yerleşir', () => {
    const r = coz(kaynak([adim(30, { alts: ['11'], altTimes: { 11: { setup: 30, cycle: 60 } } })], N, { ikinciMerkez: true }));
    assert.deepEqual(r.fail, []);
    assert.equal(r.ops['1.10']?.m, '101');
  });
  test('AY-06: ayarcısız adımın ardılı öncül nedeniyle bekler; ardılın nedeni öncüldür, takvim büyümez', () => {
    const r = coz(kaynak([adim(30), adim(0, { id: '50-o20', opNo: 20, seq: 20, ayarli: false })], N));
    assert.deepEqual(r.neden['1.10'], { kod: 'ayarci', m: '100', ad: 'Taslama 1' });
    assert.equal(r.neden['1.20']?.kod, 'oncul');
    assert.equal(r.h1, r.h0);
  });
  test('AY-07: ayarcı var ama başka tezgâhın ayarında: ikinci iş bekler ve yerleşir, ayarci nedeni yazılmaz (bugünkü yol)', () => {
    const r = coz(kaynak([adim(30)], V, { ikinciMakine: true, ikinciEmir: true }));
    assert.deepEqual(r.fail, []);
    const [a, b] = [r.ops['1.10']!, r.ops['2.10']!].sort((x, y) => x.S - y.S);
    // Tek ayarcı iki hazırlığı aynı anda yapamaz: ikinci hazırlık birincinin bitişinden önce başlamaz.
    assert.ok(b!.S >= a!.Su - 1e-6, JSON.stringify([a, b]));
  });
  test('AY-08: ayarcı kısıtı kapalı: sanal ayarcıyla yerleşir, neden yok', () => {
    const r = coz(kaynak([adim(30)], N, { kapali: ['ayarci'] }));
    assert.deepEqual(r.fail, []);
  });
  test('AY-09: vardiyası olan ayarcı yok: sınır uygulanmaz (159 b), yerleşir ve motor uyarır', () => {
    const r = coz(kaynak([adim(30)], null));
    assert.deepEqual(r.fail, []);
    assert.ok(r.warn.some((t) => t.startsWith('Vardiyası olan ayarcı yok')), JSON.stringify(r.warn));
  });
  test('AY-10 (2513 a): ayarcı yalnız ayar dakikası kadar aranır: 15.30da başlayan 2 sa hazırlığın 30 dk ayarı gündüzcü ayarcıyla biter', () => {
    // Tezgâh gündüz+akşam açık, ayarcı gündüzcü; şimdi 15.30. Ayar 30 dk gündüz vardiyasında biter, hazırlığın kalanı akşam sürer.
    const r = coz(kaynak([adim(120, { ayarDk: 30 })], V, { makineVardiyasi: [V, N] }), false, '2026-10-19T12:30:00.000Z');
    assert.deepEqual(r.fail, []);
    assert.ok(Math.abs(r.ops['1.10']!.S - 15.5) < 1e-6, JSON.stringify(r.ops['1.10']));
  });
  test('AY-11 (Risk m1): ayarcı izinli ama vardiya tanımı tezgâhla örtüşüyor: ayarci nedeni yazılmaz; izin bitince yerleşir', () => {
    const r = coz(kaynak([adim(30)], V), false, ISTEK0.simdi, 14);
    assert.deepEqual(r.fail, []);
    assert.ok(r.ops['1.10']!.S >= 14 * 24, JSON.stringify(r.ops['1.10']));
  });
  test('AY-12 (Risk m1): ayarcı bütün takvimde izinli: neden ayarci değil, bugünkü yol (zaman)', () => {
    const r = coz(kaynak([adim(30)], V), false, ISTEK0.simdi, 800);
    assert.equal(r.neden['1.10']?.kod, 'zaman');
  });
});
