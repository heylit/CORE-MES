import assert from 'node:assert/strict';
import { planGirdisi } from './plan-girdisi.ts';
import type { MotorDurumu } from './plan-motoru.ts';

export type Yer = { m: string; S: number };
export const OPERATOR = 3;

// Tohumlu uydurma plan: üç operatör, üç istasyonda ikişer tezgâh, tek vardiya. Aynı tohum aynı planı verir; saat okunmaz.
export const rastgele = (tohum: number) => () => {
  tohum = (tohum + 0x6d2b79f5) | 0;
  let t = Math.imul(tohum ^ (tohum >>> 15), 1 | tohum);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
};
export function atolyeKur(tohum: number, locks: Record<string, Yer>, akisli = false) {
  const r = rastgele(tohum), tam = (a: number, b: number) => a + Math.floor(r() * (b - a + 1));
  const IST = ['10', '20', '30'], KISI = Array.from({ length: OPERATOR }, (_, i) => String(i + 1));
  const makineler = IST.flatMap((ist) => ['0', '1'].map((n) => ({ id: ist + n, code: `T-${ist}${n}`, name: 'Ornek', stationId: ist })));
  const emirler = Array.from({ length: 23 }, () => ({ qty: tam(4, 20), gun: tam(1, 28), oncelik: tam(1, 3), adimlar: Array.from({ length: tam(2, 4) }, () => ({ ist: IST[tam(0, 2)]!, setup: 30 * tam(0, 3), cycle: 10 * tam(1, 3) })) }));
  const kaynak = {
    durum: {
      wcs: [{ id: '1', code: 'IM-1', name: 'Ornek', week: null, aktif: true }],
      stations: IST.map((id) => ({ id, code: id, name: id, wcId: '1', eff: 100, opPer: 1, count: 1, aktif: true })),
      machines: makineler.map((x) => ({ ...x, status: 'aktif', aktif: true })),
      people: KISI.map((id) => ({ id, name: `ORN ${id}`, code: `K${id}`, wcId: '1', stationId: null, skills: IST, machines: [], active: true })),
      cal: { shifts: [{ id: '3', name: 'Ornek', start: '08:00', end: '16:00', breaks: [] }], holidays: [] },
    },
    ek: { takvim: { hafta: { 1: Object.fromEntries(['1', '2', '3', '4', '5'].map((g) => [g, ['3']])) }, kisiVardiyasi: Object.fromEntries(KISI.map((id) => [id, '3'])) }, makineNotu: null, kisiGorevi: null },
  };
  const kayit = {
    version: 7, savedAt: 9, opdefs: [{ id: '13', name: 'Ornek' }], items: emirler.map((_, i) => ({ id: String(1000 + i), code: `MM-${String(i)}`, name: 'Ornek', type: 'mamul' })),
    machines: makineler.map((x) => ({ ...x, plan: { id: x.id, ad: x.id, grup: x.stationId, ucret: null, verim: 1, vardiyalar: ['3'], opOran: 1 } })),
    routes: Object.fromEntries(emirler.map((e, i) => [String(1000 + i), {
      base: null, steps: e.adimlar.map((a, n) => ({ id: `${String(i)}-o${String(n)}`, seq: 10 * (n + 1), opNo: 10 * (n + 1), opId: '13', stationId: a.ist, setup: a.setup, cycle: a.cycle, alts: [], altTimes: {}, ins: [], ...(akisli && n > 0 && (i + n) % 2 === 0 ? { dep: 'ortulu', depQty: 2 } : {}) })),
    }])),
    orders: emirler.map((e, i) => ({ id: `O${String(i)}`, no: `E-${String(i)}`, itemId: String(1000 + i), qty: e.qty, start: '2026-10-19', due: `2026-11-${String(e.gun).padStart(2, '0')}`, priority: e.oncelik, status: 'serbest' })),
  };
  const calisma = {
    surum: 2, D: { meta: { ad: 'Ornek', baslangic: '2026-10-19' }, vardiyalar: [], calismaGunleri: {}, tatiller: [], urunler: [], malzemeler: [], tezgahlar: [], personel: [], siparisler: [], ayarlar: {} },
    rrSavedAt: 5, dataVer: 1, down: [], ekMesai: [], locks, gercek: {}, w: { famK: 0.3, mat: 'sert', dondurma: 0, sure: 0.001 }, param: { tampon: false, tamponZ: 0, acilPay: 0 }, kapali: [], olaylar: [], plan: null, kisitSurum: 2,
  };
  return { calisma, kayit, kaynak, bugun: '2026-10-19' };
}
export function durumKur(tohum: number, locks: Record<string, Yer>, akisli = false): MotorDurumu {
  const g = planGirdisi(atolyeKur(tohum, locks, akisli));
  assert.ok(g);
  return Object.assign(g.st, { now: 9 });
}
