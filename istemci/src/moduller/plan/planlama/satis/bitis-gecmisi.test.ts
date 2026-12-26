import { describe, expect, it } from 'vitest';
import { calismaOku } from '../durum.ts';
import type { PlanlamaCalismasi } from '../tipler.ts';
import { bitisAkisi, farkYaz, gecmisOku, oncekineGore, planAdi, tabanMs, tarihSaatYaz } from './bitis-gecmisi.ts';

// Veri uydurmadır. Plan 2026-03-02 (pazartesi) 00:00'da başlar; saat ekseni o andan saattir.
const kayit = (C: number, t: number, kim = 'A', kaynak = 'plan') => ({ C, t, kaynak, kim });
function ornekCalisma(ek: Record<string, unknown> = {}): PlanlamaCalismasi {
  const c = calismaOku({
    surum: 2, dataVer: 3,
    D: { meta: { baslangic: '2026-03-02' }, urunler: [], tezgahlar: [], siparisler: [{ id: 'S1' }, { id: 'S2' }, { id: 'S3' }, { id: 'S4', havuz: true }, { id: 'S5' }] },
    plan: { dataVer: 3, ops: {}, J: { S1: { C: 20, T: 0 }, S2: { C: 26, T: 6 }, S3: { C: 200, T: 0 }, S4: { C: 5, T: 0 } } },
    sevkIz: {
      S1: [kayit(18, 1), kayit(22, 3, 'B'), kayit(20, 5, 'C', 'elle')], S2: 'bozuk', S3: [kayit(200, 4)],
      S4: [kayit(4, 1), kayit(5, 9)], S5: [kayit(4, 1), kayit(5, 9)],
    },
    ...ek,
  });
  if (!c) throw new Error('ornek okunamadi');
  return c;
}

describe('bitiş geçmişi', () => {
  it('başlangıç günü ve saat çevirisi motorla aynı (UTC duvar saati)', () => {
    const taban = tabanMs(ornekCalisma())!;
    expect(taban).toBe(Date.UTC(2026, 2, 2));
    expect(tabanMs(ornekCalisma({ D: { siparisler: [], urunler: [], tezgahlar: [] } }))).toBeNull();
    expect([tarihSaatYaz(taban, 26.5), tarihSaatYaz(taban, null)]).toEqual(['03.03 Sal 02:30', '—']);
  });

  it('bozuk kayıt okunmaz; plan adları ve bir önceki plana göre fark', () => {
    const c = ornekCalisma(); const l = gecmisOku(c, 'S1');
    expect(gecmisOku(c, 'S2')).toEqual([]);
    expect(l.map((_, i) => planAdi(l, i))).toEqual(['İlk plan', 'Ertelenmiş plan 1', 'Öne çekilmiş plan 2']);
    expect(l.map((_, i) => oncekineGore(l, i))).toEqual([null, 4, -2]);
    expect([farkYaz(1.25), farkYaz(-2)]).toEqual(['+1,3 sa', '−2 sa']);
  });

  it('akış en yeniden eskiye; ilk plan, plana alınmamış ve planda yeri olmayan emir girmez', () => {
    expect(bitisAkisi(ornekCalisma())!.satirlar.map((x) => [x.id, x.ad, x.fark, x.kayit.kim])).toEqual([['S1', 'Öne çekilmiş plan 2', -2, 'C'], ['S1', 'Ertelenmiş plan 1', 4, 'B']]);
  });

  it('plan ya da başlangıç günü yoksa null', () => {
    expect(bitisAkisi(ornekCalisma({ plan: null }))).toBeNull();
    expect(bitisAkisi(ornekCalisma({ D: { siparisler: [], urunler: [], tezgahlar: [] } }))).toBeNull();
  });
});
