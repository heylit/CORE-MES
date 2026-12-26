import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { MOTOR_AYARI_VARSAYILAN } from '#paylasilan/sozlesme/plan.ts';
import { calismayaMotorAyari } from './motor-ayari-kurallar.ts';
import { cozumGirdisi, planGirdisi } from './plan-girdisi.ts';
import { motorYukle } from './plan-motoru.ts';

// 5185: rotada makinesi seçili adım. İstasyon 10'da 100, 101, 102; istasyon 20'de 200, 201 numaralı makineler. Veriler uydurmadır.
type Makine = { id: string; istasyon: string; durum?: string };
const MAKINELER: Makine[] = [...['100', '101', '102'].map((id) => ({ id, istasyon: '10' })), ...['200', '201'].map((id) => ({ id, istasyon: '20' }))];
const aday = (id: string, setup: number, proc: number | null) => ({ tur: 'makine', id, setup, proc, chg: null, cycle: proc ?? 0 });
type Ayar = {
  machineId?: string | null; digerAdaylar?: ReturnType<typeof aday>[]; emir?: number; split?: 'bol' | 'tek'; emirYeri?: { stationId: string; setup: number; cycle: number };
  makineler?: Makine[]; ek?: Record<string, unknown>; down?: { m: string; from: number; to: number }[]; gercek?: Record<string, unknown>; onceki?: unknown;
};
const girdi = (a: Ayar) => {
  const adim = { id: '50-o10', seq: 10, opNo: 10, opId: '13', stationId: '10', machineId: a.machineId ?? null, setup: 0, proc: 30, chg: null, cycle: 30, alts: [], altTimes: {}, digerAdaylar: a.digerAdaylar ?? [], ins: [], split: a.split ?? 'tek', minLot: 0 };
  const ROTA = {
    items: [{ id: '50', code: 'MM-1', name: 'Ornek govde', type: 'mamul', unit: 'ad', stock: 0 }], routes: { 50: { base: null, steps: [adim] } },
    routeRevs: [{ id: '7', itemId: '50', no: 'A', status: 'yururlukte', surum: 1, note: '', created: 0, approvedAt: null, data: { base: null, steps: [] } }],
  };
  const orders = Array.from({ length: a.emir ?? 1 }, (_, i) => ({ id: `O${String(i + 1)}`, no: `E-${String(i + 1)}`, itemId: '50', qty: 9, start: '2026-10-19', due: '2026-11-20', priority: 1, status: 'serbest' }));
  const kayit = { version: 7, savedAt: 9, items: ROTA.items, opdefs: [{ id: '13', name: 'Torna' }], machines: [], routes: ROTA.routes, orders };
  const kaynak = {
    durum: {
      ...ROTA, wcs: [{ id: '1', code: 'IM-1', name: 'Merkez', week: null, aktif: true }],
      stations: ['10', '20'].map((id) => ({ id, code: `S${id}`, name: `Istasyon ${id}`, wcId: '1', eff: 100, opPer: 1, count: 1, aktif: true })),
      machines: (a.makineler ?? MAKINELER).map((m) => ({ id: m.id, code: `T${m.id}`, name: `Tezgah ${m.id}`, stationId: m.istasyon, status: 'aktif', aktif: true })), people: [],
      cal: { shifts: [{ id: '3', name: 'Gunduz', start: '08:00', end: '16:00', breaks: [] }], holidays: [] },
      ...(a.emirYeri ? { emirler: { orders, opStatus: {}, opProg: {}, opYer: { 'O1|root|1': { fasonId: null, terminGun: null, ...a.emirYeri } } } } : {}),
    },
    ek: { takvim: { hafta: { 1: { 1: ['3'], 2: ['3'], 3: ['3'], 4: ['3'], 5: ['3'] } }, kisiVardiyasi: {} }, makineNotu: null, kisiGorevi: null, insanliIstasyonlar: [], ekipUyeleri: {} },
  };
  const bos = { meta: { ad: 'Ornek', baslangic: '2026-10-19' }, vardiyalar: [], calismaGunleri: {}, tatiller: [], urunler: [], malzemeler: [], tezgahlar: [], personel: [], siparisler: [], ayarlar: {} };
  const calisma = {
    surum: 2, D: a.onceki ?? bos, rrSavedAt: 5, dataVer: 1, kisitSurum: 2, down: [], ekMesai: [], locks: {}, gercek: {}, w: { famK: 0.3, mat: 'sert', dondurma: 0, rule: 'edd' },
    param: { tampon: false, tamponZ: 0, acilPay: 0 }, kapali: ['personel'], olaylar: [], plan: null, ...a.ek,
  };
  return { calisma: calismayaMotorAyari(calisma, MOTOR_AYARI_VARSAYILAN), kayit, kaynak, bugun: '2026-10-19' };
};
type Yer = { m: string; S: number; C: number; su: number; run: number };
const planla = (a: Ayar) => {
  const m = motorYukle(), g = planGirdisi(girdi(a));
  assert.ok(g);
  const st = g.st;
  if (a.gercek) Object.assign(st.gercek as Record<string, unknown>, a.gercek);
  if (a.down) (st.down as unknown[]).push(...a.down.map((d, i) => ({ id: `d-${String(i)}`, neden: 'ariza', ...d })));
  const cx = m.compile(m.stHazirla(st)) as { ops: { id: string; c: { m: string }[]; elleAday?: { m: string }[] }[] };
  const p = m.schedule(st, 'dagit', null) as { ops: Record<string, Yer>; fail: string[] };
  const o = cx.ops[0]!;
  return { p, D: st.D, adaylar: [...o.c].map((c) => c.m), elle: [...(o.elleAday ?? [])].map((c) => c.m), yerler: Object.values(p.ops).map((r) => r.m).sort() };
};
const K = 'O1.10';

