import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { MOTOR_AYARI_VARSAYILAN } from '#paylasilan/sozlesme/plan.ts';
import { calismayaMotorAyari } from './motor-ayari-kurallar.ts';
import { planGirdisi } from './plan-girdisi.ts';
import { motorYukle } from './plan-motoru.ts';
import type { PlanMotoruIstegi } from './disari.ts';
import { coz } from './plan-cozucusu.ts';
import { icAdimlar } from './kurallar.ts';

// 4366 a: rotada adımdan sonraki bekleme (kuruma, soğuma) adetten bağımsız, tezgâhsız takvim süresidir: motor adımın ardına kendi hattında
// bekleme işlemi kurar, ardıl onu bekler; tezgâh beklemede boştur, gece ve hafta sonu akar. Veriler uydurmadır. Vardiya 08:00-16:00, hafta içi.
const makine = (id: string, istasyon: string) => ({ id, code: `T${id}`, name: `Tezgah ${id}`, stationId: istasyon, status: 'aktif', aktif: true });
const istasyon = (id: string) => ({ id, code: `S${id}`, name: `Istasyon ${id}`, wcId: '1', eff: 100, opPer: 1, count: 1, aktif: true });
const adim = (seq: number, stationId: string | null, ek: Record<string, unknown> = {}) => ({
  id: `50-o${String(seq)}`, seq, opNo: seq, opId: '13', stationId, setup: 0, cycle: 30, alts: [], altTimes: {}, ins: [], split: 'tek', minLot: 0, ...ek,
});
type Ayar = { adet: number; adim10?: Record<string, unknown>; adim20?: Record<string, unknown>; ikinciEmir?: boolean; elleBol?: Record<string, { adet: number; m: string }[]> };
const girdi = (a: Ayar) => {
  const steps = [adim(10, '10', a.adim10), adim(20, '30', a.adim20)];
  const ROTA = {
    items: [{ id: '50', code: 'MM-1', name: 'Ornek govde', type: 'mamul', unit: 'ad', stock: 0 }],
    routes: { 50: { base: null, steps } },
    routeRevs: [{ id: '7', itemId: '50', no: 'A', status: 'yururlukte', surum: 1, note: '', created: 0, approvedAt: null, data: { base: null, steps: [] } }],
  };
  const emir = (id: string, no: string) => ({ id, no, itemId: '50', qty: a.adet, start: '2026-10-19', due: '2026-11-20', priority: 1, status: 'serbest' });
  const kayit = {
    version: 7, savedAt: 9, items: ROTA.items, opdefs: [{ id: '13', name: 'Boya' }], machines: [], routes: ROTA.routes,
    orders: [emir('O1', 'E-1'), ...(a.ikinciEmir ? [emir('O2', 'E-2')] : [])],
  };
  const kaynak = {
    durum: {
      ...ROTA,
      wcs: [{ id: '1', code: 'IM-1', name: 'Atolye', week: null, aktif: true }],
      stations: [istasyon('10'), istasyon('30')],
      machines: [makine('100', '10'), makine('300', '30')],
      people: [],
      cal: { shifts: [{ id: '3', name: 'Gunduz', start: '08:00', end: '16:00', breaks: [] }], holidays: [] },
    },
    ek: { takvim: { hafta: { 1: { 1: ['3'], 2: ['3'], 3: ['3'], 4: ['3'], 5: ['3'] } }, kisiVardiyasi: {} }, makineNotu: null, kisiGorevi: null, insanliIstasyonlar: [], ekipUyeleri: {} },
  };
  const calisma = {
    surum: 2, D: { meta: { ad: 'Ornek', baslangic: '2026-10-19' }, vardiyalar: [], calismaGunleri: {}, tatiller: [], urunler: [], malzemeler: [], tezgahlar: [], personel: [], siparisler: [], ayarlar: {} },
    rrSavedAt: 5, dataVer: 1, kisitSurum: 2, down: [], ekMesai: [], locks: {}, gercek: {}, ...(a.elleBol ? { elleBol: a.elleBol } : {}), w: { famK: 0.3, mat: 'sert', dondurma: 4, rule: 'edd' },
    param: { tampon: false, tamponZ: 0, acilPay: 0 }, kapali: ['personel'], olaylar: [], plan: null,
  };
  const g = planGirdisi({ calisma: calismayaMotorAyari(calisma, MOTOR_AYARI_VARSAYILAN), kayit, kaynak, bugun: '2026-10-19' });
  assert.ok(g);
  return g;
};
type Islem = { id: string; k: string; pr: [string, string][]; c: { m: string; gun?: number }[]; bekleme?: number };
type Yer = { S: number; Su: number; C: number; m: string };
const derle = (a: Ayar) => {
  const m = motorYukle();
  const st = girdi(a).st;
  const cx = m.compile(m.stHazirla(st)) as { ops: Islem[] };
  const p = m.schedule(st, 'yeni', null) as { ops: Record<string, Yer> };
  return { cx, p, op: (id: string) => cx.ops.find((o) => o.id === id), yer: (id: string) => p.ops[id]! };
};
const yuvarla = (x: number) => Math.round(x * 1000) / 1000;

