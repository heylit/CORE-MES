import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { emirRotalariniAyir } from './emir-rotasi-kurallar.ts';
import { planGirdisi } from './plan-girdisi.ts';
import { motorYukle } from './plan-motoru.ts';

// 4498 D2: 4309 alt emri (ayrı açılan parça emri) motorda çıktısını tüketen adıma montaj bağıyla bağlanır (çok katmanlı düğümdeki bağ).
// Ana emir 7: ürün 50 (OP10, OP20; OP20 kök başına 2 adet 60 tüketir). Alt emir 8: ürün 60 (OP10 3 adet 70 tüketir, OP20), 10 adet.
// Alt emir 9: ürün 70 (OP10, OP20), 30 adet; 8'in OP10'unu besler. Veriler uydurmadır.

const KAYIT = { version: 7, savedAt: 9, items: [], opdefs: [], machines: [], routes: {}, orders: [] };
const D0 = { meta: { ad: 'Ornek', baslangic: '2026-10-19' }, vardiyalar: [], calismaGunleri: {}, tatiller: [], urunler: [], malzemeler: [], tezgahlar: [], personel: [], siparisler: [] };
const calisma = (D: Record<string, unknown>): Record<string, unknown> => ({
  D, rrSavedAt: 9, dataVer: 1, down: [], ekMesai: [], locks: {}, gercek: {}, w: { famK: 0.3, mat: 'uyari', dondurma: 4 },
  param: { tampon: false, tamponZ: 0, acilPay: 0 }, kapali: [], olaylar: [], plan: null,
});
const adim = (urun: string, op: number, ins: { itemId: string; qty: number }[] = []) =>
  ({ id: `${urun}-o${String(op)}`, seq: op, opNo: op, opId: '13', stationId: '10', setup: 10, cycle: 2, alts: [], altTimes: {}, ins });
type Besleme = { ust: string; ustDugum: string; ustOpNo: number; birim: number };
type Emir = { id: string; itemId: string; qty: number; due?: string | null; status?: string; besleme?: Besleme; dugumler?: unknown[] };
const emir = (e: Emir) => ({ no: `UE-${e.id}`, start: '2026-10-19', due: e.due === undefined ? '2026-10-30' : e.due, priority: 2, note: '', status: e.status ?? 'serbest', ...e });
const ANA: Emir = { id: '7', itemId: '50', qty: 5 };
const ALT: Emir = { id: '8', itemId: '60', qty: 10, due: '2026-10-19', besleme: { ust: '7', ustDugum: '0', ustOpNo: 20, birim: 2 } };
const TORUN: Emir = { id: '9', itemId: '70', qty: 30, due: '2026-10-19', besleme: { ust: '8', ustDugum: '0', ustOpNo: 10, birim: 3 } };
const durum = (emirler: Emir[]) => ({
  stations: [{ id: '10', code: 'TOR', name: 'Torna', wcId: '1', eff: 100, opPer: 1, count: 1, aktif: true }],
  machines: [{ id: '100', code: 'T1', name: 'Torna 1', stationId: '10', status: 'aktif', aktif: true }],
  items: [
    { id: '50', code: 'MM-1', name: 'Ornek govde', type: 'mamul', unit: 'adet', stock: 0 },
    { id: '60', code: 'YM-1', name: 'Ornek mil', type: 'yari', unit: 'adet', stock: 0 },
    { id: '70', code: 'YM-2', name: 'Ornek pim', type: 'yari', unit: 'adet', stock: 0 },
  ],
  opdefs: [{ id: '13', code: 'TOR', name: 'Tornalama' }],
  routes: {
    50: { steps: [adim('50', 10), adim('50', 20, [{ itemId: '60', qty: 2 }])] },
    60: { steps: [adim('60', 10, [{ itemId: '70', qty: 3 }]), adim('60', 20)] },
    70: { steps: [adim('70', 10), adim('70', 20)] },
  },
  routeRevs: ['50', '60', '70'].map((itemId, i) => ({ id: String(i + 1), itemId, status: 'yururlukte' })),
  emirler: { orders: emirler.map(emir), opStatus: {}, opProg: {} },
});
type Siparis = { id: string; urun: string; adet: number; termin: string | null; ust?: string; ustAdim?: string; birim?: number };
type Sonuc = { st: { D: { siparisler: Siparis[] }; montaj?: Record<string, { ust: string; adim: string; birim: number; derin: number }> } };
const kur = (emirler: Emir[]): Sonuc =>
  planGirdisi({ calisma: calisma(D0), kayit: KAYIT, kaynak: { durum: durum(emirler), ek: null }, bugun: '2026-10-19' }) as unknown as Sonuc;
