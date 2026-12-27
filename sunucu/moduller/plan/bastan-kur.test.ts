import assert from 'node:assert/strict';
import { test } from 'node:test';
import { degerlendirmeSonucu, type DegerlendirmeSonucu } from '#paylasilan/sozlesme/planlama.ts';
import { degerlendirmeYap } from './degerlendirme.ts';
import { planGirdisi } from './plan-girdisi.ts';
import { motorYukle } from './plan-motoru.ts';
import { yenidenPlanlaUygula } from './taslak-kurallar.ts';

// 4950: "Bütün planı baştan kur" sırayı da arar; geç kalmış büyük iş, günü olan küçük işlerin önünde kalmaz ve geciken sayısı artmaz.
// "Planı güncelle" (kilitsiz satırı olmayan bütün iş isteği) sırayı korur. Veriler uydurmadır.
// Şimdi pazartesi 19.10 08:00 (tesis), vardiya 08:00-16:00, hafta içi.

const tezgah = (id: string, grup: string): Record<string, unknown> => ({ id, ad: id, grup, ucret: 750, verim: 1, vardiyalar: ['3'], opOran: 0 });
const adim = (p: string, seq: number, st: string, cycle: number) => ({ id: `${p}-o${String(seq)}`, seq, opNo: seq, opId: '13', stationId: st, setup: 0, cycle, alts: [], altTimes: {}, ins: [] });
const emir = (id: string, item: string, qty: number, due: string) => ({ id, no: `E-${id}`, itemId: item, qty, start: '2026-10-19', due, priority: 2, status: 'serbest' });
// 50: tek adım torna (60 dk); 51: freze (120 dk) sonra torna (30 dk).
const kayit = (orders: ReturnType<typeof emir>[]) => ({
  version: 7, savedAt: 9,
  items: [{ id: '50', code: 'MM-1', name: 'Ornek mil', type: 'mamul' }, { id: '51', code: 'MM-2', name: 'Ornek burc', type: 'mamul' }],
  opdefs: [{ id: '13', name: 'Tornalama' }],
  machines: [{ id: '100', code: 'T1', name: 'Torna 1', stationId: '10', plan: tezgah('100', '10') }, { id: '200', code: 'F1', name: 'Freze 1', stationId: '20', plan: tezgah('200', '20') }],
  routes: { 50: { base: null, steps: [adim('50', 10, '10', 60)] }, 51: { base: null, steps: [adim('51', 10, '20', 120), adim('51', 20, '10', 30)] } },
  orders,
});
const KAYNAK = {
  durum: {
    wcs: [{ id: '1', code: 'IM-1', name: 'Talasli', week: null, aktif: true }],
    stations: [{ id: '10', code: 'TOR', name: 'Torna', wcId: '1', eff: 100, opPer: 1, count: 1, aktif: true }, { id: '20', code: 'FRZ', name: 'Freze', wcId: '1', eff: 100, opPer: 1, count: 1, aktif: true }],
    machines: [{ id: '100', code: 'T1', name: 'Torna 1', stationId: '10', status: 'aktif', aktif: true }, { id: '200', code: 'F1', name: 'Freze 1', stationId: '20', status: 'aktif', aktif: true }],
    people: [],
    cal: { shifts: [{ id: '3', name: 'Gunduz', start: '08:00', end: '16:00', breaks: [] }], holidays: [] },
  },
  ek: { takvim: { hafta: { 1: { 1: ['3'], 2: ['3'], 3: ['3'], 4: ['3'], 5: ['3'] } }, kisiVardiyasi: {} }, makineNotu: null, kisiGorevi: null },
};
const AN = Date.parse('2026-10-19T05:00:00Z');
type Is = { job: string; m: string; S: number; C: number };
type Plan = { ops: Record<string, Is>; fail: string[]; ozet: { late: number }; bastan?: { once: number; sonra: number; siraAyni: boolean; yeni?: number } };
type Kayit = ReturnType<typeof kayit>;

