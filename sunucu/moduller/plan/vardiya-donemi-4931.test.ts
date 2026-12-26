import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import vm from 'node:vm';
import { DONEMLI_ILK_VARDIYA, DONEMLI_PENCERELER, DONEMLI_VARDIYA_SAATI, DONEMLI_VERI } from '#paylasilan/test-fiksturleri/vardiya-donemi.ts';
import { donemSecici, gununDuzeni, kisiVardiyasi, tezgahDuzeni } from '#paylasilan/vardiya-donemi.ts';
import { O_GUN_VARDIYA_YOK, ekMesaiEkle } from './atolye-komutlari-kurallar.ts';
import { degerlendirmeKodu } from './degerlendirme.ts';
import { isiksizTezgahlar, kapaliSaatte } from './kurallar.ts';
import { adayNedeni } from './plan-cozucusu.ts';
import { planGirdisi } from './plan-girdisi.ts';
import { motorKodu, motorYukle, type MotorDurumu, type MotorPlani } from './plan-motoru.ts';
import { ekMesaiUygula, operatorSorunu } from './taslak-kurallar.ts';
import { denemeKodu } from './teklif-denemesi.ts';

// 4931 D2b: vardiya düzeni ileri bir günden başlayarak değişir; plan motoru her günü kendi döneminin düzeniyle hesaplar. Veriler uydurmadır.
// Plan 2026-10-21 çarşamba başlar, değişim günü 2026-10-26 pazartesidir, 29 Ekim tatildir.
const BASLANGIC = '2026-10-21';
type Duzen = { vardiyalar: { id: string; start: string; end: string; breaks: { start: string; end: string }[] }[]; hafta: Record<string, Record<number, string[]>>; kisiVardiyasi: Record<string, string> };
export type Donem = Duzen & { ilkGun: string };
const G = '1', A = '2', N = '3';
const haftaIci = (l: string[]) => Object.fromEntries([1, 2, 3, 4, 5].map((g) => [g, l]));
const BUGUN: Duzen = {
  vardiyalar: [
    { id: G, start: '08:00', end: '17:00', breaks: [{ start: '12:00', end: '13:00' }] },
    { id: A, start: '17:00', end: '22:00', breaks: [] },
    { id: N, start: '22:00', end: '06:00', breaks: [{ start: '02:00', end: '02:30' }] },
  ],
  hafta: { 5: { ...haftaIci([G, N]), 0: [N] }, 6: haftaIci([G, A]) },
  kisiVardiyasi: { 7: G, 8: G, 9: N, 5: A },
};
const adim = (id: string, op: number, istasyon: string, setup: number, cycle: number, ek: object = {}) => ({
  id, opNo: op, seq: op, opId: '13', name: 'Is', stationId: istasyon, machineId: null, kisiId: null, fasonId: null, terminGun: null, setup, proc: cycle, chg: null, cycle,
  dep: 'bagimli', depQty: 1, rejectPct: 0, split: 'tek', minLot: 0, resetup: false, alts: [], altTimes: {}, digerAdaylar: [], ins: [], outs: [], ...ek,
});
const kisi = (id: string, skills: string[], machines: string[] = []) => ({ id, name: `Ornek ${id}`, code: `K${id}`, wcId: '', stationId: '', active: true, skills, machines, maxMachines: null });
function kaynak(duzen: Duzen, ek: object = {}, ekKisiler: ReturnType<typeof kisi>[] = []) {
  const emir = (id: string, item: string, qty: number, due: string) => ({ id, no: `E-${id}`, itemId: item, qty, start: BASLANGIC, due, priority: 2, status: 'serbest' });
  const urun = (id: string) => ({ id, code: `MM-${id}`, name: `Urun ${id}`, type: 'mamul', unit: 'ad', stock: 0 });
  return {
    durum: {
      items: [urun('50'), urun('51'), urun('52')], opdefs: [{ id: '13', code: 'IS', name: 'Is' }],
      routes: {
        50: { base: null, steps: [adim('50a', 10, '10', 60, 90, { split: 'bol' }), adim('50b', 20, '11', 45, 30), adim('50c', 30, '20', 0, 20)] },
        51: { base: null, steps: [adim('51a', 10, '11', 120, 45), adim('51b', 20, '10', 30, 40)] },
        52: { base: null, steps: [adim('52a', 10, '20', 15, 60)] },
      },
      routeRevs: ['50', '51', '52'].map((x) => ({ id: `7${x}`, itemId: x, no: 'A', status: 'yururlukte', surum: 1, note: '', created: 0, approvedAt: null, data: { base: null, steps: [] } })),
      wcs: [{ id: '5', code: 'MK', name: 'Makine', aktif: true }, { id: '6', code: 'EL', name: 'El isi', aktif: true }],
      stations: [
        { id: '10', code: 'TOR', name: 'Torna', wcId: '5', eff: 90, opPer: 0.5, count: 2, aktif: true }, { id: '11', code: 'FRZ', name: 'Freze', wcId: '5', eff: 100, opPer: 1, count: 1, aktif: true },
        { id: '20', code: 'MON', name: 'Montaj', wcId: '6', eff: 100, opPer: 1, count: 1, aktif: true },
      ],
      machines: [['100', '10'], ['101', '10'], ['110', '11']].map(([id, s]) => ({ id, code: `T${id!}`, name: `Tezgah ${id!}`, stationId: s, status: 'aktif', aktif: true })),
      cal: { shifts: duzen.vardiyalar.map((v) => ({ ...v, name: `V${v.id}` })), holidays: ['2026-10-29'] },
      people: [kisi('7', ['10', '11'], ['100', '110']), kisi('8', ['10', '11'], ['101', '110']), kisi('9', ['10', '11'], ['100', '101', '110']), kisi('5', ['20']), ...ekKisiler],
      emirler: { orders: [emir('1', '50', 40, '2026-10-30'), emir('2', '51', 25, '2026-10-28'), emir('3', '52', 18, '2026-10-27'), emir('4', '50', 12, '2026-11-06')], opStatus: {}, opProg: {} },
      calisanAdimlar: [],
      maliyet: { istasyon: { 10: { birimMaliyet: '900', paraBirimi: 'TRY' }, 11: { birimMaliyet: '1200', paraBirimi: 'TRY' }, 20: { birimMaliyet: '400', paraBirimi: 'TRY' } }, kisi: {}, malzeme: {} },
    },
    ek: {
      takvim: { hafta: duzen.hafta, kisiVardiyasi: duzen.kisiVardiyasi, ...ek }, makineNotu: null, kisiGorevi: { 8: 'Ayarcı', 9: 'Ayarcı' }, insanliIstasyonlar: ['20'],
      kapasite: { baslangic: BASLANGIC, isMerkezleri: [], istasyonlar: [], kisiler: [{ id: '7', izinli: ['2026-10-23'], fazlaMesai: [], paylar: [] }] },
    },
  };
}
const calisma = (ek: object = {}) => ({
  surum: 2, rrSavedAt: 9, dataVer: 1, kisitSurum: 99, locks: {}, gercek: {}, kapali: [], olaylar: [], plan: null, simdi: 7,
  down: [{ m: '110', from: 58, to: 61, neden: 'bakim' }], ekMesai: [{ m: '101', gun: 3, vardiya: G, personel: '8' }, { m: '110', gun: 3, vardiya: G }],
  w: { famK: 0.3, mat: 'uyari', dondurma: 0 }, param: { tampon: false, tamponZ: 0, acilPay: 0, bolmeKip: 'otomatik', bolmeMin: 5, bolmeMaks: 2 },
  D: {
    meta: { ad: 'Ornek', baslangic: BASLANGIC }, vardiyalar: [], calismaGunleri: {}, tatiller: [], urunler: [], malzemeler: [], personel: [], siparisler: [],
    tezgahlar: [{ id: '100', ad: 'T', grup: '10', ucret: 900, ucretIst: 900, verim: 0.9, verimIst: 0.9, isiksiz: true }, { id: '101', ad: 'T', grup: '10', verim: 0.9, verimIst: 0.9, vardiyalar: [G, N] }],
    ayarlar: { mesaiUcret: 300 },
  },
  ...ek,
});
const KAYIT = { version: 7, savedAt: 9, items: [], opdefs: [], machines: [], routes: {}, orders: [] };
const girdi = (duzen: Duzen, takvimEk: object = {}, calismaEk: object = {}, bugun = BASLANGIC, ekKisiler: ReturnType<typeof kisi>[] = []) => {
  const r = planGirdisi({ calisma: calisma(calismaEk), kayit: KAYIT, kaynak: kaynak(duzen, takvimEk, ekKisiler) as never, bugun });
  assert.ok(r);
  return r;
};
interface Derleme { M: Record<string, { sw: [number, number][]; rw: [number, number][]; sblok: [number, number][] }>; gen: [number, number][]; capTot: Float32Array; capAyar: Float32Array; capG: Record<string, Float32Array> }
const y2 = (x: number) => Math.round(x * 100) / 100;
// Kapasite dizisinin günlük toplamı (adam saat; dilim çeyrek saat).
const gunluk = (a: Float32Array, gun: number) => Array.from({ length: gun }, (_, d) => y2(a.slice(d * 96, d * 96 + 96).reduce((t, x) => t + x, 0) / 4));
function motorOzeti(r: { st: MotorDurumu }) {
  const m = motorYukle();
  const st = m.stHazirla({ ...r.st, w: { ...m.W0, ...(r.st['w'] as object) } });
  const cx = m.compile(st) as Derleme;
  const plan: MotorPlani = m.schedule(st, 'yeni', null);
  const e = m.evaluate(plan, st, null) as { warn: { txt: string }[]; mesaiH: number; Z: number };
  return JSON.parse(JSON.stringify({
    isler: Object.fromEntries(Object.entries(plan.ops).map(([k, o]) => [k, [o.m, y2(o.S), y2(o.C)].join(' ')])),
    acik: Object.fromEntries(Object.entries(cx.M).map(([k, x]) => [k, [x.sw, x.rw, x.sblok].map((l) => l.slice(0, 12).map((w) => w.map(y2).join('-')).join(' '))])),
    kisi: { toplam: gunluk(cx.capTot, 12).join(' '), ayar: gunluk(cx.capAyar, 12).join(' '), ...Object.fromEntries(Object.entries(cx.capG).map(([g, a]) => [g, gunluk(a, 12).join(' ')])) },
    uyari: e.warn.map((x) => x.txt), mesaiH: e.mesaiH, Z: y2(e.Z),
  })) as { isler: Record<string, string>; acik: Record<string, string[]>; kisi: Record<string, string>; uyari: string[]; mesaiH: number; Z: number };
}

