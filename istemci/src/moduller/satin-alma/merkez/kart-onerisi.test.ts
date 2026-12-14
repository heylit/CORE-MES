import { afterEach, beforeEach, describe, expect, it } from 'vitest';
// Uygulamadaki yükleme sırası: store önce (store ile taşıyıcı birbirini döngüsel ithal eder).
import { S, bump } from './store.ts';
import { ONAYLI } from './onayli.ts';
import { rfqPanelHTML, rfqSuggestions } from './ui.ts';
import { DEFAULT_SETTINGS } from './constants.ts';
import { ORNEK_LISTE } from '../tedarikciler/ornek.ts';
import type { Material, PurchaseRequest, Supplier } from './tipler.ts';

// 4466 D4 (T20 istemci, T21): kalemin kategorisini firma kartında beyan eden tedarikçi önerilir; neden düz metin, Kalite sırası korunur.
const talep = {
  id: 't', no: 'ST-ORN', title: 'ORN talep', department: '', requester: '', priority: 'normal', needDate: '', notes: '', status: 'draft',
  items: [{ id: 'k1', materialId: 'm10', name: 'ORN ısıl işlem', spec: '', qty: 1, unit: 'adet' }],
  rfqs: [], quotes: [], log: [], createdAt: 1, award: null,
} as unknown as PurchaseRequest;
const tedarikci = (id: string, ad: string, ek: Partial<Supplier> = {}): Supplier =>
  ({ id, name: ad, categories: [], status: 'unregistered', ...ek }) as unknown as Supplier;

beforeEach(() => {
  ONAYLI.veri = ORNEK_LISTE;
  S.materials = { m10: { id: 'm10', code: 'ORN-M10', name: 'ORN ısıl işlem', category: 'ORN-KAT', unit: 'adet', malzemeNo: 10 } as Material };
  S.requests = { t: talep };
  S.settings = { ...DEFAULT_SETTINGS };
  S.suppliers = {
    // Kalite onaylı (hizmet|isil), kartında beyan yok; eski serbest kategoriyle öneride.
    '1': tedarikci('1', 'ORN-Anka', { categories: ['ORN-KAT'], kaliteDurumu: 'onayli' } as Partial<Supplier>),
    // Kalite kaydı yok, kartında hizmet|isil beyanı var.
    '4': tedarikci('4', 'ORN-Ege', { kartKategorileri: ['hizmet|isil', 'sarf|kesici'] }),
    // Beyanı başka kategoride.
    '5': tedarikci('5', 'ORN-Batı', { kartKategorileri: ['sarf|kesici'] }),
  };
  bump();
});
afterEach(() => { ONAYLI.veri = null; });

describe('Firma kartı kategorisi Teklif iste önerisinde (4466 D4)', () => {
  it('beyan eden önerilir, nedeni "Firma kartı: Isıl işlem"; Kalite onaylı firma önce; başka kategori beyanı önerilmez', () => {
    const o = rfqSuggestions(talep);
    expect(o.map((x) => x.id)).toEqual(['1', '4']);
    expect(o[1]!.why[0]).toBe('Firma kartı: Isıl işlem');
    expect(o[0]!.why.some((w) => w.startsWith('Firma kartı'))).toBe(false);
  });

  it('Kalite verisi yokken kalemin kategorisi bilinmez: kart nedeni yok, sıra eski kuralla', () => {
    ONAYLI.veri = null;
    expect(rfqSuggestions(talep).map((x) => x.id)).toEqual(['1']);
  });

  it('neden Teklif iste bölümünde düz metin (onay rozeti değil)', () => {
    const div = document.createElement('div');
    div.innerHTML = rfqPanelHTML(talep);
    const satir = div.querySelector('input[data-rfq="4"]')!.closest('label')!;
    expect(satir.querySelector('.why')!.textContent).toBe('Firma kartı: Isıl işlem');
    expect([...satir.querySelectorAll('.flag, .rozet')].map((x) => x.textContent ?? '').some((t) => t.includes('Firma kartı'))).toBe(false);
  });
});
