import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { degerlendirmeSonucu, type DegerlendirmeIstegi } from '#paylasilan/sozlesme/planlama.ts';
import { degerlendirmeYap } from './degerlendirme.ts';
import { planGirdisi } from './plan-girdisi.ts';
import { motorYukle } from './plan-motoru.ts';

// 5195 (S2): işe verilmiş malzeme beklenmez ve başka işin malzemesini azaltmaz; yarısı verilen iş yalnız kalanı bekler. Veriler uydurmadır.
// Eksen: 19.10 00:00 = 0 saat; tezgâhlar her gün 08:00-16:00, adet başına 30 dk. Her iş kendi tezgâhında, parça başına 1 kg ham.
interface Kalan { kod: string; dugum: string | null; opNo: number; kalan: number }
interface Is { id: string; adet: number; tezgah: string; oncelik?: number; adimlar?: { kod: string; miktar: number }[][]; durum?: Record<number, string>; alt?: number; kol?: { n: number; m: number }; ust?: string }
interface Girdi { isler: Is[]; stok?: Record<string, number>; siparisler?: unknown[]; terminler?: unknown[]; kalan?: Record<string, Kalan[]>; kapali?: string[]; elleBol?: Record<string, { adet: number; m: string }[]> }
const HAM = ['H1', 'H2'];
// 26.10 08:00: siparişin geldiği an.
const GELIS = 7 * 24 + 8;
const siparis = (kod: string, miktar: number, tarih: string | null) => ({ kod, miktar, tarih, siparisNo: 'ORN-SA-1', satir: 1, tedarikci: 'ORN-Tedarikci' });
const kalan = (n: number, opNo = 10, kod = 'H1', dugum: string | null = null): Kalan => ({ kod, dugum, opNo, kalan: n });

