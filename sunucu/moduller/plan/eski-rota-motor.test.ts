import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import vm from 'node:vm';
import { motorKodu } from './plan-motoru.ts';

// 5528: motor eski rotalı emrin kaydında (asil) ürünün öğrenilen süresini ve "süre değişti" olayını aynı operasyona uygular. Veriler uydurmadır.
type Kayit = Record<string, unknown>;
interface Ic {
  W0: Kayit; stHazirla: (st: unknown) => Kayit & { sapma: Record<string, number>; D: { urunler: unknown[]; siparisler: Kayit[] } };
  stTamKur: (S: unknown) => { yHedef?: { isler: Record<string, unknown> } };
  applyEvent: (st: unknown, ev: unknown) => { label: string }; compile: (st: unknown) => { byId: Record<string, { sig: number }> };
}
function motor(): Ic {
  const b = vm.createContext({}); b['self'] = b;
  vm.runInContext(motorKodu(), b);
  return vm.runInContext('({ W0, stHazirla, applyEvent, compile, stTamKur })', b) as Ic;
}
const adim = (k: string, ek: Kayit = {}) => ({ k, ad: 'OP ' + k, tezgahlar: [{ id: 'T1', cevrim: 60, ayar: 0 }], ...ek });
const durum = (m: Ic) => m.stHazirla({
  D: {
    meta: { baslangic: '2026-01-05' }, ayarlar: {}, vardiyalar: [{ id: 'V1', bas: '08:00', bit: '16:00' }], calismaGunleri: { pzt: ['V1'], sal: ['V1'] },
    tezgahlar: [{ id: 'T1', grup: 'G' }], personel: [{ id: 'P1', vardiya: 'V1', gruplar: ['G'], ayar: true }], malzemeler: [],
    urunler: [{ id: '5', rota: [adim('10'), adim('20')] }, { id: '5~7', asil: '5', rota: [adim('10'), adim('20', { asilK: '10' }), adim('30', { asilK: '20' })] }],
    siparisler: [{ id: 'S1', urun: '5', adet: 1 }, { id: 'S2', urun: '5~7', adet: 1 }],
  },
  now: 8, down: [], ekMesai: [], eksik: [], locks: {}, pref: {}, boost: {}, gercek: {}, sapma: {}, saGecik: {},
  ogren: { '5 10': { n: 3, f: 1, v: 0.04 }, '5 20': { n: 3, f: 1, v: 0.09 } }, w: { ...m.W0, tampon: false, mcSigma: 0.5 },
});

describe('motor: eski rotalı emir (5528)', () => {
  test('öğrenilen süre sapması aynı operasyonun adımına gider; ürünün rotasında olmayan adım genel değeri alır', () => {
    const m = motor(), { byId } = m.compile(durum(m));
    assert.deepEqual(['S1.10', 'S1.20', 'S2.10', 'S2.20', 'S2.30'].map((id) => Number(byId[id]!.sig.toFixed(3))), [0.2, 0.3, 0.5, 0.2, 0.3]);
  });
  test('"süre değişti" olayı aynı operasyonu bulur, bulamadığı emre dokunmaz', () => {
    const m = motor(), st = durum(m);
    const { label } = m.applyEvent(st, { tip: 'sure', urun: '5', k: '20', oran: 2 });
    assert.deepEqual([{ ...st.sapma }, label], [{ 'S1.20': 2, 'S2.30': 2 }, '5 20 süresi ×2 (2 sipariş)']);
    const s2 = durum(m);
    s2.D.urunler = [s2.D.urunler[0], { id: '5~7', asil: '5', rota: [adim('10')] }];
    m.applyEvent(s2, { tip: 'sure', urun: '5', k: '20', oran: 2 });
    assert.deepEqual({ ...s2.sapma }, { 'S1.20': 2 });
  });
  test('yıllık planın üretim hedefi iki emri de ürünün ailesinde sayar', () => {
    const m = motor(), D = { ...durum(m).D, yillik: { hedef: { aile: { 5: 'A' }, hedef: [['A', 160, 1]] } } };
    const { yHedef } = m.stTamKur({ D, param: {}, w: {}, locks: {}, gercek: {}, down: [], ekMesai: [], olaylar: [], kapali: [], plan: null });
    assert.deepEqual(JSON.parse(JSON.stringify(yHedef?.isler)), { S1: ['A', 1], S2: ['A', 1] });
  });
});