const sip = (r: Sonuc, id: string) => r.st.D.siparisler.find((x) => x.id === id)!;
type Derlenen = { byId: Record<string, { pr: [string, string][] }>; jobs: Record<string, { mtTermin?: number; dueB?: number }> };
const derle = (r: Sonuc) => motorYukle().compile(r.st as never) as Derlenen;
const bekler = (cx: Derlenen, op: string, onceki: string) => cx.byId[op]!.pr.some(([p]) => p === onceki);

describe('plan girdisi: ayrı açılan YM emri tüketen adıma montaj bağıyla (4498 D2)', () => {
  test('T13: alt emir tüketen adıma bağlı; termini boşalır, tüketen adımdan geri kurulur; tüketen adım alt emrin son adımını bekler', () => {
    const r = kur([ANA, ALT]);
    const s = sip(r, '8');
    assert.deepEqual([s.ust, s.ustAdim, s.birim, s.termin], ['7', '20', 2, null]);
    assert.deepEqual(r.st.montaj?.['8'], { ust: '7', adim: '20', birim: 2, derin: 1 });
    assert.equal(sip(r, '7').termin, '2026-10-30 23:59', 'ana emrin termini değişmez');
    const cx = derle(r);
    assert.ok(bekler(cx, '7.20', '8.20'), 'ana emrin OP20\'si alt emrin son adımını bekler');
    assert.equal(bekler(cx, '7.10', '8.20'), false, 'tüketmeyen adım beklemez');
    assert.ok(Number.isFinite(cx.jobs['8']!.mtTermin), 'alt emrin termini tüketen adımdan geri kurulur');
  });

  test('T14: zincir: torun alt emri besler, alt emir ana emri; derinlik 2 ve 1', () => {
    const r = kur([ANA, ALT, TORUN]);
    assert.deepEqual([sip(r, '9').ust, sip(r, '9').ustAdim, sip(r, '9').birim], ['8', '10', 3]);
    assert.deepEqual([r.st.montaj?.['9']?.derin, r.st.montaj?.['8']?.derin], [2, 1]);
    const cx = derle(r);
    assert.ok(bekler(cx, '8.10', '9.20'));
    assert.ok(bekler(cx, '7.20', '8.20'));
  });

  test('5528: iki emir de eski revizyondan: bağ emirlerin kendi rotasında kurulur, tüketen adım alt emrin kendi son adımını bekler', () => {
    const d = durum([ANA, ALT]), eski = (id: string, itemId: string, steps: unknown[]) => ({ id, itemId, status: 'eski', data: { steps } });
    // Yürürlükte ana ürünün tüketen adımı yoktur; alt ürünün eski rotası bir adım uzundur.
    const s = planGirdisi({ calisma: calisma(D0), kayit: KAYIT, bugun: '2026-10-19', kaynak: { ek: null, durum: emirRotalariniAyir({
      ...d, routes: { ...d.routes, 50: { steps: [adim('50', 10)] } },
      routeRevs: [...d.routeRevs, eski('11', '50', d.routes[50].steps), eski('12', '60', [adim('60', 10), adim('60', 20), adim('60', 30)])],
      emirler: { ...d.emirler, orders: d.emirler.orders.map((o) => ({ ...o, rev: o.id === '7' ? '11' : '12' })) },
    } as unknown as Parameters<typeof emirRotalariniAyir>[0]) } }) as unknown as Sonuc;
    assert.deepEqual([sip(s, '7').urun, sip(s, '8').urun, sip(s, '8').ust, sip(s, '8').ustAdim], ['50~11', '60~12', '7', '20']);
    assert.ok(bekler(derle(s), '7.20', '8.30'));
  });

  test('T15, T18: beslemesi olmayan emir bağsız, kendi termininde', () => {
    const r = kur([ANA, { ...ALT, besleme: undefined }]);
    assert.deepEqual([sip(r, '8').ust, sip(r, '8').termin], [undefined, '2026-10-19 23:59']);
    assert.equal(r.st.montaj, undefined);
  });

  test('T16: birim tüketenin adedi başına; ana emrin gereği birim kadar alt adet', () => {
    const r = kur([ANA, { ...ALT, besleme: { ...ALT.besleme!, birim: 0.5 } }]);
    assert.equal(sip(r, '8').birim, 0.5);
    assert.equal(r.st.montaj?.['8']?.birim, 0.5);
  });

  test('T17: bağ okunamaz: tüketen emir planda yok, op rotada yok, birim geçersiz, tüketen düğüm emirde yok -> bağ yok', () => {
    for (const besleme of [
      { ...ALT.besleme!, ust: '99' }, { ...ALT.besleme!, ustOpNo: 99 }, { ...ALT.besleme!, birim: 0 }, { ...ALT.besleme!, ustDugum: '0.4' },
    ]) {
      const s = sip(kur([ANA, { ...ALT, besleme }]), '8');
      assert.deepEqual([s.ust, s.termin], [undefined, '2026-10-19 23:59'], JSON.stringify(besleme));
    }
  });

  test('T19: ana emir adedi büyüdü (gerek alt adetten çok): tüketen adım bütün alt emri bekler', () => {
    const cx = derle(kur([{ ...ANA, qty: 50 }, ALT]));
    assert.ok(bekler(cx, '7.20', '8.20'));
  });

  test('T20, T22: alt emir bitmiş ya da iptal: bağ yok, ana emir beklemez', () => {
    const bitti = kur([ANA, { ...ALT, status: 'tamam' }]);
    assert.equal(bitti.st.montaj, undefined, 'biten alt emir beklenmez');
    assert.equal(bekler(derle(bitti), '7.20', '8.20'), false);
    const iptal = kur([ANA, { ...ALT, status: 'iptal' }]);
    assert.equal(iptal.st.montaj, undefined);
    assert.equal(iptal.st.D.siparisler.find((x) => x.id === '8')?.ust, undefined);
    const anaIptal = kur([{ ...ANA, status: 'iptal' }, ALT]);
    assert.equal(anaIptal.st.montaj, undefined, 'iptal emre bağlanılmaz');
    const anaBitti = kur([{ ...ANA, status: 'tamam' }, ALT]);
    assert.equal(anaBitti.st.montaj, undefined, 'biten emre bağlanılmaz');
  });

  // Test bakışı eksik 1: tüketen kökte kalan düğümse (ustDugum '0.1') bağ o düğüm siparişine (7-Y1) ve düğüm ürününün (60) rotasındaki
  // adıma kurulur. Düğüm rotasına yalnız orada olan OP15 eklenir: kök rotada (50) aranırsa adım bulunmaz.
  test('kökte kalan düğümün tükettiği alt emir düğüm siparişine ve düğüm rotasındaki adıma bağlanır', () => {
    const d = durum([{ ...ANA, dugumler: [{ dugum: '0.1', itemId: '60', carpan: 2, birim: 2, ust: '0', ustOpNo: 20, adimlar: [] }] } as Emir,
      { ...TORUN, besleme: { ust: '7', ustDugum: '0.1', ustOpNo: 15, birim: 3 } }]);
    d.routes[60] = { steps: [adim('60', 10), adim('60', 15, [{ itemId: '70', qty: 3 }]), adim('60', 20)] };
    const r = planGirdisi({ calisma: calisma(D0), kayit: KAYIT, kaynak: { durum: d, ek: null }, bugun: '2026-10-19' }) as unknown as Sonuc;
    const s = sip(r, '9');
    assert.equal(s.ust, '7-Y1');
    assert.equal(s.birim, 3);
    assert.deepEqual(r.st.montaj?.['9'], { ust: '7-Y1', adim: s.ustAdim, birim: 3, derin: 2 });
    const cx = derle(r);
    assert.ok(Object.keys(cx.byId).some((k) => k.startsWith('7-Y1.') && bekler(cx, k, '9.20')), 'düğümün OP15\'i alt emrin son adımını bekler');
    assert.equal(bekler(cx, '7.20', '9.20'), false, 'kök adım alt emri doğrudan beklemez');
  });

  test('Risk U3: döngülü bağ kurulmaz, motor takılmaz; emirler kendi termininde', () => {
    const r = kur([ANA, { ...ALT, besleme: { ust: '9', ustDugum: '0', ustOpNo: 10, birim: 1 } }, { ...TORUN, besleme: { ust: '8', ustDugum: '0', ustOpNo: 10, birim: 3 } }]);
    assert.equal(r.st.montaj, undefined);
    assert.deepEqual([sip(r, '8').termin, sip(r, '9').termin], ['2026-10-19 23:59', '2026-10-19 23:59']);
    derle(r);
  });
});
