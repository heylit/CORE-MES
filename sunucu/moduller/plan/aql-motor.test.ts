import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { MOTOR_AYARI_VARSAYILAN } from '#paylasilan/sozlesme/plan.ts';
import { calismayaMotorAyari } from './motor-ayari-kurallar.ts';
import { isSuresi, numuneliAdet, numuneOrani, parcaSuresi } from './kurallar.ts';
import { planGirdisi } from './plan-girdisi.ts';
import { motorYukle } from './plan-motoru.ts';

// 4367 a: AQL lot kuralı olan kalite adımında plan süresi numune başıdır (Kalite Merkezi numunesi, sunucu ek.numuneAdetleri). Akış adedi
// (adımın işlediği adet, ardılın aldığı) değişmez; koşu, devir partisi ve paralel paylar n / N oranıyla yukarı yuvarlanır. Veriler uydurmadır.
const makine = (id: string, istasyon: string) => ({ id, code: `T${id}`, name: `Tezgah ${id}`, stationId: istasyon, status: 'aktif', aktif: true });
const istasyon = (id: string) => ({ id, code: `S${id}`, name: `Istasyon ${id}`, wcId: '1', eff: 100, opPer: 1, count: 1, aktif: true });
const adim = (seq: number, stationId: string | null, ek: Record<string, unknown> = {}) => ({
  id: `50-o${String(seq)}`, seq, opNo: seq, opId: '13', stationId, setup: 0, cycle: 6, alts: [], altTimes: {}, ins: [], split: 'tek', minLot: 0, ...ek,
});
type Numune = Record<string, { n: unknown; N: number; siddet?: string } | undefined> | null;
type Ayar = { adet: number; adim10?: Record<string, unknown>; numune?: Numune; w?: Record<string, unknown>; elleBol?: Record<string, { adet: number; m: string }[]>; calisan?: unknown[] };
const girdi = (a: Ayar) => {
  const steps = [adim(10, '10', a.adim10), adim(20, '30')];
  const ROTA = {
    items: [{ id: '50', code: 'MM-1', name: 'Ornek govde', type: 'mamul', unit: 'ad', stock: 0 }],
    routes: { 50: { base: null, steps } },
    routeRevs: [{ id: '7', itemId: '50', no: 'A', status: 'yururlukte', surum: 1, note: '', created: 0, approvedAt: null, data: { base: null, steps: [] } }],
  };
  const kayit = {
    version: 7, savedAt: 9, items: ROTA.items, opdefs: [{ id: '13', name: 'Final kontrol' }], machines: [], routes: ROTA.routes,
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
    ek: {
      takvim: { hafta: { 1: { 1: ['3'], 2: ['3'], 3: ['3'], 4: ['3'], 5: ['3'] } }, kisiVardiyasi: {} }, makineNotu: null, kisiGorevi: null, insanliIstasyonlar: [], ekipUyeleri: {},
      ...(a.numune === undefined ? {} : { numuneAdetleri: a.numune }),
    },
  };
  const calisma = {
    surum: 2, D: { meta: { ad: 'Ornek', baslangic: '2026-10-19' }, vardiyalar: [], calismaGunleri: {}, tatiller: [], urunler: [], malzemeler: [], tezgahlar: [], personel: [], siparisler: [], ayarlar: {} },
    rrSavedAt: 5, dataVer: 1, kisitSurum: 2, down: [], ekMesai: [], locks: {}, gercek: {}, ...(a.elleBol ? { elleBol: a.elleBol } : {}), w: { famK: 0.3, mat: 'sert', dondurma: 4, rule: 'edd', ...a.w },
    param: { tampon: false, tamponZ: 0, acilPay: 0 }, kapali: ['personel'], olaylar: [], plan: null,
  };
  const g = planGirdisi({ calisma: calismayaMotorAyari(calisma, MOTOR_AYARI_VARSAYILAN), kayit, kaynak, bugun: '2026-10-19' });
  assert.ok(g);
  return g;
};
type Aday = { m: string; run: number; tbRun: number };
type Islem = { id: string; adet: number; sureOrani?: number; c: Aday[] };
const derle = (a: Ayar) => {
  const m = motorYukle();
  const st = girdi(a).st;
  const cx = m.compile(m.stHazirla(st)) as { ops: Islem[] };
  return { m, st, cx, op: (id: string) => cx.ops.find((o) => o.id === id)! };
};
// Saat, üç haneye yuvarlanmış; verim 1, sapma 1, arıza payı yok. Birim süre 6 dk: 10 parça 1 saat.
const saat = (x: number) => Math.round(x * 1000) / 1000;
const kosu = (o: Islem) => [...new Set(o.c.map((c) => saat(c.run)))];
const NORMAL = { 'E-1|10': { n: 50, N: 500, siddet: 'normal' } };