describe('plan: adımdan sonraki bekleme (4366 a)', () => {
  test('bekleme işlemi adımın ardına kurulur; ardıl adımı değil beklemeyi bekler; beklemesiz rotada işlem yok', () => {
    const { op } = derle({ adet: 4, adim10: { beklemeDk: 360 } });
    const b = op('O1.b10');
    assert.ok(b, 'bekleme işlemi');
    assert.deepEqual([b.k, b.bekleme, [...b.pr.map((x) => [...x])], [...b.c.map((c) => [c.m, c.gun])]], ['b10', 6, [['O1.10', 'b']], [['@~bekleme', 0.25]]]);
    assert.deepEqual([...op('O1.20')!.pr.map((x) => [...x])], [['O1.b10', 'b']]);
    assert.equal(derle({ adet: 4 }).op('O1.b10'), undefined);
  });

  test('ardıl adımın bitişinden 6 saat (takvim) sonra başlar; gece akar: 14:00 biten adımın ardılı ertesi gün 08:00\'de', () => {
    // 12 adet x 30 dk = 6 saat: 08:00-14:00; bekleme 14:00-20:00; ardıl ertesi gün vardiya başında (08:00).
    const { yer } = derle({ adet: 12, adim10: { beklemeDk: 360 } });
    const a = yer('O1.10'), b = yer('O1.b10'), c = yer('O1.20');
    assert.equal(yuvarla(b.S), yuvarla(a.C));
    assert.equal(yuvarla(b.C - b.S), 6);
    assert.ok(c.S >= b.C - 1e-9);
    assert.equal(yuvarla(c.S - a.C), 18, `adım bitişi ${String(a.C)}, ardıl ${String(c.S)}`);
  });

  test('bekleme adetten bağımsızdır ve tezgâhı tutmaz: beklemedeyken aynı tezgâha başka emrin adımı girer', () => {
    const { yer } = derle({ adet: 4, adim10: { beklemeDk: 1440 }, ikinciEmir: true });
    assert.equal(yuvarla(yer('O1.b10').C - yer('O1.b10').S), 24);
    assert.equal(yuvarla(yer('O2.b10').C - yer('O2.b10').S), 24, 'adet ne olursa olsun aynı süre');
    const [ilk, ikinci] = [yer('O1.10'), yer('O2.10')].sort((x, y) => x.S - y.S);
    assert.ok(ikinci!.S < ilk!.C + 24 - 1e-9, 'ikinci emrin adımı ilk emrin beklemesi bitmeden aynı tezgâhta başlar');
  });

  test('akışlı ardılda bekleme bütün partiden sonradır: ardıl adım bitip bekleme geçmeden başlamaz', () => {
    const { op, yer } = derle({ adet: 8, adim10: { beklemeDk: 120 }, adim20: { dep: 'ortulu', depQty: 1 } });
    assert.deepEqual([...op('O1.20')!.pr.map((x) => [...x])], [['O1.b10', 'b']]);
    assert.ok(yer('O1.20').S >= yer('O1.10').C + 2 - 1e-9);
  });

  test('bölünen adımda tek bekleme bütün payları bekler; ardıl beklemeyi bekler', () => {
    const { op, yer } = derle({ adet: 8, adim10: { beklemeDk: 120 }, elleBol: { 'O1.10': [{ adet: 4, m: '100' }, { adet: 4, m: '100' }] } });
    assert.deepEqual([...op('O1.b10')!.pr.map((x) => x[0])].sort(), ['O1.10', 'O1.10~2']);
    assert.deepEqual([...op('O1.20')!.pr.map((x) => [...x])], [['O1.b10', 'b']]);
    assert.ok(yer('O1.b10').S >= Math.max(yer('O1.10').C, yer('O1.10~2').C) - 1e-9);
  });

  test('geri planlamada en geç başlangıç beklemeyi de terminden geriye sayar', () => {
    const enGec = (a: Ayar) => {
      const m = motorYukle();
      const st = m.stHazirla(girdi(a).st) as { w: Record<string, unknown> };
      st.w = { ...st.w, yon: 'geri', geriTampon: 0 };
      return (m.compile(st) as { jobs: Record<string, { enGec: number | null }> }).jobs['O1']!.enGec!;
    };
    const yok = enGec({ adet: 4 }), var_ = enGec({ adet: 4, adim10: { beklemeDk: 2880 } });
    assert.ok(var_ <= yok - 48 + 1e-9, `beklemesiz ${String(yok)}, 48 saat beklemeli ${String(var_)}`);
  });

  test('geri planlamada işlemin kendi günü sayılır: dış kontrol 4 gün, 1 güne göre 3 gün önce başlar (Risk notu, 4362)', () => {
    const enGec = (gun: number) => {
      const m = motorYukle();
      const st = m.stHazirla(girdi({ adet: 4, adim20: { stationId: null, kontrolDisi: true, terminGun: gun, setup: null, cycle: null } }).st) as { w: Record<string, unknown> };
      st.w = { ...st.w, yon: 'geri', geriTampon: 0 };
      return (m.compile(st) as { jobs: Record<string, { enGec: number | null }> }).jobs['O1']!.enGec!;
    };
    assert.ok(enGec(4) <= enGec(1) - 72 + 1e-9, `1 gün ${String(enGec(1))}, 4 gün ${String(enGec(4))}`);
  });

  test('fason adımdan sonra da bekleme kurulur', () => {
    const { op } = derle({ adet: 4, adim10: { stationId: null, fasonId: null, fason: true, terminGun: 2, beklemeDk: 60 } });
    assert.deepEqual([...op('O1.b10')!.pr.map((x) => [...x])], [['O1.10', 'b']]);
  });
});