// Kayıtlı plan: aynı girdiyle kural tabanlı plan (sayfanın kaydettiği biçimin en azı).
function planli(k: Kayit): Record<string, unknown> {
  let S: Record<string, unknown> = {
    surum: 2, D: { meta: { ad: 'Ornek', baslangic: '2026-10-19' }, vardiyalar: [], calismaGunleri: {}, tatiller: [], urunler: [], malzemeler: [], tezgahlar: [], personel: [], siparisler: [], ayarlar: {} },
    rrSavedAt: 5, dataVer: 1, down: [], ekMesai: [], locks: {}, gercek: {}, w: { famK: 0.3, mat: 'sert', dondurma: 0, sure: 1 },
    param: { tampon: false, tamponZ: 0, acilPay: 0 }, kapali: [], olaylar: [], plan: null,
  };
  let g = planGirdisi({ calisma: S, kayit: k, kaynak: KAYNAK, bugun: '2026-10-19' });
  for (let i = 0; i < 4 && g && g.S['dataVer'] !== S['dataVer']; i++) { S = g.S; g = planGirdisi({ calisma: S, kayit: k, kaynak: KAYNAK, bugun: '2026-10-19' }); }
  assert.ok(g);
  const p = motorYukle().schedule(g.st, 'dagit', null);
  return { ...S, plan: { ops: p.ops, fail: [], J: {}, dataVer: S['dataVer'] } };
}
async function uygula(c: Record<string, unknown>, k: Kayit, isler: string[]): Promise<Plan> {
  const r = await degerlendirmeYap({ calisma: c, kayit: k, kaynak: KAYNAK, bugun: '2026-10-19', istek: { tur: 'plan-uygula', isler } }, AN);
  assert.ok(r && !('hata' in r), JSON.stringify(r));
  const s: DegerlendirmeSonucu = degerlendirmeSonucu.parse(r.sonuc);
  if (s.tur !== 'plan-uygula') return assert.fail(s.tur);
  return s.plan as unknown as Plan;
}

const KISI = { kim: 'ORN Planlamacı', sayfa: 'Kokpit', t: 1 };
// Ekrandaki Baştan kur: taslağa yazılan komut, ardından bütün işlerin dizilmesi.
async function bastanKur(c: Record<string, unknown>, k: Kayit): Promise<Plan> {
  const r = yenidenPlanlaUygula(c, ['*'], KISI, false, false);
  assert.ok('deger' in r, JSON.stringify(r));
  return uygula(r.deger as Record<string, unknown>, k, ['*']);
}
const sirasi = (ops: Record<string, Is>, m: string) => Object.values(ops).filter((r) => r.m === m).sort((a, b) => a.S - b.S).map((r) => r.job);

// Tek torna: B 40 saat, termini yarın (her sırada gecikir); K1-K6 birer saat, termini perşembe. Kural B'yi öne koyar, K'ler de gecikir.
const BUYUK_ONDE = kayit([emir('B', '50', 40, '2026-10-20'), ...['K1', 'K2', 'K3', 'K4', 'K5', 'K6'].map((id) => emir(id, '50', 1, '2026-10-22'))]);

test('BK-4950-1: baştan kur geç kalmış büyük işi günü olan küçük işlerin arkasına alır, geciken azalır', async () => {
  const c = planli(BUYUK_ONDE);
  assert.equal(sirasi((c['plan'] as Plan).ops, '100')[0], 'B', 'başlangıç: kural büyük işi öne koyar');
  const p = await bastanKur(c, BUYUK_ONDE);
  assert.deepEqual([p.bastan?.once, p.bastan?.sonra, p.bastan?.siraAyni, p.ozet.late], [7, 1, false, 1]);
  assert.equal(sirasi(p.ops, '100').at(-1), 'B');
  assert.deepEqual(p.fail, []);
});

test('BK-4950-2: Planı güncelle aynı planda sırayı korur, arama yapmaz', async () => {
  const c = planli(BUYUK_ONDE);
  const p = await uygula(c, BUYUK_ONDE, ['*']);
  assert.deepEqual(sirasi(p.ops, '100'), sirasi((c['plan'] as Plan).ops, '100'));
  assert.equal(p.bastan, undefined);
});

test('BK-4950-3: plan zaten iyiyse baştan kur sırayı bozmaz ve bunu söyler', async () => {
  const c = planli(BUYUK_ONDE);
  const ilk = await bastanKur(c, BUYUK_ONDE);
  const p = await bastanKur({ ...c, plan: { ...(c['plan'] as object), ops: ilk.ops } }, BUYUK_ONDE);
  assert.equal(p.ozet.late, 1);
  assert.equal(p.bastan?.once, 1);
  assert.deepEqual(sirasi(p.ops, '100').at(-1), 'B');
});

