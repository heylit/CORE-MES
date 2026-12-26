import { describe, expect, it } from 'vitest';
import { genelGiderOrani, maliyetBaglami, siparisMaliyeti } from '../maliyet/kurallar.ts';
import { ornekCalisma } from '../maliyet/test-verisi.ts';
import { saatiSabitle } from '../test-saati.ts';

saatiSabitle(() => ornekCalisma());

// Sunucu oranın gizli olduğu ayda genelGider null ve genelGiderGizli true yazar (2668 a).
const gizliAy = () => ornekCalisma({ D: { planTL: { genelGider: null, genelGiderGizli: true }, maliyetSis: { kip: 'tek', kalemler: [] } } });
const acikAy = () => ornekCalisma({ D: { planTL: { genelGider: 120 }, maliyetSis: { kip: 'tek', kalemler: [] } } });

describe('gizli genel gider (2674, 2677 b)', () => {
  it('gizli ayda oran 0 sayılır, bilinmez sayılmaz; sipariş maliyeti gizli işaretlidir', () => {
    const c = gizliAy();
    const b = maliyetBaglami(c); const s = c.D.siparisler[0];
    if (!b || !s) throw new Error('bağlam yok');
    expect(genelGiderOrani(c.D)).toBe(0);
    const m = siparisMaliyeti(b, s);
    expect(m?.gg).toBe(0);
    expect(m?.ggGizli).toBe(true);
  });

  it('açık ayda (alan yok) eski davranış: tek oran kullanılır, gizli işareti yok', () => {
    const c = acikAy();
    const b = maliyetBaglami(c); const s = c.D.siparisler[0];
    if (!b || !s) throw new Error('bağlam yok');
    expect(genelGiderOrani(c.D)).toBe(120);
    expect(siparisMaliyeti(b, s)?.ggGizli).toBe(false);
  });

  it('kalem kipinde de gizli ayda tezgâh oranı 0 sayılır (2668 a, Maliyet M3)', () => {
    const ms = { kip: 'kalem', kalemler: [{ id: 'K1', ad: 'Kira', tur: 'kira', aylik: 3000, anahtar: 'esit', kapsam: '' }], tez: { T1: { bedel: 120000, omur: 10 }, T2: { bedel: 60000, omur: 10 } } };
    const c = ornekCalisma({ D: { planTL: { genelGider: null, genelGiderGizli: true }, maliyetSis: ms } });
    const b = maliyetBaglami(c); const s = c.D.siparisler[0];
    if (!b || !s) throw new Error('bağlam yok');
    expect(b.G.tez.some((z) => (z.oran ?? 0) > 0)).toBe(true);
    expect(genelGiderOrani(c.D)).toBe(0);
    const m = siparisMaliyeti(b, s);
    expect(m?.gg).toBe(0);
    expect(m?.ggGizli).toBe(true);
  });
});