// Sunucu çözümü (plan komutu, 'sabit' ve 'yeni' kip): bekleme işlemi istekte yoktur (iş emri değildir); motor onu adımın ardına kurar, ardıl
// kuyruğundaki yerinde bekler. Vardiya 08:00-16:00 (05:00Z = 08:00). OP 10: 30 dk, 08:00-08:30; bekleme 6 saat -> 14:30; OP 30 ondan sonra.
describe('plan: adımdan sonraki bekleme sunucu çözümünde (4366 a)', () => {
  const V = '3';
  const sAdim = (opNo: number, dk: number, ek: Record<string, unknown> = {}) => ({
    id: `50-o${String(opNo)}`, opNo, seq: opNo, opId: '13', name: 'Boya', stationId: '10', machineId: null, kisiId: null, fasonId: null, terminGun: null,
    setup: 0, proc: dk, chg: null, cycle: dk, dep: 'bagimli', depQty: 1, rejectPct: 0, split: 'tek', minLot: 0, resetup: false, alts: [], altTimes: {}, digerAdaylar: [], ins: [], outs: [], ...ek,
  });
  const kaynak = (steps: unknown[], emirEk: Record<string, unknown> = {}) => ({
    calisma: {
      surum: 2, rrSavedAt: 5, dataVer: 1, down: [], ekMesai: [], locks: {}, gercek: {}, kapali: [], olaylar: [], plan: null,
      w: { famK: 0.3, mat: 'uyari', dondurma: 4 }, param: { tampon: false, tamponZ: 0, acilPay: 0 },
      D: { meta: { ad: 'Ornek', baslangic: '2026-10-19' }, vardiyalar: [{ id: V, bas: '08:00', bit: '16:00' }], calismaGunleri: { pzt: [V], sal: [V], car: [V], per: [V], cum: [V] },
        tatiller: [], urunler: [], malzemeler: [], tezgahlar: [], personel: [], siparisler: [], ayarlar: {} },
    },
    kayit: { version: 7, savedAt: 9, items: [], opdefs: [], machines: [], routes: {}, orders: [] },
    kaynak: {
      durum: {
        items: [{ id: '50', code: 'MM-1', name: 'Ornek govde', type: 'mamul', unit: 'ad', stock: 0 }],
        opdefs: [{ id: '13', code: 'BOY', name: 'Boya' }],
        routes: { 50: { base: null, steps } },
        routeRevs: [{ id: '7', itemId: '50', no: 'A', status: 'yururlukte', surum: 1, note: '', created: 0, approvedAt: null, data: { base: null, steps: [] } }],
        wcs: [{ id: '1', code: 'IM', name: 'Merkez', aktif: true }],
        stations: [{ id: '10', code: 'BOY', name: 'Boya', wcId: '1', eff: 100, opPer: 1, count: 1, aktif: true }],
        machines: [{ id: '100', code: 'B1', name: 'Boya 1', stationId: '10', status: 'aktif', aktif: true }],
        cal: { shifts: [{ id: V, name: 'Gunduz', start: '08:00', end: '16:00', breaks: [] }], holidays: [] },
        emirler: { orders: [{ id: '1', no: 'E-1', itemId: '50', qty: 2, start: '2026-10-19', due: '2026-10-30', priority: 2, status: 'serbest' }], opStatus: {}, opProg: {}, ...emirEk },
        calisanAdimlar: [],
      },
      ek: null,
    },
  });
  const istek = (kip: 'sabit' | 'yeni', anahtarlar = ['E-1|10', 'E-1|30']): PlanMotoruIstegi => ({
    kip, simdi: new Date('2026-10-19T05:00:00Z'), kuyruklar: [{ makineId: 100, anahtarlar }], sabitler: [], calisanlar: [], taslakId: 1,
  });
  for (const kip of ['sabit', 'yeni'] as const) {
    test(`${kip}: ardıl beklemenin bitişinden sonra başlar; bekleme yerleşim değildir`, async () => {
      const r = await coz(kaynak([sAdim(10, 15, { beklemeDk: 360 }), sAdim(30, 15)]), istek(kip));
      assert.deepEqual(r.yerlesmeyen, []);
      const y = (a: string) => r.yerlesimler.find((x) => x.anahtar === a);
      assert.equal(y('E-1|10')!.bitis, '2026-10-19T05:30:00.000Z');
      assert.equal(y('E-1|30')!.baslangic, '2026-10-19T11:30:00.000Z');
      assert.equal(r.yerlesimler.length, 2);
    });
  }
  // Bitmiş adımın beklemesi sürüyorsa (emir dilimi opBekleme, saat) ardıl kalanı bekler; kalmadıysa hemen başlar. Adım bitti: 05:00Z'de kalan 4 saat.
  for (const kip of ['sabit', 'yeni'] as const) {
    test(`${kip}: bitmiş adımın kalan beklemesi ardılı bekletir; kalan yoksa ardıl hemen başlar`, async () => {
      const bitti = { opStatus: { '1|root|1': 'tamam' } };
      const ardil = async (ek: Record<string, unknown>) => {
        const r = await coz(kaynak([sAdim(10, 15, { beklemeDk: 360 }), sAdim(30, 15)], { ...bitti, ...ek }), istek(kip, ['E-1|30']));
        assert.deepEqual(r.yerlesmeyen, []);
        return r.yerlesimler.find((x) => x.anahtar === 'E-1|30')!.baslangic;
      };
      assert.equal(await ardil({ opBekleme: { '1|root|1': 4 } }), '2026-10-19T09:00:00.000Z');
      assert.equal(await ardil({}), '2026-10-19T05:00:00.000Z');
    });
  }
  // D3: iş emrinde elle değişen bekleme (opYer.bekleme, dk; null = yok) rotadakinin yerine geçer; 360 ile '360.0000' aynıdır.
  for (const kip of ['sabit', 'yeni'] as const) {
    test(`${kip}: emirdeki bekleme rotadakinin yerine geçer; boş bekleme yok demektir; aynı değer sonucu değiştirmez`, async () => {
      const ardil = async (bekleme: unknown) => {
        const opYer = bekleme === undefined ? {} : { '1|root|1': { stationId: '10', setup: 0, cycle: 15, bekleme } };
        const r = await coz(kaynak([sAdim(10, 15, { beklemeDk: 360 }), sAdim(30, 15)], { opYer }), istek(kip));
        assert.deepEqual(r.yerlesmeyen, []);
        return r.yerlesimler.find((x) => x.anahtar === 'E-1|30')!.baslangic;
      };
      assert.equal(await ardil(undefined), '2026-10-19T11:30:00.000Z');
      assert.equal(await ardil(120), '2026-10-19T07:30:00.000Z');
      assert.equal(await ardil(null), '2026-10-19T05:30:00.000Z');
      assert.equal(await ardil('360.0000'), '2026-10-19T11:30:00.000Z');
    });
  }
});