const AN = Date.parse('2026-10-19T05:00:00Z');
interface Op { S: number; C: number; m: string }
interface Sonuc { ops: Record<string, Op>; mal: Record<string, { kod: string; need: number; stok: number; eksik: number; pay: { tur: string; q: number }[] }[]>; warn: { t: string }[]; J: Record<string, unknown>; dataVer: number }
function girdi(g: Girdi, kayitliPlan: unknown = null) {
  const isler = g.isler.map((x) => ({ adimlar: [[{ kod: 'H1', miktar: 1 }]], durum: {}, oncelik: 2, ...x }));
  const tezgahlar = [...new Set(isler.flatMap((x) => [x.tezgah, ...Object.values(g.elleBol ?? {}).flat().map((b) => b.m)]))];
  const durum = {
    items: [
      ...isler.map((x) => ({ id: `U${x.id}`, code: `MM-${x.id}`, name: 'Ornek govde', type: 'mamul', unit: 'ad', stock: 0 })),
      ...isler.filter((x) => x.alt).map((x) => ({ id: `Y${x.id}`, code: `YM-${x.id}`, name: 'Ornek alt parca', type: 'yari', unit: 'ad', stock: 0 })),
      ...HAM.map((id) => { const stok = g.stok?.[id] ?? 0; return { id, code: id, name: 'Ornek cubuk', type: 'ham', unit: 'kg', cost: 10, stock: stok, plan: { kod: id, ad: 'Ornek cubuk', birim: 'kg', stok, birimFiyat: 10, tedarikGun: 5, muayeneGun: 0 } }; }),
    ],
    routes: Object.fromEntries(isler.flatMap((x) => [`U${x.id}`, ...(x.alt ? [`Y${x.id}`] : [])].map((urun) => ({ ...x, urun }))).map((x) => [x.urun, { base: null, steps: x.adimlar.map((ins, i) => ({
      id: `${x.urun}-${String(i)}`, seq: (i + 1) * 10, opNo: (i + 1) * 10, opId: '13', stationId: 'I1', setup: 0, cycle: 30, alts: [], altTimes: {}, split: 'tek', minLot: 0,
      ins: ins.map((m, n) => ({ id: `n${String(n)}`, itemId: m.kod, qty: m.miktar })),
    })) }])),
    routeRevs: [], opdefs: [{ id: '13', name: 'Tornalama' }], people: [],
    wcs: [{ id: '1', code: 'IM-1', name: 'Talasli', week: null, aktif: true }],
    stations: [{ id: 'I1', code: 'I1', name: 'Istasyon', wcId: '1', eff: 100, opPer: 1, count: 1, aktif: true }],
    machines: tezgahlar.map((id) => ({ id, code: id, name: id, stationId: 'I1', status: 'aktif', aktif: true })),
    cal: { shifts: [{ id: '3', name: 'Gunduz', start: '08:00', end: '16:00', breaks: [] }], holidays: [] },
    emirler: {
      orders: isler.map((x) => ({ id: x.id, no: `E-${x.id}`, itemId: `U${x.id}`, qty: x.adet, start: '2026-10-19', due: '2026-11-30', priority: x.oncelik, status: 'uretimde', kol: x.kol ?? null, parentId: x.ust ?? null,
        ...(x.alt ? { dugumler: [{ dugum: '0.1', itemId: `Y${x.id}`, carpan: x.alt, birim: x.alt, ust: '0', ustOpNo: 10, adimlar: [] }] } : {}) })),
      opStatus: Object.fromEntries(isler.flatMap((x) => Object.entries(x.durum).map(([yer, d]) => [`${x.id}|root|${yer}`, d]))), opProg: {},
      ...(g.kalan === undefined ? {} : { malzemeKalan: g.kalan }),
    },
  };
  const calisma = {
    surum: 2, D: { meta: { ad: 'Ornek', baslangic: '2026-10-19' }, vardiyalar: [], calismaGunleri: {}, tatiller: [], urunler: [], malzemeler: [], tezgahlar: [], personel: [], siparisler: [], ayarlar: {} },
    rrSavedAt: 5, dataVer: 1, kisitSurum: 2, down: [], ekMesai: [], gercek: {}, ...(g.elleBol ? { elleBol: g.elleBol } : {}), w: { famK: 0.3, mat: 'sert', dondurma: 0, rule: 'edd' }, param: { tampon: false, tamponZ: 0, acilPay: 0 }, olaylar: [], plan: kayitliPlan,
    kapali: g.kapali ?? ['personel'],
    locks: Object.fromEntries(isler.filter((x) => !g.elleBol?.[`${x.id}.10`]).map((x) => [`${x.id}.10`, { m: x.tezgah }])),
  };
  const kaynak = { durum, ek: { takvim: { hafta: { 1: { 1: ['3'], 2: ['3'], 3: ['3'], 4: ['3'], 5: ['3'], 6: ['3'], 7: ['3'] } }, kisiVardiyasi: {} }, makineNotu: null, kisiGorevi: null, acikSiparisler: g.siparisler ?? [], tedarikTerminleri: g.terminler ?? null, malzemeFiyatlari: HAM.map((kod) => ({ kod, finansFiyati: 10, alisFiyati: null, teslimSayisi: 0, kg: null })) } };
  return { calisma, kayit: { version: 7, savedAt: 9, items: durum.items, routes: durum.routes, opdefs: durum.opdefs, machines: [], orders: [] }, kaynak, bugun: '2026-10-19' };
}
async function calistir(g: Girdi, istek: DegerlendirmeIstegi, kayitliPlan: unknown = null): Promise<{ tur: string; plan?: Sonuc; sonuc?: { bitisSonra: number } }> {
  const r = await degerlendirmeYap({ ...girdi(g, kayitliPlan), istek }, AN);
  assert.ok(r && !('hata' in r), JSON.stringify(r));
  return degerlendirmeSonucu.parse(r.sonuc) as unknown as { tur: string; plan?: Sonuc; sonuc?: { bitisSonra: number } };
}
async function plan(g: Girdi): Promise<Sonuc> {
  const s = await calistir(g, { tur: 'plan-kur' });
  assert.equal(s.tur, 'plan-kur');
  const p = s.plan!;
  return { ...p, mal: p.mal ?? {}, warn: p.warn.filter((x) => x.t === 'malzeme') };
}
const A: Is = { id: 'A', adet: 10, tezgah: 'T1' }, B: Is = { id: 'B', adet: 5, tezgah: 'T2', oncelik: 3 };
const basi = (p: Sonuc, id: string): number => p.ops[id]!.S;
const maliyetsiz = (p: Sonuc) => ({ ops: p.ops, mal: p.mal, warn: p.warn });