// K-1: bekleyen değişiklik yokken beklenen değer, dönemleri bilmeyen motorun (64e848f1c) aynı girdiye verdiği çıktıdır; yeni koddan üretilmez.
const ESKI_CIKTI = {
  isler: {
    '1.10': '100 8 42.33',
    '1.10~2': '101 9 61.33',
    '2.10': '110 61.25 119.5',
    '4.10': '100 119.25 140.25',
    '2.20': '101 120.25 148.27',
    '1.20': '110 147.75 179',
    '1.30': 'kisi-5 185 308.33',
    '4.20': '110 179 191.75',
    '4.30': 'kisi-5 308.5 331.5',
  },
  acik: {
    '100': ['0-2 2.5-6 8-12 13-17 22-26 26.5-30 32-36 37-41 46-50 50.5-54 56-60 61-65', '0-74 74.5-78 96-194 194.5-198 216-242 242.5-246 264-410 410.5-414 432-578 578.5-582 600-746 746.5-750', '0-6 8-17 22-30 32-41 46-54 56-65 70-78 118-126 128-137 142-150 152-161 166-174'],
    '101': ['0-2 2.5-6 8-12 13-17 22-26 26.5-30 32-36 37-41 46-50 50.5-54 56-60 61-65', '0-2 2.5-6 8-12 13-17 22-26 26.5-30 32-36 37-41 46-50 50.5-54 56-60 61-65', '0-6 8-17 22-30 32-41 46-54 56-65 70-78 80-89 118-126 128-137 142-150 152-161'],
    '110': ['0-2 2.5-6 8-12 13-17 22-26 26.5-30 32-36 37-41 46-50 50.5-54 56-58 61-65', '0-2 2.5-6 8-12 13-17 22-26 26.5-30 32-36 37-41 46-50 50.5-54 56-58 61-65', '0-6 8-17 22-30 32-41 46-54 56-58 61-65 70-78 80-89 118-126 128-137 142-150'],
    'kisi-5': ['17-22 41-46 65-70 137-142 161-166 185-190 233-238 305-310 329-334 353-358 377-382 401-406', '17-22 41-46 65-70 137-142 161-166 185-190 233-238 305-310 329-334 353-358 377-382 401-406', '17-22 41-46 65-70 137-142 161-166 185-190 233-238 305-310 329-334 353-358 377-382 401-406'],
  },
  kisi: {
    '10': '26 26 17 15 2 26 26 26 6 20 6 2',
    '11': '26 26 17 15 2 26 26 26 6 20 6 2',
    '20': '5 5 5 0 0 5 5 5 0 5 0 0',
    toplam: '31 31 22 24 2 31 31 31 6 25 6 2',
    ayar: '17 17 17 24 2 17 17 17 6 11 6 2',
  },
  uyari: ['3.10 planlanamadı: bu istasyonun açık saatlerinde ayarcı yok'],
  mesaiH: 16,
  Z: -273.4,
};

