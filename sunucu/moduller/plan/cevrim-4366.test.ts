import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { MOTOR_AYARI_VARSAYILAN } from '#paylasilan/sozlesme/plan.ts';
import { calismayaMotorAyari } from './motor-ayari-kurallar.ts';
import { isSuresi, sureAdedi } from './kurallar.ts';
import { planGirdisi } from './plan-girdisi.ts';
import { motorYukle } from './plan-motoru.ts';

// 4366 a: rotada çevrimde parça k > 1 olan adımda plan süreyi çevrim başına sayar: adet k'nın katına yukarı yuvarlanır (30 adet, 100'lük
// fırın: bir çevrim; 10 adet, 4'lü bağlama: 3 çevrim). Koşu, devir partisi ve paralel paylar aynı kuraldan geçer (Risk k6). Veriler uydurmadır.
const makine = (id: string, istasyon: string) => ({ id, code: `T${id}`, name: `Tezgah ${id}`, stationId: istasyon, status: 'aktif', aktif: true });
const istasyon = (id: string) => ({ id, code: `S${id}`, name: `Istasyon ${id}`, wcId: '1', eff: 100, opPer: 1, count: 1, aktif: true });
const adim = (seq: number, stationId: string | null, ek: Record<string, unknown> = {}) => ({
  id: `50-o${String(seq)}`, seq, opNo: seq, opId: '13', stationId, setup: 0, cycle: 30, alts: [], altTimes: {}, ins: [], split: 'tek', minLot: 0, ...ek,
});
type Ayar = { adet: number; adim10?: Record<string, unknown>; adim20?: Record<string, unknown>; elleBol?: Record<string, { adet: number; m: string }[]>; calisan?: unknown[] };
const girdi = (a: Ayar) => {
  const steps = [adim(10, '10', a.adim10), adim(20, '30', a.adim20)];
  const ROTA = {
    items: [{ id: '50', code: 'MM-1', name: 'Ornek govde', type: 'mamul', unit: 'ad', stock: 0 }],
    routes: { 50: { base: null, steps } },
    routeRevs: [{ id: '7', itemId: '50', no: 'A', status: 'yururlukte', surum: 1, note: '', created: 0, approvedAt: null, data: { base: null, steps: [] } }],
  };
  const kayit = {
    version: 7, savedAt: 9, items: ROTA.items, opdefs: [{ id: '13', name: 'Isil islem' }], machines: [], routes: ROTA.routes,
    orders: [{ id: 'O1', no: 'E-1', itemId: '50', qty: a.adet, start: '2026-10-19', due: '2026-11-20', priority: 1, status: 'serbest' }],
  };
  const kaynak = {
    durum: {
      ...ROTA,
      wcs: [{ id: '1', code: 'IM-1', name: 'Atolye', week: null, aktif: true }],
      stations: [istasyon('10'), istasyon('30')],
      machines: [makine('100', '10'), makine('101', '10'), makine('102', '10'), makine('300', '30')],
      people: [], calisanAdimlar: a.calisan ?? [],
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
type Aday = { m: string; run: number; tbRun: number; cyc: number };
type Islem = { id: string; adet: number; cevrimde?: number; c: Aday[] };
const derle = (a: Ayar) => {
  const m = motorYukle();
  const st = girdi(a).st;
  const cx = m.compile(m.stHazirla(st)) as { ops: Islem[] };
  return { m, st, cx, op: (id: string) => cx.ops.find((o) => o.id === id)! };
};
// Adayların koşusu saat; verim 1, sapma 1, arıza payı yok.
const kosu = (o: Islem) => [...new Set(o.c.map((c) => Math.round(c.run * 1000) / 1000))];

describe('plan: çevrimde parça ile süre çevrim başına (4366 a)', () => {
  test('30 adet, 100\'lük çevrim (parça başı 4,8 dk = 480 dk çevrim): bir çevrim, 8 saat; 130 adet iki çevrim, 16 saat', () => {
    assert.deepEqual(kosu(derle({ adet: 30, adim10: { cycle: 4.8, cevrimdeParca: 100 } }).op('O1.10')), [8]);
    assert.deepEqual(kosu(derle({ adet: 130, adim10: { cycle: 4.8, cevrimdeParca: 100 } }).op('O1.10')), [16]);
    assert.deepEqual(kosu(derle({ adet: 100, adim10: { cycle: 4.8, cevrimdeParca: 100 } }).op('O1.10')), [8], 'tam çevrim yuvarlanmaz');
  });

  test('10 adet 4\'lü bağlamada 3 çevrim (12 parçalık süre); çevrimde parça yoksa ya da 1 ise bugünkü doğrusal hesap', () => {
    assert.deepEqual(kosu(derle({ adet: 10, adim10: { cevrimdeParca: 4 } }).op('O1.10')), [6]);
    assert.deepEqual(kosu(derle({ adet: 10, adim10: { cevrimdeParca: 1 } }).op('O1.10')), [5]);
    assert.deepEqual(kosu(derle({ adet: 10 }).op('O1.10')), [5]);
    assert.equal(derle({ adet: 10 }).op('O1.10').cevrimde, undefined);
    assert.deepEqual(kosu(derle({ adet: 10, adim10: { cevrimdeParca: 4 } }).op('O1.20')), [5], 'ardıl adım kendi çevrimiyle');
  });

  test('devir partisi (akışlı ardıl) çevrimin katına yuvarlanır: 3 adetlik devir, 4\'lü çevrim -> 4 parçalık süre', () => {
    const { op } = derle({ adet: 10, adim10: { cevrimdeParca: 4, dep: 'ortulu', depQty: 3 } });
    assert.deepEqual([...new Set(op('O1.10').c.map((c) => c.tbRun))], [2]);
  });

  test('paralel bölmede her pay kendi adedini çevrim katına yuvarlar (9 adet, 3 pay x 3 -> her pay 4 parça)', () => {
    const { cx } = derle({ adet: 9, adim10: { cevrimdeParca: 4, split: 'bol' } });
    const paylar = cx.ops.filter((o) => o.id.startsWith('O1.10')).sort((x, y) => x.id.localeCompare(y.id));
    assert.deepEqual([...paylar.map((o) => o.adet)], [3, 3, 3]);
    for (const p of paylar) assert.deepEqual(kosu(p), [2], p.id);
  });

  test('plan: 6 adet, 4\'lü çevrim, 30 dk -> 8 parçalık süre (4 saat), ardıl adımın bitişinden sonra başlar', () => {
    const { m, st } = derle({ adet: 6, adim10: { cevrimdeParca: 4 } });
    const p = m.schedule(st, 'yeni', null) as { ops: Record<string, { S: number; Su: number; C: number }> };
    const o = p.ops['O1.10']!;
    assert.equal(Math.round((o.C - o.Su) * 1000) / 1000, 4);
    assert.ok(p.ops['O1.20']!.S >= o.C - 1e-9);
  });

  // Akışlı ardıl (devir 1 adet) öncülün ilk partisini bekler: ilk parti bir çevrimdir (4 parça x 30 dk = 2 saat; doğrusal 30 dk).
  test('öncülün ilk partisi (akışlı ardılın beklediği) çevrimin katına yuvarlanır: ardıl 1,5 saat daha geç başlar', () => {
    const plan = (k: number) => {
      const { m, st } = derle({ adet: 8, adim10: { cevrimdeParca: k }, adim20: { dep: 'ortulu', depQty: 1 } });
      return m.schedule(st, 'yeni', null) as { ops: Record<string, { S: number; Su: number }> };
    };
    const ilk = (p: ReturnType<typeof plan>) => Math.round((p.ops['O1.20']!.S - p.ops['O1.10']!.Su) * 1000) / 1000;
    assert.deepEqual([ilk(plan(4)), ilk(plan(1))], [2, 0.5]);
  });

  // Elle bölünmüş başlamış adımın sayılmış ikinci payı (3681): kalan 3 adet bir çevrime (4 parça, 2 saat) yuvarlanır; doğrusal 1,5 saat.
  test('elle bölünmüş adımda sayılmış payın kalanı çevrim başına', () => {
    const BAS = '2026-10-19T05:00:00.000Z';
    const bitis = (k: number) => {
      const { m, st } = derle({
        adet: 10, adim10: { cevrimdeParca: k }, elleBol: { 'O1.10': [{ adet: 5, m: '100' }, { adet: 5, m: '101' }] },
        calisan: [{ anahtar: 'E-1|10', makineId: '100', baslangic: BAS, sayimAni: BAS, kalanVerimliDk: 300, saglam: 4, adet: 10,
          paylar: [{ makineId: '100', sayilan: 2 }, { makineId: '101', sayilan: 2 }] }],
      });
      const p = m.schedule(st, 'yeni', null) as { ops: Record<string, { C: number }> };
      return p.ops['O1.10~2']!.C;
    };
    assert.equal(Math.round((bitis(4) - bitis(1)) * 1000) / 1000, 0.5);
  });

  test('fason adımda çevrimde parça motora gitmez (tezgâh çevrimi yok)', () => {
    const g = girdi({ adet: 6, adim20: { stationId: null, fasonId: '900', fason: true, terminGun: 2, cevrimdeParca: 4 } });
    const u = (g.st.D as { urunler: { rota: { k: string; cevrimde?: number }[] }[] }).urunler[0]!;
    assert.deepEqual([...u.rota.map((r) => r.cevrimde)], [undefined, undefined]);
  });

  test('sunucu planının süre kuralı motorla aynı (sureAdedi, isSuresi)', () => {
    assert.deepEqual([sureAdedi(30, 100), sureAdedi(130, 100), sureAdedi(10, 4), sureAdedi(10, 1), sureAdedi(10, null), sureAdedi(0, 4)], [100, 200, 12, 10, 10, 0]);
    assert.equal(isSuresi(15, 4.8, 30, 100), 15 + 480);
    assert.equal(isSuresi(15, 2, 10), 35);
    assert.equal(isSuresi(null, null, 10, 4), null);
  });
});
