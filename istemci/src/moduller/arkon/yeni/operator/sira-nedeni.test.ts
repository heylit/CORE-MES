import { describe, expect, it } from 'vitest';
import { siraNedenleri } from './sira-nedeni.ts';

const SIMDI = Date.parse('2026-12-24T08:00:00Z');
const is = (id: number, plan: number | null, kuyruk: number | null = null, ek: { state?: string; bas?: string; plan?: object } = {}) => ({
  state: ek.state ?? 'queued',
  pkg: { id: `tmi-ie-${String(id)}`, status: 'published', tmi: {
    isEmriId: id, plan: { canli: plan !== null, sira: plan, eslesiyor: true, kaynak: plan === null ? null : { tur: 'makine' as const, id: 5 }, ...ek.plan },
    kuyruk: kuyruk === null ? null : { sira: kuyruk, kisi: 'Deneme', zaman: '2026-12-24T05:00:00Z' },
    planSaati: plan === null ? null : { baslangic: ek.bas ?? '2026-12-24T11:30:00Z', bitis: '2026-12-31T11:40:00Z' },
  } },
});
const uzunlar = (l: ReturnType<typeof is>[], simdi = SIMDI) => { const m = siraNedenleri(l, simdi); return l.map((x) => m.get(x)?.uzun ?? null); };

describe('sıranın nedeni (4870 T5b)', () => {
  it('planla aynı sırada yeri ve başlama saati yazar; saat tesisin saatidir', () => {
    expect(uzunlar([is(1, 1), is(2, 2)])).toEqual(['Planda 1. · başlangıç 14:30', 'Planda 2. · başlangıç 14:30']);
  });
  it('başlama saati geçmişse saat değil geciktiği, başka gündeyse günü yazar; gün İstanbul gününden', () => {
    expect(uzunlar([is(1, 1, null, { bas: '2026-12-24T07:59:00Z' }), is(2, 2, null, { bas: '2026-12-25T05:00:00Z' })])).toEqual(['Planda 1. · başlaması gecikti', 'Planda 2. · başlangıç 25 Ara 08:00']);
    expect(uzunlar([is(1, 1, null, { bas: '2026-12-24T21:30:00Z' })], Date.parse('2026-12-24T20:30:00Z'))).toEqual(['Planda 1. · başlangıç 25 Ara 00:30']);
  });
  it('başlamış işte başlama saati yazılmaz', () => {
    expect(uzunlar([is(1, 1, null, { state: 'paused', bas: '2026-12-24T07:00:00Z' })])).toEqual(['Planda 1.']);
  });
  it('Hazırlık öne ya da geri aldıysa, iş plana yeni girdiyse söylenir', () => {
    expect(uzunlar([is(2, 2, 1), is(1, 1, 2), is(3, 3)])).toEqual(['Hazırlık öne aldı (planda 2.)', 'Hazırlık geri aldı (planda 1.)', 'Plana yeni girdi (planda 3.)']);
  });
  it('kuyruk kaydı yokken sırayı kimin değiştirdiği uydurulmaz', () => {
    expect(uzunlar([is(2, 2), is(1, 1)])).toEqual(['Planda 2. · öne alındı', 'Planda 1. · geri alındı']);
  });
  it('planda olmayan ve planı başka kaynakta olan iş ayrı söylenir', () => {
    expect(uzunlar([is(1, null), is(2, null, 1), is(3, 3, null, { plan: { eslesiyor: false } })])).toEqual(['Planda yok', 'Planda yok; Hazırlık sıraladı', 'Sıra plandan gelmiyor']);
  });
  it('plan bilgisi olmayan işte cümle yoktur; biten iş sıraya sayılmaz', () => {
    const plansiz = { state: 'queued', pkg: { id: 'x', status: 'published' } };
    expect(siraNedenleri([plansiz], SIMDI).size).toBe(0);
    expect(uzunlar([is(2, 2, null, { state: 'done' }), is(1, 1)])).toEqual([null, 'Planda 1. · başlangıç 14:30']);
  });
});