describe('plan motoru: işe verilmiş malzeme (5195)', () => {
  test('M1: malzemesi verilmiş iş beklemez; başka işin tarihli siparişi, Satın Alma termini ya da tarihsiz sipariş', async () => {
    const durumlar: [string, Partial<Girdi>][] = [
      ['tarihli sipariş', { siparisler: [siparis('H1', 100, '2026-10-26')] }],
      ['Satın Alma termini', { siparisler: [siparis('H1', 100, null)], terminler: [{ kod: 'H1', termin: '2026-10-26', surum: 1, aciklama: '' }] }],
      ['yalnız termin, sipariş yok', { terminler: [{ kod: 'H1', termin: '2026-10-26', surum: 1, aciklama: '' }] }],
    ];
    for (const [ad, ek] of durumlar) {
      assert.ok(basi(await plan({ isler: [A], ...ek }), 'A.10') >= GELIS, `${ad}: verilmemişken bekler`);
      const p = await plan({ isler: [A], ...ek, kalan: { A: [kalan(0)] } });
      assert.equal(basi(p, 'A.10'), 8, ad);
      assert.deepEqual([p.mal['A'], p.warn], [undefined, []], ad);
    }
  });

  test('M2: yarısı verilmiş iş yalnız kalanı bekler', async () => {
    const siparisler = [siparis('H1', 100, '2026-10-26')];
    const yetmez = await plan({ isler: [A], stok: { H1: 4 }, siparisler, kalan: { A: [kalan(5)] } });
    assert.ok(basi(yetmez, 'A.10') >= GELIS);
    assert.deepEqual([yetmez.mal['A']![0]!.need, yetmez.mal['A']![0]!.stok], [5, 4]);
    assert.ok(basi(await plan({ isler: [A], stok: { H1: 5 }, siparisler }), 'A.10') >= GELIS);
    assert.equal(basi(await plan({ isler: [A], stok: { H1: 5 }, siparisler, kalan: { A: [kalan(5)] } }), 'A.10'), 8);
  });

  test('M3: verilmemiş işin planı aynıdır; fireyle büyümüş kalan motorun ihtiyacını büyütmez', async () => {
    const g: Girdi = { isler: [A, B], stok: { H1: 12 }, siparisler: [siparis('H1', 100, '2026-10-26')] };
    const once = maliyetsiz(await plan(g));
    for (const k of [{}, { A: [kalan(10)] }, { A: [kalan(10.5)] }, { YOK: [kalan(0)] }, { A: [kalan(0, 10, 'H2')] }] as Record<string, Kalan[]>[]) assert.deepEqual(maliyetsiz(await plan({ ...g, kalan: k })), once, JSON.stringify(k));
  });

  test('M4: malzeme kısıtı kapalıyken başlangıç aynı; verilmiş işte geç malzeme uyarısı yazmaz', async () => {
    const g: Girdi = { isler: [A], siparisler: [siparis('H1', 100, '2026-10-26')], kapali: ['personel', 'malzeme'] };
    const once = await plan(g), sonra = await plan({ ...g, kalan: { A: [kalan(0)] } });
    assert.deepEqual([basi(once, 'A.10'), basi(sonra, 'A.10')], [8, 8]);
    assert.deepEqual([once.warn.length, sonra.warn.length], [1, 0], JSON.stringify(once.warn));
  });

  test('M5: işe verilmiş malzeme başka işin stoğunu azaltmaz', async () => {
    const g: Girdi = { isler: [A, B], stok: { H1: 10 }, siparisler: [siparis('H1', 100, '2026-10-26')] };
    assert.ok(basi(await plan(g), 'B.10') >= GELIS, 'verilen bilinmezken B bekler');
    const p = await plan({ ...g, kalan: { A: [kalan(5)] } });
    assert.deepEqual([basi(p, 'A.10'), basi(p, 'B.10')], [8, 8]);
  });

  test('siparişi verilmemiş eksik kalandan sayılır; hepsi verilmişse eksik yoktur', async () => {
    const eksik = async (k?: Record<string, Kalan[]>) => ((await plan({ isler: [A, B], ...(k ? { kalan: k } : {}) })).mal['A'] ?? []).flatMap((x) => x.pay.filter((y) => y.tur === 'yok').map((y) => y.q));
    assert.deepEqual([await eksik(), await eksik({ A: [kalan(4)] }), await eksik({ A: [kalan(0)] })], [[10], [4], []]);
    const p = await plan({ isler: [A, B], kalan: { A: [kalan(4)] } });
    assert.deepEqual([p.mal['A']![0]!.pay[0]!.q, p.mal['B']![0]!.pay[0]!.q, p.mal['B']![0]!.eksik], [4, 5, 0]);
    const satirlar = (k: Record<string, Kalan[]>) => (planGirdisi(girdi({ isler: [A, B], kalan: k }), AN)!.st as unknown as { D: { satinalma: { tm?: string; miktar: number }[] } }).D.satinalma.filter((x) => x.tm === 'siparis-yok').map((x) => x.miktar);
    assert.deepEqual([satirlar({}), satirlar({ A: [kalan(4)] }), satirlar({ A: [kalan(0)] })], [[15], [9], [5]], 'tahmini eksik satırı');
  });

  test('aynı malzemeyi iki adımda kullanan iş: her adım kendi kalanını bekler, op numarası farklı olsa da', async () => {
    const iki: Is = { ...A, adimlar: [[{ kod: 'H1', miktar: 1 }], [{ kod: 'H1', miktar: 1 }]] };
    const siparisler = [siparis('H1', 100, '2026-10-26')];
    for (const oplar of [[10, 20], [15, 40]] as const) {
      const p = await plan({ isler: [iki], siparisler, kalan: { A: [kalan(10, oplar[1]), kalan(0, oplar[0])] } });
      assert.equal(basi(p, 'A.10'), 8);
      assert.ok(basi(p, 'A.20') >= GELIS);
    }
    // Adım sayısı tutmuyor: kalan 10, iki adımın 20'sine eşit oranla.
    const p = await plan({ isler: [iki], siparisler, kalan: { A: [kalan(10)] } });
    assert.deepEqual(p.mal['A']!.map((x) => x.need), [5, 5]);
    // Biten adımın malzemesi tükenmiştir; kalan yalnız duran adımındır.
    const biten = await plan({ isler: [{ ...iki, durum: { 1: 'tamam' } }], siparisler, kalan: { A: [kalan(4)] } });
    assert.deepEqual(biten.mal['A']!.map((x) => x.need), [4]);
  });

  test('yalnız verilen malzeme düşer; öteki beklenir', async () => {
    const p = await plan({ isler: [{ ...A, adimlar: [[{ kod: 'H1', miktar: 1 }, { kod: 'H2', miktar: 1 }]] }], siparisler: [siparis('H2', 10, '2026-10-26')], kalan: { A: [kalan(0)] } });
    assert.ok(basi(p, 'A.10') >= GELIS);
    assert.deepEqual(p.mal['A']!.map((x) => [x.kod, x.need]), [['H2', 10]]);
  });

  test('elle bölünmüş adımda paylar kalanı paylaşır', async () => {
    const g: Girdi = { isler: [A], stok: { H1: 3 }, siparisler: [siparis('H1', 100, '2026-10-26')], elleBol: { 'A.10': [{ adet: 5, m: 'T1' }, { adet: 5, m: 'T2' }] } };
    const p = await plan({ ...g, kalan: { A: [kalan(5)] } });
    assert.equal(basi(p, 'A.10'), 8);
    assert.ok(basi(p, 'A.10~2') >= GELIS);
    const hepsi = await plan({ ...g, kalan: { A: [kalan(0)] } });
    assert.deepEqual([basi(hepsi, 'A.10'), basi(hepsi, 'A.10~2')], [8, 8]);
  });

  test('alt parçanın malzemesi kendi işine yazılır', async () => {
    const g: Girdi = { isler: [{ ...A, alt: 1 }], siparisler: [siparis('H1', 100, '2026-10-26')] };
    assert.ok(basi(await plan(g), 'A-Y1.10') >= GELIS);
    const p = await plan({ ...g, kalan: { A: [kalan(10), kalan(0, 30, 'H1', '0.1')] } });
    assert.equal(basi(p, 'A-Y1.10'), 8);
    assert.ok(basi(p, 'A.10') >= GELIS);
  });

  test('M7: ara adımdan ayrılan kolun payı üst emrin kalanından düşer; stoktaki malzeme öteki işe kalır', async () => {
    const adimlar = [[{ kod: 'H1', miktar: 1 }], [], [], []];
    const kurulan = (n: number | null) => plan({
      isler: [{ ...A, adet: 6, adimlar }, { id: 'K', adet: 4, tezgah: 'T3', adimlar, ust: 'A', kol: { n: 1, m: 4 } }, { ...B, adet: 4 }],
      stok: { H1: 4 }, siparisler: [siparis('H1', 100, '2026-10-26')], ...(n == null ? {} : { kalan: { A: [kalan(n)] } }),
    });
    const ister = (p: Sonuc) => ['A', 'K'].map((id) => Math.round((p.mal[id] ?? []).reduce((t, x) => t + x.need, 0) * 1000) / 1000);
    assert.deepEqual(ister(await kurulan(null)), [6, 4]);
    assert.deepEqual(ister(await kurulan(5)), [3, 2]);
    const hepsi = await kurulan(0);
    assert.deepEqual(ister(hepsi), [0, 0]);
    assert.equal(basi(hepsi, 'B.10'), 8);
    assert.equal(hepsi.mal.B![0]!.eksik, 0);
    // Aynı malzeme kolun kendi adımında da var: kola verilen, üst emrin çektiği ilk adımın payını kapatmaz.
    const iki = [[{ kod: 'H1', miktar: 1 }], [{ kod: 'H1', miktar: 1 }], [], []];
    const p = await plan({ isler: [{ ...A, adet: 6, adimlar: iki }, { id: 'K', adet: 4, tezgah: 'T3', adimlar: iki, ust: 'A', kol: { n: 1, m: 4 } }], kalan: { K: [kalan(0, 20)] } });
    assert.deepEqual(ister(p), [12, 4]);
  });

  test('işin malzeme bedeli verilen düşülmeden hesaplanır', () => {
    const m = motorYukle();
    const bedel = (k?: Record<string, Kalan[]>): number | null => {
      const { st } = planGirdisi(girdi({ isler: [A], stok: { H1: 100 }, ...(k ? { kalan: k } : {}) }), AN)!;
      return (m.compile(st) as unknown as { mat: { res: Record<string, { fiyat: number | null }> } }).mat.res['A']!.fiyat;
    };
    assert.deepEqual([bedel(), bedel({ A: [kalan(4)] }), bedel({ A: [kalan(0)] })], [100, 100, 100]);
  });

  test('partiyi böl ölçümünde partiler de verilmiş malzemeyi beklemez', async () => {
    const bitis = async (k?: Record<string, Kalan[]>): Promise<number> => {
      const c: Girdi = { isler: [A], siparisler: [siparis('H1', 100, '2026-10-26')], ...(k ? { kalan: k } : {}) }, p = await plan(c);
      const r = await calistir(c, { tur: 'parti-bolme', siparisId: 'A', dagitim: 'ayni', adetler: [5, 5] }, { ops: p.ops, fail: [], J: p.J, dataVer: p.dataVer });
      assert.equal(r.tur, 'parti-bolme');
      return r.sonuc!.bitisSonra;
    };
    assert.deepEqual([await bitis(), await bitis({ A: [kalan(0)] })], [GELIS + 5, 13]);
  });
});
