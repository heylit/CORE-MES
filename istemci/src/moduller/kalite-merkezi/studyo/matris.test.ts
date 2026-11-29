import { describe, expect, it } from 'vitest';
import type { KmResim } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import { karakteristikGovdesi, matrisKur, matrisSuz, taslakDegisti, taslakKur } from './matris.ts';

// Uydurma deneme verisi: üç balon (biri CC, biri kritik işaretli, biri sıradan), iki operasyon.
const balon = (no: number, o: Record<string, unknown> = {}) => ({ id: no, no, nominal: `Ø${String(no)}0`, tolerans: null, kritik: false, sinif: null, olusturanOperasyonId: null, ...o });
const resim = (gruplar: unknown[]) => ({
  balonlar: [balon(3), balon(1, { sinif: 'CC', olusturanOperasyonId: 10 }), balon(2, { kritik: true })], gruplar,
} as unknown as KmResim);
const rota = [{ operasyonId: 10, opNo: 10 }, { operasyonId: 20, opNo: 20 }];

describe('Karakteristik matrisi (3848-1)', () => {
  it('KM-M1 hücre oluşturur, kontrol ya da ikisi; özel = sınıflı ya da kritik; satırlar numara sırasında', () => {
    const m = matrisKur(resim([{ id: 1, ad: 'A', balonlar: [1, 3], operasyonlar: [{ operasyonId: 10, opNo: 10 }] }]), rota);
    expect(m.satirlar.map((s) => [s.no, s.ozel, s.hucreler.get(10), s.hucreler.get(20)])).toEqual([
      [1, true, 'ikisi', null], [2, true, null, null], [3, false, 'kontrol', null],
    ]);
    expect([m.atamaVar, m.ozelSayisi, m.kontrolsuzSayisi, m.eksikSayisi]).toEqual([true, 2, 1, 1]);
    expect(m.satirlar.find((s) => s.no === 2)?.kontrolsuz).toBe(true);
  });

  it('KM-M2 hiçbir operasyona grup bağlı değilse kontrol bilinmez: kontrolsüz uyarısı çıkmaz', () => {
    const m = matrisKur(resim([{ id: 1, ad: 'A', balonlar: [1, 2, 3], operasyonlar: [] }]), rota);
    expect([m.atamaVar, m.kontrolsuzSayisi]).toEqual([false, 0]);
    expect(m.satirlar[0]?.hucreler.get(10)).toBe('olusturur');
  });

  it('KM-M5 oluşturan operasyon rotada yoksa (rota değişti) satır uyarı taşır, hücre çizilmez', () => {
    const m = matrisKur(resim([]), [{ operasyonId: 20, opNo: 20 }]);
    expect(m.satirlar.map((s) => [s.no, s.olusturanRotadaYok, s.hucreler.get(20)])).toEqual([[1, true, null], [2, false, null], [3, false, null]]);
    expect([m.eksikSayisi, matrisSuz(m, 'eksik').map((s) => s.no)]).toEqual([1, [1]]);
  });

  it('KM-M3 süzgeç: eksikler yalnız kontrolsüz özel, özel yalnız özel, hepsi hepsi', () => {
    const m = matrisKur(resim([{ id: 1, ad: 'A', balonlar: [1], operasyonlar: [{ operasyonId: 20, opNo: 20 }] }]), rota);
    expect(matrisSuz(m, 'eksik').map((s) => s.no)).toEqual([2]);
    expect(matrisSuz(m, 'ozel').map((s) => s.no)).toEqual([1, 2]);
    expect(matrisSuz(m, 'hepsi').map((s) => s.no)).toEqual([1, 2, 3]);
  });

  it('KM-M4 taslak kayıtlı hâlden kurulur; gövde yalnız dolu satırları taşır', () => {
    const r = resim([]);
    const t = taslakKur(r);
    expect(taslakDegisti(r, t)).toBe(false);
    const d = t.map((x) => (x.no === 3 ? { ...x, sinif: 'SC' as const } : x.no === 1 ? { ...x, sinif: null, olusturanOperasyonId: null } : x));
    expect(taslakDegisti(r, d)).toBe(true);
    expect(karakteristikGovdesi(5, 2, d)).toEqual({ surum: 5, planSurum: 2, karakteristikler: [{ no: 3, sinif: 'SC', olusturanOperasyonId: null }] });
  });
});