// Rotadan denenen emir (Hızlı dene, yeni emir önizlemesi): bekleme ardıl iç adımın fasonBekleGun'üne girer, motor onu kendisi kurduğundan
// beklemeGun ayrıca döner (motora giden pay fasonBekleGun - beklemeGun). Fason ve dış kontrol adımından sonraki bekleme de sayılır.
describe('plan icAdimlar: adımdan sonraki bekleme (4366 a; saf)', () => {
  const ic = (sira: number, beklemeDk: string | null = null) => ({ sira, fason: null, kontrolDisi: null, beklemeDk });
  const fason = (sira: number, beklemeDk: string | null = null) => ({ sira, fason: { terminGun: 3 }, kontrolDisi: null, beklemeDk });
  const dis = (sira: number, beklemeDk: string | null = null) => ({ sira, fason: null, kontrolDisi: { terminGun: 2 }, beklemeDk });
  const satir = (l: Parameters<typeof icAdimlar>[0]) => icAdimlar(l, 7).map((x) => [x.a.sira, x.fasonBekleGun, x.beklemeGun]);
  test('iç adımdan sonraki bekleme yalnız ardılına geçer', () => {
    assert.deepEqual(satir([ic(1, '720'), ic(2), ic(3)]), [[1, 0, 0], [2, 0.5, 0.5], [3, 0, 0]]);
  });
  test('fasondan önce ve sonra, dış kontrolden sonra bekleme fason gününe eklenir; motora giden pay yalnız fason ve dış kontrol günü', () => {
    const l = icAdimlar([ic(1, '720'), fason(2, '1440'), dis(3, '360'), ic(4)], 7);
    assert.deepEqual(l.map((x) => [x.a.sira, x.fasonBekleGun, x.beklemeGun]), [[1, 0, 0], [4, 0.5 + 3 + 1 + 2 + 0.25, 0.5 + 1 + 0.25]]);
    assert.equal(l[1]!.fasonBekleGun - l[1]!.beklemeGun, 3 + 2);
  });
});

describe('plan icAdimlar: fason dönüşünde kontrol beklemesi (4477; saf)', () => {
  test('GKK dönüşlü (boş da GKK) fasonun kontrol günü ardıla eklenir; Yalnız adet ve hasarda eklenmez', () => {
    const f = (sira: number, donusKontrolu: string | null) => ({ sira, fason: { terminGun: 3, donusKontrolu, kontrolBeklemeGun: 2 }, kontrolDisi: null, beklemeDk: null });
    const ic = (sira: number) => ({ sira, fason: null, kontrolDisi: null, beklemeDk: null });
    const gun = (l: Parameters<typeof icAdimlar>[0]) => icAdimlar(l, 7).map((x) => [x.a.sira, x.fasonBekleGun]);
    assert.deepEqual(gun([ic(1), f(2, 'gkk'), ic(3), f(4, null), ic(5), f(6, 'adet_hasar'), ic(7)]), [[1, 0], [3, 5], [5, 5], [7, 3]]);
  });
});