describe('plan: AQL kurallı kalite adımında süre numune başına (4367 a)', () => {
  test('500 adet, normal 50 numune: koşu 5 saat (kuralsız 50 saat); akış adedi 500 kalır, ardıl adım değişmez', () => {
    const { op } = derle({ adet: 500, numune: NORMAL });
    assert.deepEqual(kosu(op('O1.10')), [5]);
    assert.equal(op('O1.10').adet, 500);
    assert.equal(op('O1.10').sureOrani, 0.1);
    assert.deepEqual(kosu(op('O1.20')), [50]);
    const kuralsiz = derle({ adet: 500 });
    assert.deepEqual(kosu(kuralsiz.op('O1.10')), [50]);
    assert.equal(kuralsiz.op('O1.10').sureOrani, undefined);
  });

  test('sıkılaştırılmış 80 numune 8 saat; durdurulmuş (n = N) bugünkü 50 saat', () => {
    assert.deepEqual(kosu(derle({ adet: 500, numune: { 'E-1|10': { n: 80, N: 500, siddet: 'siki' } } }).op('O1.10')), [8]);
    assert.deepEqual(kosu(derle({ adet: 500, numune: { 'E-1|10': { n: 500, N: 500, siddet: 'durduruldu' } } }).op('O1.10')), [50]);
  });

  test('boş ya da bozuk numune girdisi (null, N 0, sayı değil) hesabı değiştirmez', () => {
    for (const numune of [null, {}, { 'E-1|10': { n: 50, N: 0 } }, { 'E-1|10': { n: Number.NaN, N: 500 } }, { 'E-1|10': { n: '50', N: 500 } }, { 'E-9|10': { n: 1, N: 500 } }]) {
      assert.deepEqual(kosu(derle({ adet: 500, numune }).op('O1.10')), [50], JSON.stringify(numune));
    }
  });

  test('devir partisi orana yukarı yuvarlanır: 100 adetlik devir, oran 0,1 -> 10 parçalık süre (1 saat)', () => {
    const { op } = derle({ adet: 500, numune: NORMAL, adim10: { dep: 'ortulu', depQty: 100 } });
    assert.deepEqual([...new Set(op('O1.10').c.map((c) => saat(c.tbRun)))], [1]);
  });

  test('paralel bölmede her pay kendi adedinin numunesini taşır (500 -> 167/167/166, her pay 17 parça)', () => {
    const { cx } = derle({ adet: 500, numune: NORMAL, adim10: { split: 'bol' } });
    const paylar = cx.ops.filter((o) => o.id.startsWith('O1.10')).sort((x, y) => x.id.localeCompare(y.id));
    assert.deepEqual([...paylar.map((o) => o.adet)], [167, 167, 166]);
    for (const p of paylar) assert.deepEqual(kosu(p), [1.7], p.id);
  });

  test('plan: kalite adımı 5 saat yer tutar, ardıl onun bitişinden sonra başlar', () => {
    const { m, st } = derle({ adet: 500, numune: NORMAL });
    const p = m.schedule(st, 'yeni', null) as { ops: Record<string, { S: number; Su: number; C: number }> };
    const o = p.ops['O1.10']!;
    assert.equal(saat(o.C - o.Su), 5);
    assert.ok(p.ops['O1.20']!.S >= o.C - 1e-9);
  });

  // Geri planlama emrin en geç başlamasını kritik yoldan kurar; kalite adımı orada da numune süresiyle sayılır (kuralsızda 45 saat daha erken).
  test('geri planlamada kalite adımı numune süresiyle: koşu 5 saat, emrin en geç başlaması kuralsıza göre daha geç', () => {
    const geri = (numune?: Numune) => derle({ adet: 500, w: { yon: 'geri' }, ...(numune === undefined ? {} : { numune }) });
    const k = geri(NORMAL), s = geri();
    assert.deepEqual(kosu(k.op('O1.10')), [5]);
    const enGec = (x: ReturnType<typeof geri>) => (x.cx as unknown as { jobs: Record<string, { enGec: number | null }> }).jobs['O1']!.enGec;
    assert.ok(enGec(k) !== null && enGec(s) !== null && enGec(k)! > enGec(s)!, `${String(enGec(k))} > ${String(enGec(s))}`);
    const { m, st } = k;
    const p = m.schedule(st, 'yeni', null) as { ops: Record<string, { Su: number; C: number }> };
    assert.equal(saat(p.ops['O1.10']!.C - p.ops['O1.10']!.Su), 5);
  });

  // Elle bölünmüş başlamış adımın sayılmış ikinci payı (3681): kalan 23 adet, oran 0,1 -> 3 numune (0,3 saat); kuralsız 2,3 saat.
  test('elle bölünmüş başlamış adımda sayılmış payın kalanı numune başına', () => {
    const BAS = '2026-10-19T05:00:00.000Z';
    const bitis = (numune?: Numune) => {
      const { m, st } = derle({
        adet: 50, ...(numune === undefined ? {} : { numune }), elleBol: { 'O1.10': [{ adet: 25, m: '100' }, { adet: 25, m: '101' }] },
        calisan: [{ anahtar: 'E-1|10', makineId: '100', baslangic: BAS, sayimAni: BAS, kalanVerimliDk: 30, saglam: 2, adet: 50,
          paylar: [{ makineId: '100', sayilan: 0 }, { makineId: '101', sayilan: 2 }] }],
      });
      const p = m.schedule(st, 'yeni', null) as { ops: Record<string, { C: number }> };
      return p.ops['O1.10~2']!.C;
    };
    assert.equal(saat(bitis() - bitis({ 'E-1|10': { n: 5, N: 50 } })), 2);
  });

  test('girdi: numune işlem kimliğine yazılır (bilinmeyen alan ve bozuk sayı yazılmaz); okunamayan (null) alan yazılmaz', () => {
    const D = (n: Numune) => (girdi({ adet: 500, numune: n }).st.D as { opNumune?: unknown }).opNumune;
    assert.deepEqual(D({ 'E-1|10': { n: 50, N: 500, siddet: 'Normal', seviye: 'II', mj: '1.0', fazla: 1 } as never }), { 'O1.10': { n: 50, N: 500, siddet: 'Normal', seviye: 'II', mj: '1.0' } });
    assert.deepEqual(D({ 'E-1|10': { n: '50', N: 500 } }), {});
    // 4367 D5: kuralın kaynağı (op ya da müşteri) Kokpit'e geçer.
    assert.deepEqual(D({ 'E-1|10': { n: 80, N: 500, kaynak: 'musteri' } as never }), { 'O1.10': { n: 80, N: 500, kaynak: 'musteri' } });
    assert.equal(D(null), undefined);
  });

  test('sunucu planının kuralı motorla aynı (numuneOrani, numuneliAdet, isSuresi)', () => {
    assert.deepEqual([numuneOrani(50, 500), numuneOrani(80, 500), numuneOrani(5, 5), numuneOrani(1, 0), numuneOrani(9, 3)], [0.1, 0.16, 1, undefined, 1]);
    assert.deepEqual([numuneliAdet(500, 0.1), numuneliAdet(167, 0.1), numuneliAdet(500, undefined), numuneliAdet(0, 0.1), numuneliAdet(3, 2 / 3)], [50, 17, 500, 0, 2]);
    assert.equal(isSuresi(20, 1.8, numuneliAdet(500, 0.1)), 20 + 90);
    // Bölünmüş parça ve devir partisi aynı yardımcıdan: 250 adetlik parça 25 numune; ayarsız devir partisi; oransız adım doğrusal.
    const adim = { ayarSuresiDk: '20', birimSureDk: '0.2', numuneOrani: 0.1 };
    assert.deepEqual([parcaSuresi(adim, 250), parcaSuresi(adim, 100, false), parcaSuresi({ ...adim, numuneOrani: undefined }, 250), parcaSuresi({ ...adim, birimSureDk: null }, 250)], [25, 2, 70, null]);
  });
});
