import { describe, expect, test } from 'vitest';
import type { PlanVerisi } from '../tipler.ts';
import { disKontrolIsi } from './kurallar.ts';

// 4362: dış kontrol adımı motorda fason gibi gün beklemesidir; fason planı, fiyatı ve eksiği onu fason işi saymaz. Sayfa motorunun hattı
// (~dis-kontrol) ve sunucu çözümünün adım başına kurduğu hat (disKontrol işaretli) aynı sayılır. Veriler uydurmadır.
describe('disKontrolIsi (4362)', () => {
  const D = { siparisler: [], tezgahlar: [], urunler: [], fasoncular: [{ id: '~50.o20', ad: 'Dış kontrol', disKontrol: true }, { id: '9', ad: 'ORN-FAS' }] } as unknown as PlanVerisi;
  test('dış kontrol hattı ve işaretli hat dış kontroldür; gerçek fasoncu ve iç iş değildir', () => {
    expect(disKontrolIsi(D, { m: '@~dis-kontrol', fas: true })).toBe(true);
    expect(disKontrolIsi(D, { m: '@~50.o20', fas: true })).toBe(true);
    expect(disKontrolIsi(D, { m: '@9', fas: true })).toBe(false);
    expect(disKontrolIsi(D, { m: '100', fas: false })).toBe(false);
  });
  // 4366 a: adımdan sonraki bekleme işlemi (hat ~bekleme ya da satinAlinmaz işaretli hat) de satın alınmaz.
  test('bekleme hattı satın alınmaz (4366 a)', () => {
    const B = { ...D, fasoncular: [...(D.fasoncular ?? []), { id: '~bk', ad: 'Bekleme', satinAlinmaz: true }] } as unknown as PlanVerisi;
    expect(disKontrolIsi(B, { m: '@~bekleme', fas: true })).toBe(true);
    expect(disKontrolIsi(B, { m: '@~bk', fas: true })).toBe(true);
    expect(disKontrolIsi(B, { m: '@9', fas: true })).toBe(false);
  });
});