describe('plan motoru: makinesi rotada seçili adım (5185)', () => {
  test('üç emir seçili makinede art arda gelir; istasyonun öteki makineleri yalnız elle seçilir', () => {
    const { p, adaylar, elle, yerler } = planla({ machineId: '100', emir: 3 });
    assert.deepEqual([adaylar, elle, yerler], [['100'], ['101', '102'], ['100', '100', '100']]);
    const l = Object.values(p.ops).sort((x, y) => x.S - y.S);
    assert.ok(l[0]!.C <= l[1]!.S && l[1]!.C <= l[2]!.S);
  });
  test('yalnız istasyon seçiliyse bütün makineler adaydır', () => {
    const { adaylar, elle, yerler } = planla({ emir: 3 });
    assert.deepEqual([adaylar, elle, yerler], [['100', '101', '102'], [], ['100', '101', '102']]);
  });
  test('rotadaki aday makine kendi süresiyle adaydır: aynı istasyondan da başka istasyondan da; süresi boş aday sayılmaz, istasyonunun ötekileri aday olmaz', () => {
    const { adaylar, elle } = planla({ machineId: '100', digerAdaylar: [aday('101', 0, 10), aday('200', 5, 20), aday('201', 0, null)] });
    assert.deepEqual([adaylar, elle], [['100', '101', '200'], ['102']]);
    const { p } = planla({ machineId: '100', digerAdaylar: [aday('200', 0, 10)], emir: 1, down: [{ m: '100', from: 0, to: 500 }] });
    assert.equal(p.ops[K]!.m, '200', 'seçili makine duruştayken iş adaya gider');
    assert.ok(Math.abs(p.ops[K]!.run - 1.5) < 1e-6, '9 adet x 10 dakika');
  });
  test('seçili makine uzun duruştaysa iş duruşun sonunu bekler; planda yoksa yerleşmez, başka makineye gitmez', () => {
    const { p } = planla({ machineId: '100', down: [{ m: '100', from: 0, to: 200 }] });
    assert.equal(p.ops[K]!.m, '100');
    assert.ok(p.ops[K]!.S >= 200);
    const yok = planla({ machineId: '100', makineler: MAKINELER.slice(1) });
    assert.deepEqual([yok.adaylar, Object.keys(yok.p.ops), yok.p.fail.length], [[], [], 1]);
  });
  test('elle verilen yer kalır: kilit, istasyon sırası; iz kalkınca iş rotadaki makineye döner', () => {
    assert.equal(planla({ machineId: '100', ek: { locks: { [K]: { m: '102', S: 32 } } } }).p.ops[K]!.m, '102');
    assert.equal(planla({ machineId: '100', ek: { w: { famK: 0.3, mat: 'sert', dondurma: 0, rule: 'edd', istSira: { 101: [K] } } } }).p.ops[K]!.m, '101');
    assert.equal(planla({ machineId: '100' }).p.ops[K]!.m, '100');
  });
  test('sahada başka makinede başlamış iş orada kalır', () => {
    assert.equal(planla({ machineId: '100', gercek: { [K]: { m: '101', S: 0 } } }).p.ops[K]!.m, '101');
  });
  test('paralel böl: tek seçili makinede bölünmez; aday makine varsa paylar yalnız ikisine dağılır', () => {
    assert.deepEqual(planla({ machineId: '100', split: 'bol' }).yerler, ['100']);
    assert.deepEqual(planla({ machineId: '100', split: 'bol', digerAdaylar: [aday('200', 0, 30)] }).yerler, ['100', '200']);
  });
  test('emir adımı başka istasyona aldıysa o istasyonun bütün makineleri adaydır, rotadaki istasyondan yalnız seçili makine kalır', () => {
    const y = planla({ machineId: '100', emirYeri: { stationId: '20', setup: 0, cycle: 15 } });
    assert.deepEqual([y.adaylar, y.elle], [['200', '201', '100'], ['101', '102']]);
    const ayni = planla({ machineId: '100', emirYeri: { stationId: '10', setup: 0, cycle: 15 } });
    assert.deepEqual([ayni.adaylar, ayni.elle], [['100'], ['101', '102']], 'yalnız süresi değişen emir makinesini korur');
  });
  test('canlıya yazan kuyruk yolunda da yalnız süresi değişen emir makinesini korur', () => {
    const { bugun: _, ...x } = girdi({ machineId: '100', emirYeri: { stationId: '10', setup: 0, cycle: 15 } });
    const g = cozumGirdisi({ ...x, istek: { simdi: '2026-10-19T05:00:00Z', kuyruklar: [{ makineId: 100, anahtarlar: ['E-1|10'] }], sabitler: [], calisanlar: [] } });
    assert.ok(g);
    const m = motorYukle(), o = (m.compile(m.stHazirla(g.st)) as { ops: { c: { m: string }[]; elleAday?: { m: string }[] }[] }).ops[0]!;
    assert.deepEqual([[...o.c].map((c) => c.m), [...(o.elleAday ?? [])].map((c) => c.m)], [['100'], ['101', '102']]);
  });
  test('rotada seçim değişince kayıtlı çalışmanın adayları yenilenir', () => {
    const eski = planla({ machineId: '100' }).D, yeni = planla({ machineId: '101', onceki: eski });
    assert.deepEqual([yeni.adaylar, yeni.elle], [['101'], ['100', '102']]);
    assert.deepEqual(planla({ onceki: yeni.D }).adaylar.sort(), ['100', '101', '102'], 'seçim kalkınca bütün makineler');
  });
});