// Değişim gününden başlayan düzen: gece 23:00-07:00 (mola 03:00-04:00), sabah 05:00-13:00 açılır, akşam kapanır; kişi 7 geceye geçer, 9 sabaha.
const YENI: Donem = {
  ilkGun: '2026-10-26',
  vardiyalar: [
    { id: '4', start: '05:00', end: '13:00', breaks: [] }, { id: G, start: '08:00', end: '17:00', breaks: [{ start: '12:00', end: '13:00' }] },
    { id: N, start: '23:00', end: '07:00', breaks: [{ start: '03:00', end: '04:00' }] },
  ],
  hafta: { 5: haftaIci([G, N]), 6: haftaIci(['4']) }, kisiVardiyasi: { 7: N, 8: G, 9: '4', 6: '4' },
};
type D = { vardiyalar: unknown[]; donemler?: { ilkGun: string; tezgahlar: Record<string, { hafta?: unknown; vardiyalar?: string[] }>; personel: Record<string, string> }[]; dunkuDuzen?: { ilkGun: string }; tezgahlar: Record<string, unknown>[] };
const veri = (r: { S: Record<string, unknown> }) => r.S['D'] as D;
const derle = (st: MotorDurumu): Derleme => { const m = motorYukle(); return m.compile(m.stHazirla({ ...st, w: { ...m.W0, ...(st['w'] as object) } })) as Derleme; };
// Pencereler plan ekseninde saattir; gun(d, s): d. günün s saati (0. gün çarşamba, 5. gün değişim günü pazartesi).
const gun = (d: number, s = 0) => d * 24 + s;
const kes = (l: [number, number][], bas: number, bit: number) => l.filter(([a, b]) => b > bas && a < bit).map(([a, b]) => `${String(y2(Math.max(a, bas)))}-${String(y2(Math.min(b, bit)))}`).join(' ');
const beklenen = (...l: [number, number, number, number][]) => l.map(([d1, s1, d2, s2]) => `${String(gun(d1, s1))}-${String(gun(d2, s2))}`).join(' ');
const saatte = (a: Float32Array, t: number) => a[Math.floor(t * 4)];

const v = (id: string, start: string, end: string, ...m: [string, string][]) => ({ id, start, end, breaks: m.map(([a, z]) => ({ start: a, end: z })) });