test('BK-4950-4: elle kilitli iş yerinde kalır, geri kalanın sırası yine aranır', async () => {
  const c = planli(BUYUK_ONDE);
  const r = (c['plan'] as Plan).ops['K6.10']!;
  const p = await bastanKur({ ...c, locks: { 'K6.10': { m: r.m, S: r.S } } }, BUYUK_ONDE);
  assert.deepEqual([p.ops['K6.10']!.m, p.ops['K6.10']!.S], [r.m, r.S]);
  assert.ok(p.ozet.late < p.bastan!.once, JSON.stringify([p.bastan, p.ozet.late]));
});

test('BK-4950-5: yüklü atölyelerde geciken sayısı hiçbir örnekte artmaz', async () => {
  let z = 5; const rast = (n: number) => { z = (z * 1103515245 + 12345) % 2147483648; return Math.floor(z / 2147483648 * n); };
  for (let i = 0; i < 4; i++) {
    const k = kayit(Array.from({ length: 12 }, (_, j) => emir(`S${String(j)}`, rast(2) === 0 ? '50' : '51', j < 2 ? 20 + rast(20) : 1 + rast(4), new Date(Date.UTC(2026, 9, 20 + rast(9))).toISOString().slice(0, 10))));
    const p = await bastanKur(planli(k), k);
    assert.equal(p.bastan!.sonra, p.ozet.late, 'pencerenin yazdığı sayı planın kendi geciken sayısıdır');
    assert.ok(p.ozet.late <= p.bastan!.once, `${String(i)}: ${String(p.bastan!.once)} -> ${String(p.ozet.late)}`);
    assert.equal(Object.keys(p.ops).length, Object.keys((planli(k)['plan'] as Plan).ops).length);
  }
});

test('BK-4950-6: planda olmayan yeni emir varken sayılar yalnız eski emirlerindir, yeni emir ayrıca söylenir ve yerleşir', async () => {
  const c = planli(BUYUK_ONDE);
  // T plana alınmamış taslaktır: yerleşmez, yeni sayılmaz.
  const p = await bastanKur(c, kayit([...BUYUK_ONDE.orders, emir('Y', '50', 30, '2026-10-20'), { ...emir('T', '50', 5, '2026-10-20'), status: 'taslak' }]));
  assert.deepEqual([p.bastan?.once, p.bastan?.sonra, p.bastan?.yeni], [7, 1, 1]);
  assert.ok(p.ops['Y.10'] && !p.ops['T.10']);
  assert.equal(p.ozet.late, 2);
});

// Öncelikli iş öne alınınca ağırlıklı gecikme azalır ama geciken sipariş çoğalır: arama böyle sonucu bulur, geciken sınırı onu almaz.
test('BK-4950-7: ağırlıklı gecikme azalsa da geciken sipariş çoğalacaksa sıra alınmaz', async () => {
  const k = kayit([{ ...emir('S0', '50', 26, '2026-10-21'), priority: 2 }, { ...emir('S1', '51', 8, '2026-10-24'), priority: 2 }, { ...emir('S2', '50', 6, '2026-10-19'), priority: 1 }, { ...emir('S3', '50', 1, '2026-10-22'), priority: 3 }, { ...emir('S4', '50', 37, '2026-10-19'), priority: 3 }, { ...emir('S5', '51', 7, '2026-10-22'), priority: 1 }]);
  const p = await bastanKur(planli(k), k);
  assert.ok(p.ozet.late <= p.bastan!.once, JSON.stringify([p.bastan, p.ozet.late]));
});
test('BK-4950-8: iki tezgâhtan geçen işlerde de geciken sipariş çoğalmaz', async () => {
  const k = kayit([{ ...emir('S0', '51', 7, '2026-10-21'), priority: 2 }, { ...emir('S1', '50', 8, '2026-10-22'), priority: 1 }, { ...emir('S2', '51', 9, '2026-10-23'), priority: 3 }, { ...emir('S3', '50', 25, '2026-10-25'), priority: 1 }, { ...emir('S4', '51', 2, '2026-10-25'), priority: 2 }, { ...emir('S5', '50', 1, '2026-10-25'), priority: 2 }, { ...emir('S6', '50', 3, '2026-10-24'), priority: 2 }]);
  const p = await bastanKur(planli(k), k);
  assert.ok(p.ozet.late <= p.bastan!.once, JSON.stringify([p.bastan, p.ozet.late]));
});
