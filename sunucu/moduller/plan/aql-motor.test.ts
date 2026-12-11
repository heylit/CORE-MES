import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { MOTOR_AYARI_VARSAYILAN } from '#paylasilan/sozlesme/plan.ts';
import { calismayaMotorAyari } from './motor-ayari-kurallar.ts';
import { isSuresi, numuneliAdet, parcaSuresi, planNumunesi } from './kurallar.ts';
import { planGirdisi } from './plan-girdisi.ts';
import { motorYukle } from './plan-motoru.ts';

// 4367 a: AQL lot kuralı olan kalite adımında plan süresi numune başıdır (Kalite Merkezi numunesi, sunucu ek.numuneAdetleri). Akış adedi
// (adımın işlediği adet, ardılın aldığı) değişmez; koşu, devir partisi ve paralel paylar n / N oranıyla yukarı yuvarlanır. Veriler uydurmadır.
const makine = (id: string, istasyon: string) => ({ id, code: `T${id}`, name: `Tezgah ${id}`, stationId: istasyon, status: 'aktif', aktif: true });
const istasyon = (id: string) => ({ id, code: `S${id}`, name: `Istasyon ${id}`, wcId: '1', eff: 100, opPer: 1, count: 1, aktif: true });
const adim = (seq: number, stationId: string | null, ek: Record<string, unknown> = {}) => ({
  id: `50-o${String(seq)}`, seq, opNo: seq, opId: '13', stationId, setup: 0, cycle: 6, alts: [], altTimes: {}, ins: [], split: 'tek', minLot: 0, ...ek,
});
type Numune = Record<string, { n: unknown; N: number; siddet?: string; basamaklar?: unknown } | undefined> | null;
type Ayar = { adet: number; adim10?: Record<string, unknown>; adim20?: Record<string, unknown>; numune?: Numune; w?: Record<string, unknown>; elleBol?: Record<string, { adet: number; m: string }[]>; calisan?: unknown[] };
const girdi = (a: Ayar) => {
  const steps = [adim(10, '10', a.adim10), adim(20, '30', a.adim20)];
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
type Islem = { id: string; adet: number; numune?: unknown; pr: [string, string][]; c: Aday[] };
const derle = (a: Ayar) => {
  const m = motorYukle();
  const st = girdi(a).st;
  const cx = m.compile(m.stHazirla(st)) as { ops: Islem[] };
  return { m, st, cx, op: (id: string) => cx.ops.find((o) => o.id === id)! };
};
// Saat, üç haneye yuvarlanmış; verim 1, sapma 1, arıza payı yok. Birim süre 6 dk: 10 parça 1 saat.
const saat = (x: number) => Math.round(x * 1000) / 1000;
// Motor ayrı bağlamda yüklenir; nesneler yapıca karşılaştırılır.
const yalin = (x: unknown): unknown => JSON.parse(JSON.stringify(x)) as unknown;
const kosu = (o: Islem) => [...new Set(o.c.map((c) => saat(c.run)))];
const NORMAL = { 'E-1|10': { n: 50, N: 500, siddet: 'normal' } };

describe('plan: AQL kurallı kalite adımında süre numune başına (4367 a)', () => {
  test('500 adet, normal 50 numune: koşu 5 saat (kuralsız 50 saat); akış adedi 500 kalır, ardıl adım değişmez', () => {
    const { op } = derle({ adet: 500, numune: NORMAL });
    assert.deepEqual(kosu(op('O1.10')), [5]);
    assert.equal(op('O1.10').adet, 500);
    assert.deepEqual(yalin(op('O1.10').numune), { n: 50, N: 500 });
    assert.deepEqual(kosu(op('O1.20')), [50]);
    const kuralsiz = derle({ adet: 500 });
    assert.deepEqual(kosu(kuralsiz.op('O1.10')), [50]);
    assert.equal(kuralsiz.op('O1.10').numune, undefined);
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

  test('basamaksız girdide paralel pay oranla sayılır (500 -> 167/167/166, her pay 17 parça)', () => {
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

  // Elle bölünmüş başlamış adımın sayılmış ikinci payı (3681): pay 25 adet, payın numunesi 3 (oran 0,1, basamaksız), 2'si sayılmış ->
  // kalan 1 numune (0,1 saat); kuralsız 23 adet 2,3 saat. 4376 a: kalan payın numunesi eksi sayılandır.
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
    assert.equal(saat(bitis() - bitis({ 'E-1|10': { n: 5, N: 50 } })), 2.2);
  });

  test('girdi: numune işlem kimliğine yazılır (bilinmeyen alan ve bozuk sayı yazılmaz); okunamayan (null) alan yazılmaz', () => {
    const D = (n: Numune) => (girdi({ adet: 500, numune: n }).st.D as { opNumune?: unknown }).opNumune;
    assert.deepEqual(D({ 'E-1|10': { n: 50, N: 500, siddet: 'Normal', seviye: 'II', mj: '1.0', fazla: 1 } as never }), { 'O1.10': { n: 50, N: 500, siddet: 'Normal', seviye: 'II', mj: '1.0' } });
    assert.deepEqual(D({ 'E-1|10': { n: '50', N: 500 } }), {});
    // 4367 D5: kuralın kaynağı (op ya da müşteri) Kokpit'e geçer.
    assert.deepEqual(D({ 'E-1|10': { n: 80, N: 500, kaynak: 'musteri' } as never }), { 'O1.10': { n: 80, N: 500, kaynak: 'musteri' } });
    // 4376 a: basamaklar geçer; sırasız ya da bozuk liste düşer (motor oranla sayar).
    assert.deepEqual(D({ 'E-1|10': { n: 50, N: 500, basamaklar: [[0, null], [6, 5], [151, 50]] } }), { 'O1.10': { n: 50, N: 500, basamaklar: [[0, null], [6, 5], [151, 50]] } });
    for (const basamaklar of [[[6, 5], [0, null]], [[0, '5']], [[0]], 'x', []]) assert.deepEqual(D({ 'E-1|10': { n: 50, N: 500, basamaklar } }), { 'O1.10': { n: 50, N: 500 } }, JSON.stringify(basamaklar));
    assert.equal(D(null), undefined);
  });

  test('sunucu planının kuralı motorla aynı (planNumunesi, numuneliAdet, isSuresi)', () => {
    assert.deepEqual([planNumunesi(50, 500), planNumunesi(9, 3), planNumunesi(1, 0), planNumunesi(Number.NaN, 5)], [{ n: 50, N: 500 }, { n: 3, N: 3 }, undefined, undefined]);
    const oranli = planNumunesi(50, 500)!;
    assert.deepEqual([numuneliAdet(500, oranli), numuneliAdet(167, oranli), numuneliAdet(500, undefined), numuneliAdet(0, oranli)], [50, 17, 500, 0]);
    assert.equal(isSuresi(20, 1.8, numuneliAdet(500, oranli)), 20 + 90);
    // 4376 a: lot olan adet (adımın tamamı ya da payı) basamaktan, parti oranla; null basamak lot adedidir, numune adedi aşmaz.
    const tablo = planNumunesi(50, 500, BASAMAK)!;
    assert.deepEqual([250, 167, 150, 100, 13, 5, 1].map((x) => numuneliAdet(x, tablo)), [50, 50, 20, 20, 5, 5, 1]);
    // Basamağın en az adedi o basamaktadır (kod harfi sınırı): 151 -> 50, 51 -> 20, 14 -> 13, 6 -> 5; bir eksiği önceki basamakta.
    assert.deepEqual([151, 150, 51, 50, 14, 13, 6].map((x) => numuneliAdet(x, tablo)), [50, 20, 20, 13, 13, 5, 5]);
    assert.deepEqual([numuneliAdet(250, tablo, true), numuneliAdet(500, tablo), numuneliAdet(500, tablo, true)], [25, 50, 50]);
    // Bölünmüş parça lot, devir partisi parti: 250 adetlik parça 50 numune; ayarsız 100'lük devir partisi 10; numunesiz adım doğrusal.
    const adim = { ayarSuresiDk: '20', birimSureDk: '0.2', numune: tablo };
    assert.deepEqual([parcaSuresi(adim, 250), parcaSuresi(adim, 100, false, true), parcaSuresi({ ...adim, numune: undefined }, 250), parcaSuresi({ ...adim, birimSureDk: null }, 250)], [30, 2, 70, null]);
  });
});

// 4376 a: Kalite Merkezi'nin basamakları (seviye II, majör 1.0, minör 2.5, normal; kalite-merkezi/numune-basamaklari.test.ts ile aynı).
const BASAMAK: [number, number | null][] = [[0, null], [6, 5], [14, 13], [51, 20], [151, 50]];
const TABLO = { 'E-1|10': { n: 50, N: 500, basamaklar: BASAMAK } };
describe('plan: AQL pay başına tablodan, akışlı ardıl lot kararını bekler (4376 a)', () => {
  test('ikiye bölünen 500 adetlik adımda her 250 adetlik pay terminal gibi 50 numune (oranla 25 olurdu)', () => {
    const { cx } = derle({ adet: 500, numune: TABLO, elleBol: { 'O1.10': [{ adet: 250, m: '100' }, { adet: 250, m: '101' }] } });
    const paylar = cx.ops.filter((o) => o.id.startsWith('O1.10')).sort((x, y) => x.id.localeCompare(y.id));
    assert.deepEqual([...paylar.map((o) => o.adet)], [250, 250]);
    for (const p of paylar) assert.deepEqual(kosu(p), [5], p.id);
  });

  // Test bakışı: pay adedi basamağın en az adedine eşitken o basamak (151 -> 50); %100 basamaktaki pay lot adedi kadar (5 -> 5).
  test('basamak sınırındaki pay o basamağın numunesini, %100 basamaktaki pay kendi adedini alır (151 / 344 / 5 -> 5 / 5 / 0,5 saat)', () => {
    const { cx } = derle({ adet: 500, numune: TABLO, elleBol: { 'O1.10': [{ adet: 151, m: '100' }, { adet: 344, m: '101' }, { adet: 5, m: '102' }] } });
    const paylar = cx.ops.filter((o) => o.id.startsWith('O1.10')).sort((x, y) => x.id.localeCompare(y.id));
    assert.deepEqual([...paylar.map((o) => o.adet)], [151, 344, 5]);
    assert.deepEqual(yalin(paylar.map((p) => kosu(p))), [[5], [5], [0.5]]);
  });

  test('bölünmeyen adım adımın numunesini kullanır (500 -> 50, 5 saat); devir partisi oranla kalır', () => {
    const { op } = derle({ adet: 500, numune: TABLO, adim10: { dep: 'ortulu', depQty: 100 } });
    assert.deepEqual(kosu(op('O1.10')), [5]);
    assert.deepEqual([...new Set(op('O1.10').c.map((c) => saat(c.tbRun)))], [1]);
  });

  test('akışlı ardıl AQL adımının bitişini bekler; kuralsız adımda akışlı kalır', () => {
    const bag = (numune?: Numune) => derle({ adet: 500, adim20: { dep: 'ortulu', depQty: 50 }, ...(numune === undefined ? {} : { numune }) }).op('O1.20').pr;
    assert.deepEqual(yalin(bag(TABLO)), [['O1.10', 'b']]);
    assert.deepEqual(yalin(bag()), [['O1.10', 'o']]);
    const { m, st } = derle({ adet: 500, numune: TABLO, adim20: { dep: 'ortulu', depQty: 50 } });
    const p = m.schedule(st, 'yeni', null) as { ops: Record<string, { S: number; C: number }> };
    assert.ok(p.ops['O1.20']!.S >= p.ops['O1.10']!.C - 1e-9, `${String(p.ops['O1.20']!.S)} >= ${String(p.ops['O1.10']!.C)}`);
  });

  // Kokpit'in örtüşmesi (kancalar.js ortusUygula, D.ortusAcik) örtüşebilir bağı akışlıya çevirir; AQL adımının ardılında çevirmez.
  test('örtüşme açık iş emrinde de AQL adımının ardılı bekleyen kalır; kuralsız adımda örtüşmeye çevrilir', () => {
    const m = motorYukle();
    const GUN = ['pzt', 'sal', 'car', 'per', 'cum', 'cmt', 'paz'];
    const adim2 = (k: string, ek: Record<string, unknown> = {}) => ({ k, ad: `OP ${k}`, tezgahlar: [{ id: 'T1', cevrim: 60, ayar: 0 }], bag: [], aile: '', ...ek });
    const bag = (opNumune?: Record<string, unknown>) => {
      const D = {
        meta: { baslangic: '2026-01-05' }, ayarlar: {}, vardiyalar: [{ id: 'V1', bas: '08:00', bit: '16:00' }],
        calismaGunleri: Object.fromEntries(GUN.map((g, i) => [g, i < 5 ? ['V1'] : []])), tatiller: [], tezgahlar: [{ id: 'T1', grup: 'G' }],
        personel: [{ id: 'P1', vardiya: 'V1', gruplar: ['G'], ayar: true }], malzemeler: [],
        urunler: [{ id: 'U', rota: [adim2('10'), adim2('20', { ortusebilir: true, bag: [['10', 'b']] })] }], siparisler: [{ id: 'S1', urun: 'U', adet: 8, termin: null }],
        ortusAcik: { S1: 1 }, ...(opNumune ? { opNumune } : {}),
      };
      const st = m.stHazirla({ D, now: 8, down: [], ekMesai: [], eksik: [], locks: {}, pref: {}, boost: {}, gercek: {}, sapma: {}, saGecik: {}, ogren: {}, w: { ...(m as unknown as { W0: object }).W0, tampon: false } });
      return yalin((m.compile(st) as { ops: Islem[] }).ops.find((o) => o.id === 'S1.20')!.pr);
    };
    assert.deepEqual(bag(), [['S1.10', 'o']]);
    assert.deepEqual(bag({ 'S1.10': { n: 5, N: 8 } }), [['S1.10', 'b']]);
  });
});