describe('4931 D2b: ileri tarihli vardiya düzeni plan motorunda', () => {
  test('K-1, K-25: bekleyen değişiklik yokken çıktı eskisiyle birebir aynıdır, girdide dönem alanı yoktur', () => {
    const r = girdi(BUGUN);
    assert.ok(!('donemler' in veri(r)) && !('dunkuDuzen' in veri(r)));
    assert.deepEqual(motorOzeti(r), ESKI_CIKTI);
    // Yazıldı, plan kuruldu, iptal edildi: kayıttaki dönem düşer.
    const yazili = girdi(BUGUN, { donemler: [YENI] });
    assert.equal(veri(yazili).donemler?.length, 1);
    const iptal = planGirdisi({ calisma: yazili.S, kayit: KAYIT, kaynak: kaynak(BUGUN, { donemler: [], dunkuDuzen: null }) as never, bugun: BASLANGIC });
    assert.ok(iptal);
    assert.ok(!('donemler' in veri(iptal)) && !('dunkuDuzen' in veri(iptal)));
    assert.deepEqual(motorOzeti(iptal), ESKI_CIKTI);
  });

  test('K-2, K-3: değişim gününden önce eski, o günden başlayarak yeni saatler; gece başladığı günün düzenindedir', () => {
    const eski = derle(girdi(BUGUN).st), cx = derle(girdi(BUGUN, { donemler: [YENI] }).st);
    for (const m of ['100', '101', '110', 'kisi-5']) for (const a of ['sw', 'rw', 'sblok'] as const) assert.deepEqual(kes(cx.M[m]![a], 0, gun(4, 22)), kes(eski.M[m]![a], 0, gun(4, 22)), `${m} ${a}`);
    // 101'in listesi elle daraltılmıştır (gündüz, gece): dönemde açılan sabah ona yazılmaz. Atölyeyi izleyen 110 da merkezinin haftasındadır.
    for (const m of ['101', '110']) assert.deepEqual(kes(cx.M[m]!.sw, gun(4), gun(6, 12)),
      beklenen([4, 22, 5, 2], [5, 2.5, 5, 6], [5, 8, 5, 12], [5, 13, 5, 17], [5, 23, 6, 3], [6, 4, 6, 7], [6, 8, 6, 12]), m);
    // Tatil (8. gün) yeni düzende de kapalıdır; önceki günün gecesi yeni saatle tatile taşar.
    assert.deepEqual(kes(cx.M['101']!.sw, gun(8), gun(9, 9)), beklenen([8, 0, 8, 3], [8, 4, 8, 7], [9, 8, 9, 9]));
  });

  test('K-10: kişinin vardiyası dönemle değişir; bugün vardiyasız kişinin el tezgâhı o güne dek kapalıdır, vardiyası kalkanınki o gün kapanır', () => {
    const r = girdi(BUGUN, { donemler: [YENI] }, {}, BASLANGIC, [kisi('6', ['20'])]);
    const cx = derle(r.st);
    assert.equal(kes(cx.M['kisi-5']!.sw, gun(2), gun(20)), beklenen([2, 17, 2, 22]), 'akşamcı 5 dönemde vardiyasız');
    assert.equal(kes(cx.M['kisi-6']!.sw, 0, gun(7)), beklenen([5, 5, 5, 13], [6, 5, 6, 13]), 'bugün vardiyasız 6 dönemde sabahçı');
    // 7 (günlük) dönemde geceye geçer, 9 (gece) sabaha, 8 gündüzde kalır. Torna ve freze üçünün de yetkinliğidir.
    const say = (d: number, sa: number) => saatte(cx.capG['10']!, gun(d, sa));
    assert.deepEqual([say(5, 4), say(5, 5.5), say(5, 6.5), say(5, 9), say(5, 15), say(5, 23.5), say(6, 6.5)], [1, 1, 1, 2, 1, 1, 2],
      'pazartesi 05:30: 9 hem eski gecesinde hem yeni sabahında, bir kez sayılır; salı 06:30: 7 gecede, 9 sabahta');
    // 8 ve 9 ayarcıdır.
    assert.deepEqual([saatte(cx.capAyar, gun(5, 5.5)), saatte(cx.capAyar, gun(5, 23.5))], [1, 0]);
  });

  test('K-7, K-8: ilk günü gelince ve ertesi gün plan eskimez; başlangıç değişim gününü geçince de; işlenemeyen kayıtta eskir', () => {
    const DUN = { ...BUGUN, ilkGun: '2026-10-25' }, { ilkGun: _ilk, ...yeniDuzen } = YENI;
    const kisiler = [kisi('6', ['20'])];
    const oku = (c: Record<string, unknown>, bugun: string, duzen: Duzen, takvimEk: object) => {
      const y = planGirdisi({ calisma: c, kayit: KAYIT, kaynak: kaynak(duzen, takvimEk, kisiler) as never, bugun });
      assert.ok(y);
      return y;
    };
    const ilk = girdi(BUGUN, { donemler: [YENI] }, {}, BASLANGIC, kisiler);
    const surum = ilk.S['dataVer'];
    assert.equal(oku(ilk.S, '2026-10-25', BUGUN, { donemler: [YENI] }).S['dataVer'], surum, 'aynı kayıt yeniden okunur');
    const geldi = oku(ilk.S, '2026-10-26', yeniDuzen, { donemler: [], dunkuDuzen: DUN });
    assert.equal(geldi.S['dataVer'], surum, 'değişim günü');
    assert.equal(veri(geldi).dunkuDuzen?.ilkGun, '2026-10-25');
    assert.equal(kes(derle(geldi.st).M['101']!.sw, gun(4, 22), gun(6, 12)), kes(derle(ilk.st).M['101']!.sw, gun(4, 22), gun(6, 12)), 'dünün gecesi eski saatle');
    const ertesi = oku(geldi.S, '2026-10-27', yeniDuzen, {});
    assert.equal(ertesi.S['dataVer'], surum, 'ertesi gün');
    assert.ok(!('dunkuDuzen' in veri(ertesi)) && !('donemler' in veri(ertesi)));
    assert.equal(oku(ilk.S, '2026-10-30', yeniDuzen, {}).S['dataVer'], surum, 'birkaç gün açılmamış çalışma');
    const islenemedi = oku(ilk.S, '2026-10-26', BUGUN, {});
    assert.notEqual(islenemedi.S['dataVer'], surum, 'kayıt uygulanmadı: plan yeni düzene göre kuruluydu');
    assert.equal(kes(derle(islenemedi.st).M['101']!.sw, gun(5, 20), gun(6, 7)), beklenen([5, 22, 6, 2], [6, 2.5, 6, 6]));
  });

  test('K-13, K-28: yazma, ikinci dönem ve iptal planı bir kez eskitir; aynı kayıt yeniden okununca eskimez', () => {
    const IKINCI: Donem = { ...BUGUN, ilkGun: '2026-11-02' };
    const oku = (c: Record<string, unknown>, donemler: Donem[]) => { const y = planGirdisi({ calisma: c, kayit: KAYIT, kaynak: kaynak(BUGUN, { donemler }) as never, bugun: BASLANGIC }); assert.ok(y); return y; };
    const n = (y: { S: Record<string, unknown> }) => Number(y.S['dataVer']);
    const s0 = girdi(BUGUN), s1 = oku(s0.S, [YENI]), s2 = oku(s1.S, [YENI, IKINCI]), s3 = oku(s2.S, [IKINCI]), s4 = oku(s3.S, []);
    assert.deepEqual([s1, s2, s3, s4].map((y) => n(y) - n(s0)), [1, 2, 3, 4]);
    assert.equal(n(oku(s2.S, [YENI, IKINCI])), n(s2));
    const saat = (y: typeof s0, d: number) => kes(derle(y.st).M['110']!.sw, gun(d, 20), gun(d + 1, 7.5));
    const eski = (d: number) => beklenen([d, 22, d + 1, 2], [d + 1, 2.5, d + 1, 6]), yeni = (d: number) => beklenen([d, 23, d + 1, 3], [d + 1, 4, d + 1, 7]);
    // 5: 26 Ekim, 12: 2 Kasım (ikisi de pazartesi).
    assert.deepEqual([s1, s2, s3, s4].map((y) => [saat(y, 5), saat(y, 12)]), [[yeni(5), yeni(12)], [yeni(5), eski(12)], [eski(5), eski(12)], [eski(5), eski(12)]]);
  });

  test('K-14: takvimi okunup istasyonu okunamayan kullanıcıda dönemler çalışmadaki gibi kalır, plan eskimez', () => {
    const ilk = girdi(BUGUN, { donemler: [YENI] });
    const k = kaynak(BUGUN, { donemler: [YENI] });
    const y = planGirdisi({ calisma: ilk.S, kayit: KAYIT, kaynak: { ...k, durum: { ...k.durum, stations: null, machines: null, people: null } } as never, bugun: BASLANGIC });
    assert.ok(y);
    assert.equal(JSON.stringify(veri(y).donemler), JSON.stringify(veri(ilk).donemler));
  });

  // Ekranın ve sunucu kurallarının dönem seçimi (paylasilan/vardiya-donemi.ts) motorunkiyle aynı günü aynı düzende okur.
  test('K-2, K-15: ortak dönem seçimi motorun açık saatlerini verir (iki dönem, dün, tatil)', () => {
    const IKINCI: Donem = { ...BUGUN, ilkGun: '2026-11-02' }, DUN = { ...BUGUN, vardiyalar: [v(G, '09:00', '18:00'), v(A, '18:00', '22:00'), v(N, '21:00', '05:00')], ilkGun: '2026-10-22' };
    const ADLAR = ['paz', 'pzt', 'sal', 'car', 'per', 'cum', 'cmt'];
    type Vardiya = { id: string; bas: string; bit: string; molalar?: { bas: string; bit: string }[] };
    const saat = (x: string) => Number(x.slice(0, 2)) + Number(x.slice(3)) / 60;
    for (const ek of [{}, { donemler: [YENI] }, { donemler: [YENI, IKINCI] }, { donemler: [YENI], dunkuDuzen: DUN }]) {
      const r = girdi(BUGUN, ek, { ekMesai: [], down: [] }, '2026-10-23');
      const veriD = r.st['D'] as { vardiyalar: Vardiya[]; calismaGunleri: Record<string, string[]>; tatiller: string[]; tezgahlar: { id: string; hafta?: Record<string, string[]>; vardiyalar?: string[] }[]; personel: { id: string; vardiya: string }[] };
      const sec = donemSecici(veriD), cx = derle(r.st), SON = 20;
      for (const t of veriD.tezgahlar.filter((x) => ['101', '110'].includes(x.id))) {
        const l: [number, number][] = [];
        for (let d = 0; d < SON; d += 1) {
          const gunMs = Date.parse(`${BASLANGIC}T00:00:00Z`) + d * 86_400_000;
          if (veriD.tatiller.includes(new Date(gunMs).toISOString().slice(0, 10))) continue;
          const donem = sec(d), duzen = gununDuzeni(veriD, donem), oGun = tezgahDuzeni(donem, t) as { hafta?: Record<string, string[]>; vardiyalar?: string[] };
          const ad = ADLAR[new Date(gunMs).getUTCDay()]!;
          for (const id of (oGun.hafta?.[ad] ?? []).filter((x) => !oGun.vardiyalar?.length || oGun.vardiyalar.includes(x))) {
            const x = duzen.vardiyalar.find((y) => y.id === id);
            if (!x) continue;
            const tasan = (z: number, taban: number) => (z <= taban ? z + 24 : z);
            const bas = saat(x.bas), bit = tasan(saat(x.bit), bas);
            let a = bas;
            for (const m of (x.molalar ?? []).map((y) => [saat(y.bas) < bas ? saat(y.bas) + 24 : saat(y.bas), saat(y.bit) < bas ? saat(y.bit) + 24 : saat(y.bit)] as const).sort((p, q) => p[0] - q[0])) { l.push([gun(d, a), gun(d, m[0])]); a = m[1]; }
            l.push([gun(d, a), gun(d, bit)]);
          }
        }
        const birlesik = l.sort((p, q) => p[0] - q[0]).reduce<[number, number][]>((y, [a, b]) => { const son = y.at(-1); if (son && a <= son[1]) son[1] = Math.max(son[1], b); else y.push([a, b]); return y; }, []);
        assert.ok(birlesik.length > 10);
        // Başlangıçtan önceki günün gecesi motorda ayrıca durur; karşılaştırma 0. günün 08:00'inden başlar.
        assert.equal(kes(birlesik, gun(0, 8), gun(SON - 1)), kes(cx.M[t.id]!.sw, gun(0, 8), gun(SON - 1)), `${JSON.stringify(Object.keys(ek))} ${t.id}`);
      }
      const yedi = veriD.personel.find((x) => x.id === '7')!;
      assert.deepEqual([4, 5, 12].map((d) => kisiVardiyasi(sec(d), yedi)), 'donemler' in ek ? [G, N, ek.donemler!.length > 1 ? G : N] : [G, G, G]);
    }
  });

  // İstemci aynı tabloyu kendi hesaplarıyla sınar (planlama/vardiya-donemi-4931.test.tsx).
  test('K-15, K-18: motor ortak örnek tablonun saatlerini ve tahmini geliş tabanını verir', () => {
    const cx = derle({ D: structuredClone(DONEMLI_VERI), now: 8, kapali: new Set(), down: [], ekMesai: [], locks: {}, bitti: {}, sapma: {}, saGecik: {} } as never);
    const yaz = (l: readonly (readonly [number, number])[]) => l.map(([a, b]) => `${String(a)}-${String(b)}`).join(' ');
    for (const x of DONEMLI_PENCERELER) assert.equal(kes(cx.M[x.tezgah]!.sw, x.a, x.b), yaz(x.pencere), x.ad);
    const b = vm.createContext({ self: {} });
    const { taban, saat } = vm.runInContext(`${degerlendirmeKodu()}; ({ taban: tmTaban, saat: ymVPencere })`, b) as { taban: (D: unknown) => number; saat: (D: unknown, id: string, gun: number) => number };
    for (const [baslangic, h] of DONEMLI_ILK_VARDIYA) assert.equal(taban({ ...DONEMLI_VERI, meta: { baslangic } }), h, baslangic);
    for (const [g, id, h] of DONEMLI_VARDIYA_SAATI) assert.equal(saat(DONEMLI_VERI, id, g), h, `${String(g)}. gün ${id}`);
  });

  // Ortak örnek veriyle: 4. gün pazar (eski düzen), 5. gün değişim günü pazartesi, 10. ve 11. gün hafta sonu (yeni düzen). V1 eskiden net 8,
  // yenide 7 saattir; V4 yalnız yeni düzendedir; K1 V1'den V4'e geçer.
  const ornekD = () => structuredClone(DONEMLI_VERI) as unknown as Record<string, unknown> & { personel: { id: string; vardiya: string; ayar: boolean }[]; ayarlar: object; calismaGunleri: object; donemler: { personel: object }[] };
  const ornekSt = (ek: object = {}) => ({ D: ornekD(), now: 8, kapali: new Set(), down: [], ekMesai: [], locks: {}, bitti: {}, sapma: {}, saGecik: {}, ...ek }) as never;
  const motorIslevleri = <T>(adlar: string, kod = degerlendirmeKodu()): T => vm.runInContext(`${kod}\n; ({ ${adlar} })`, vm.createContext({ self: {} })) as T;

  test('K-11: aynı ek mesai değişimden önce ve sonra o günün vardiyasıyla sayılır (o gün olmayan vardiya, haftalık sınır, operatör çakışması, mesai saati ve tutarı)', () => {
    const KISI = { id: 1, ad: 'Ornek', t: Date.parse('2026-10-21T08:00:00+03:00') } as never;
    const calisma2 = (mesaiHafta: number, ekMesai: object[] = []) => ({ D: ornekD(), dataVer: 1, kapali: [], olaylar: [], plan: null, param: { mesaiHafta }, ekMesai });
    const ileti = (s: unknown) => (s as { hata?: { ileti: string } }).hata?.ileti ?? null;
    const ekle = (gunu: number, vardiya: string) => ileti(ekMesaiEkle(calisma2(0), { tezgah: 'ORN-T2', gun: gunu, vardiya }, KISI));
    const uygula = (gunu: number, vardiya: string, sinir = 0, var_: object[] = []) => ileti(ekMesaiUygula(calisma2(sinir, var_), { tezgah: 'ORN-T2', gun: gunu, vardiya, personel: null }, KISI));
    for (const yol of [ekle, uygula]) assert.deepEqual([yol(4, 'V4'), yol(10, 'V4'), yol(4, 'V1'), yol(10, 'V1')], [O_GUN_VARDIYA_YOK, null, null, null]);
    // Sınır eklenen ve var olan mesainin kendi gününün saatiyle dolar: pazar 8, cumartesi ve pazar 7 + 7.
    assert.match(uygula(4, 'V1', 7.5)!, /bütçesi doldu/);
    assert.equal(uygula(10, 'V1', 7.5), null);
    const cumartesi = (gunu: number) => [{ m: 'ORN-T1', gun: gunu, vardiya: 'V1' }];
    assert.match(uygula(4, 'V1', 15, cumartesi(3))!, /doldu \(8 \/ 15 saat\)/);
    assert.equal(uygula(11, 'V1', 14, cumartesi(10)), null);
    // K1'in kendi vardiyası cuma V1, pazartesi V4'tür. Taslak kuralı ile motorun kişi sayısı aynı kararı verir.
    const cakisan = (gunu: number, vardiya: string) => operatorSorunu(calisma2(0), { tezgah: 'ORN-T1', gun: gunu, vardiya, personel: 'K1' }) !== null;
    const kisiSayisi = (gunu: number, saati: number, ekMesai: object[]) => saatte(derle(ornekSt({ ekMesai })).capG['TORNA']!, gun(gunu, saati))!;
    const eklendi = (gunu: number, vardiya: string, saati: number) => kisiSayisi(gunu, saati, [{ m: 'ORN-T1', gun: gunu, vardiya, personel: 'K1' }]) - kisiSayisi(gunu, saati, []);
    assert.deepEqual([cakisan(2, 'V1'), cakisan(5, 'V1'), cakisan(5, 'V4')], [true, false, true]);
    assert.deepEqual([eklendi(2, 'V1', 9), eklendi(5, 'V1', 9), eklendi(5, 'V4', 16)], [0, 1, 0]);
    // Planın mesai saati ve sunucunun tutarı: gece eski düzende net 7,5, yenide 7 saat.
    const mesaiH = (gunu: number) => motorOzeti(girdi(BUGUN, { donemler: [YENI] }, { down: [], ekMesai: [{ m: '110', gun: gunu, vardiya: N }] })).mesaiH;
    assert.deepEqual([mesaiH(3), mesaiH(10)], [7.5, 7]);
    const { tutar } = motorIslevleri<{ tutar: (D: unknown, cx: unknown, e: object) => number }>('tutar: ymMesaiTLYalin');
    const D = { ...ornekD(), ayarlar: { mesaiUcret: 100 }, planTL: { mesaiCarpan: 2 } };
    assert.deepEqual([4, 10].map((g) => tutar(D, null, { m: 'ORN-T1', gun: g, vardiya: 'V1' })), [1600, 1400]);
  });

  test('K-12: ayarcı uyarısı bütün dönemlere bakar; veri denetimi yalnız ileride eksik kalan vardiyayı değişim gününün tarihiyle yazar', () => {
    const { yok, denetim } = motorIslevleri<{ yok: (D: unknown) => boolean; denetim: (st: unknown, cx: unknown) => { k: string; t: string }[] }>('yok: ayarciYok, denetim: veriDenetimi');
    const D = ornekD();
    D.personel = [{ ...D.personel[0]!, vardiya: '' }];
    assert.equal(yok(D), false, 'ayarcının vardiyası ileride başlar');
    assert.equal(yok({ ...D, donemler: [] }), true);
    assert.equal(yok({ ...D, donemler: [{ ...D.donemler[0]!, personel: { K1: 'V9' } }] }), true, 'dönemde olmayan vardiya sayılmaz');
    const ayarci = [...denetim(ornekSt(), derle(ornekSt()))].filter((x) => x.k === 'ayarci').map((x) => x.t);
    assert.deepEqual(ayarci, ['26.10.2026 gününden başlayarak: ORN-T1 V1 vardiyasında ayarcı yok; ayar bu vardiyada yapılamaz.']);
  });

  test('K-19: arızadaki tezgâhın kendiliğinden duruşu o günün vardiyasının sonuna kadardır; teklifin ilk çalışma günü ileri düzende aranır', () => {
    type Durus = { from: number; to: number };
    const { oto, ilkGun } = motorIslevleri<{ oto: (S: { down?: Durus[] }, makineler: object[], cx: unknown) => boolean; ilkGun: (D: unknown, gun: number) => number | null }>('oto: otoArizaUygula, ilkGun: teklifCalismaGunu', denemeKodu());
    const durus = (now: number) => {
      const S: { down?: Durus[] } = {};
      assert.equal(oto(S, [{ id: 'ORN-T1', status: 'ariza' }], { ...derle(ornekSt({ now })), st: { now } }), true);
      return [...S.down!].map((x) => [x.from, x.to]);
    };
    assert.deepEqual([durus(gun(2, 9)), durus(gun(5, 9))], [[[gun(2, 9), gun(2, 17)]], [[gun(5, 9), gun(5, 15)]]]);
    assert.deepEqual([ilkGun(ornekD(), 0), ilkGun(ornekD(), 3), ilkGun({ ...ornekD(), calismaGunleri: {}, dunkuDuzen: undefined }, 0)], [0, 5, 5]);
  });

  test('K-19: vardiyada kişi eksilmesi ve ek vardiya adayları o günün düzenindeki saatle bulunur', () => {
    type Aday = { m: string; gun: number; vardiya: string; a: number; h: number };
    const { etkilenen, adaylar } = motorIslevleri<{ etkilenen: (base: object, info: object, st: unknown) => Set<string>; adaylar: (st: unknown, cx: unknown) => Aday[] }>('etkilenen: hitJobs, adaylar: ekAdaylar', motorKodu());
    // 1: 5. gün 07-08, 2: 5. gün 15-16. Pazartesi V1 07-15'tir (eskiden 08-17).
    const plan = { ops: { '1.10': { m: 'ORN-T1', job: '1', S: gun(5, 7), C: gun(5, 8) }, '2.10': { m: 'ORN-T1', job: '2', S: gun(5, 15), C: gun(5, 16) } } };
    assert.deepEqual([...etkilenen(plan, { kind: 'eksik', gun: 5, vardiya: 'V1', grup: 'TORNA' }, ornekSt())], ['1']);
    const st = { now: 8, ekMesai: [] }, l = [...adaylar(st, derle(ornekSt()))].filter((x) => x.m === 'ORN-T1' && [4, 10].includes(x.gun)).map((x) => [x.gun, x.vardiya, x.a - gun(x.gun), x.h].join(' '));
    assert.deepEqual(l, ['4 V1 8 9', '4 V3 22 8', '10 V1 7 8', '10 V3 23 8']);
  });

  test('K-12: kapatılan kısıtlar (tatil, tezgâh vardiyası, çalışma günü) bütün dönemlerde uygulanır', () => {
    const cx = (kapali: string[]) => derle(girdi(BUGUN, { donemler: [YENI] }, { kapali, ekMesai: [], down: [] }).st);
    // Tatil kapalı: 29 Ekim (8. gün) iki düzende de olağan gündür.
    assert.equal(kes(cx(['tatil']).M['110']!.sw, gun(8, 8), gun(9)), beklenen([8, 8, 8, 12], [8, 13, 8, 17], [8, 23, 9, 0]));
    // Tezgâhın kendi vardiya listesi kapalı: 101 dönemde de merkezinin bütün vardiyalarında çalışır.
    const daraltilmis = { ...YENI, hafta: { ...YENI.hafta, 5: haftaIci(['4', G, N]) } };
    const liste = (kapali: string[]) => kes(derle(girdi(BUGUN, { donemler: [daraltilmis] }, { kapali, ekMesai: [], down: [] }).st).M['101']!.sw, gun(6, 7.5), gun(7));
    assert.deepEqual([liste([]), liste(['tvardiya'])], [beklenen([6, 8, 6, 12], [6, 13, 6, 17], [6, 23, 7, 0]), beklenen([6, 7.5, 6, 17], [6, 23, 7, 0])]);
    // Çalışma günü kapalı: atölyenin cumartesisi (10. gün) dönemin kendi vardiyalarıyla açılır.
    assert.deepEqual([[], ['calismaGunu']].map((l) => kes(cx(l).gen, gun(10, 12), gun(11))), ['', beklenen([10, 12, 10, 17], [10, 23, 11, 0])]);
  });

  test('K-30: tatilin gecesine taşan eski vardiya eski saatle biter; tatildeki ek mesai o günün döneminin saatiyledir', () => {
    // Değişim günü tatildir: 29 Ekim (8. gün).
    const r = girdi(BUGUN, { donemler: [{ ...YENI, ilkGun: '2026-10-29' }] }, { down: [], ekMesai: [{ m: '110', gun: 8, vardiya: N }] });
    assert.equal(kes(derle(r.st).M['110']!.sw, gun(7, 21), gun(9, 9)), beklenen([7, 22, 8, 2], [8, 2.5, 8, 6], [8, 23, 9, 3], [9, 4, 9, 7], [9, 8, 9, 9]));
  });

  test('K-31, K-32: vardiyası ileride başlayan tezgâh o güne dek kapalıdır, kapanan merkez o gün kapanır; yetkin kişinin ileri vardiyası "vardiyası yok" nedenini kaldırır', () => {
    const { 5: _bes, ...yalnizEl } = BUGUN.hafta;
    const acilan = derle(girdi({ ...BUGUN, hafta: yalnizEl }, { donemler: [YENI] }, { ekMesai: [], down: [] }).st);
    assert.equal(kes(acilan.M['110']!.sw, 0, gun(5, 12)), beklenen([5, 8, 5, 12]));
    const kapanan = derle(girdi(BUGUN, { donemler: [{ ...YENI, hafta: { 6: YENI.hafta['6']! } }] }, { ekMesai: [], down: [] }).st);
    assert.equal(kes(kapanan.M['110']!.sw, gun(4, 20), gun(20)), beklenen([4, 22, 5, 2], [5, 2.5, 5, 6]));
    const vardiyasiz = { ...BUGUN, kisiVardiyasi: { 7: G, 8: G, 9: N } };
    const neden = (takvimEk: object) => adayNedeni(kaynak(vardiyasiz, takvimEk) as never, 'E-3|10');
    assert.notEqual(neden({ donemler: [] }), null);
    assert.equal(neden({ donemler: [{ ...YENI, kisiVardiyasi: { 5: '4' } }] }), null);
  });

  test('K-20: değişimden önceye kilitlenen iş yerinde kalır; sonraya kilitlenip kapalı saate düşen iş, düzen hemen değişmiş gibi bildirilir', () => {
    const kilitli = (S: number, duzen: Duzen, takvimEk: object) => {
      const o = motorOzeti(girdi(duzen, takvimEk, { locks: { '2.10': { m: '110', S } }, down: [], ekMesai: [] }));
      return { yer: o.isler['2.10'], uyari: o.uyari.filter((x) => x.startsWith('2.10')) };
    };
    const once = kilitli(gun(1, 8), BUGUN, {});
    assert.deepEqual(once, { yer: '110 32 62.25', uyari: [] });
    assert.deepEqual(kilitli(gun(1, 8), BUGUN, { donemler: [YENI] }), once);
    // Pazartesi 22:00 bugünkü gecenin başıdır; yeni gece 23:00'te başlar.
    assert.deepEqual(kilitli(gun(5, 22), BUGUN, {}), { yer: '110 142 171.75', uyari: [] });
    const sonra = kilitli(gun(5, 22), BUGUN, { donemler: [YENI] });
    assert.deepEqual(sonra, { yer: '110 143 173.75', uyari: ['2.10: kilit saati 26.10 Pzt 22:00 kaynağın çalışma saati dışında; iş 26.10 Pzt 23:00 saatine yerleşti'] });
    assert.deepEqual(kilitli(gun(5, 22), YENI, {}), sonra);
  });

  // K-22'nin kuralı: takvim [0,480) ve [540,1020) dakika açık.
  test('kapaliSaatte: başı ya da sonu kapalı saatte olan, açık dakikası yetmeyen yer; yuvarlama payı ve geçmiş dakika sayılmaz', () => {
    const t = [{ baslangic: 0, bitis: 480 }, { baslangic: 540, bitis: 1020 }];
    const y = (baslangic: number, bitis: number, gerek: number | null = null) => kapaliSaatte(t, { baslangic, bitis }, gerek, 1);
    assert.deepEqual([y(0, 480, 480), y(480, 600), y(479, 600), y(60, 500), y(60, 481), y(1020, 1100)], [false, true, false, true, false, true]);
    assert.deepEqual([y(400, 600, 140), y(400, 600, 141), y(400, 600, 142)], [false, false, true], 'arası kapalı 60 dakika sayılmaz, pay 1 dakikadır');
    assert.deepEqual([y(-300, 100, 400), y(-300, 100, 402), y(-300, -5), y(-300, 500)], [false, true, false, true], 'başlamış iş: başı ve geçmiş dakikası sorulmaz');
    assert.deepEqual([y(480, 600, 60), y(481, 600, 60), y(480, 600, 62), y(481, 600, 58)], [false, true, true, true], 'son dakikada başlayan iş kapanışa yuvarlanır');
    assert.equal(kapaliSaatte(null, { baslangic: 480, bitis: 600 }, 500, 1), false, 'takvimi olmayan kaynak');
    assert.deepEqual([...isiksizTezgahlar({ D: { tezgahlar: [{ id: '100', isiksiz: true }, { id: 101, isiksiz: false }, null] } }), ...isiksizTezgahlar(null), ...isiksizTezgahlar({ D: null })], ['makine:100']);
  });

  // K-29: plan 25 Ekim pazar başlar (0. gün), değişim günü pazartesidir (1. gün). Bir tezgâh (110), sırayla yapılan işler; kişi aranmaz.
  // Beklenen saatler elle hesaplıdır.
  const PAZAR = '2026-10-25', PAZARTESI = '2026-10-26';
  const herGun = (l: string[]) => Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [d, l]));
  type Is = { id: string; saat: number; ayar?: number; split?: string };
  const kesen = (eski: Duzen['vardiyalar'], yeni: Duzen['vardiyalar'], isler: Is[], o: { hafta?: Record<number, string[]>; isiksiz?: boolean; gercek?: object } = {}) => {
    const eskiDuzen: Duzen = { vardiyalar: eski, hafta: { 5: { 0: [N] } }, kisiVardiyasi: {} };
    const donem: Donem = { ilkGun: PAZARTESI, vardiyalar: yeni, hafta: { 5: o.hafta ?? herGun(yeni.map((x) => x.id)) }, kisiVardiyasi: {} };
    const k = kaynak(eskiDuzen, { donemler: [donem] });
    k.durum.routes = Object.fromEntries(isler.map((x) => [x.id, { base: null, steps: [adim(`${x.id}a`, 10, '11', (x.ayar ?? 0) * 60, x.saat * 60, { split: x.split ?? 'tek' })] }])) as never;
    k.durum.routeRevs = isler.map((x) => ({ id: `7${x.id}`, itemId: x.id, no: 'A', status: 'yururlukte', surum: 1, note: '', created: 0, approvedAt: null, data: { base: null, steps: [] } }));
    k.durum.items = isler.map((x) => ({ id: x.id, code: `MM-${x.id}`, name: `Urun ${x.id}`, type: 'mamul', unit: 'ad', stock: 0 }));
    k.durum.emirler.orders = isler.map((x, i) => ({ id: x.id, no: `E-${x.id}`, itemId: x.id, qty: 1, start: PAZAR, due: `2026-11-0${String(i + 2)}`, priority: 2, status: 'serbest' }));
    k.ek.kapasite = { ...k.ek.kapasite, baslangic: PAZAR, kisiler: [] };
    const D = { ...calisma().D, meta: { ad: 'Ornek', baslangic: PAZAR }, tezgahlar: [{ id: '110', ad: 'T', grup: '11', verim: 1, verimIst: 1, isiksiz: o.isiksiz ?? false }] };
    const r = planGirdisi({ calisma: calisma({ down: [], ekMesai: [], kapali: ['personel', 'ayarci'], D }), kayit: KAYIT, kaynak: k as never, bugun: PAZAR });
    assert.ok(r);
    if (o.gercek) r.st['gercek'] = o.gercek;
    const m = motorYukle();
    const st = m.stHazirla({ ...r.st, w: { ...m.W0, ...(r.st['w'] as object) } });
    const ops = m.schedule(st, 'yeni', null).ops as unknown as Record<string, { S: number; Su?: number; C: number }>;
    return { cx: m.compile(st) as Derleme, ops: Object.fromEntries(Object.entries(ops).map(([x, y]) => [x, [y2(y.S), y2(y.C)]])) };
  };
  const ESKI_GECE = v(N, '22:00', '06:00', ['02:00', '02:30']), YENI_GECE = v(N, '23:00', '07:00', ['03:00', '04:00']), GUNDUZ = v(G, '08:00', '17:00', ['12:00', '13:00']);

  test('K-29 a: 20 saatlik iş pazar gecesi başlar; eski gece 7,5, yeni gündüz 8, yeni gece 4,5 saat; salı 04:30 biter', () => {
    assert.deepEqual(kesen([ESKI_GECE], [GUNDUZ, YENI_GECE], [{ id: '60', saat: 20 }]).ops, { '60.10': [22, gun(2, 4.5)] });
  });
  test('K-29 b, c: eski gece ile yeni sabah örtüşür: saat bir kez sayılır, bölünmeyen hazırlık bitişik bloğu sürdürür; arada boşluk varsa yeni bloğa kayar', () => {
    const gece = v(N, '22:00', '06:00'), sabah = v('4', '05:00', '13:00');
    assert.deepEqual(kesen([gece], [sabah], [{ id: '60', saat: 10 }]).ops, { '60.10': [22, gun(1, 8)] });
    const bitisik = kesen([gece], [sabah], [{ id: '60', saat: 7.5 }, { id: '61', saat: 1, ayar: 2 }]);
    assert.deepEqual(bitisik.ops, { '60.10': [22, gun(1, 5.5)], '61.10': [gun(1, 5.5), gun(1, 8.5)] });
    const bosluklu = kesen([gece], [GUNDUZ], [{ id: '60', saat: 7.5 }, { id: '61', saat: 1, ayar: 2 }]);
    assert.deepEqual(bosluklu.ops, { '60.10': [22, gun(1, 5.5)], '61.10': [gun(1, 8), gun(1, 11)] });
  });
  test('K-29 d: ışıksız tezgâh yeni düzende bütünüyle kapalı güne girmez; eski gecenin kuyruğu açık kalır', () => {
    const k = kesen([ESKI_GECE], [GUNDUZ], [{ id: '60', saat: 1 }], { isiksiz: true, hafta: { 2: [G], 3: [G] } });
    assert.equal(kes(k.cx.M['110']!.rw, 0, gun(5)), beklenen([0, 0, 1, 2], [1, 2.5, 1, 6], [2, 0, 4, 0]));
  });
  test('K-29 e: çalışan işin kalanı değişim gününü aynı kuralla geçer', () => {
    const k = kesen([ESKI_GECE], [GUNDUZ, YENI_GECE], [{ id: '60', saat: 40 }], { gercek: { '60.10': { m: '110', S: 22, n: 0, A: 1, kalan: 20, sayim: 22 } } });
    assert.deepEqual(k.ops['60.10'], [22, gun(2, 4.5)]);
  });
});
