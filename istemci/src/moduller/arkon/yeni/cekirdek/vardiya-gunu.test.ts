import { describe, expect, it } from 'vitest';
import type { Shift } from './tipler.ts';
import { anlikVardiya, vardiyaPencereleri } from './vardiya.ts';

// 3921-2: vardiya gün taşıyorsa yalnız o hafta günlerinde başlar; Pazar 21:03'te hafta içi akşam vardiyası yazılmaz.
const AKSAM: Shift = { name: 'ORN-Akşam', start: '16:00', end: '00:00', breaks: [], days: [1, 2, 3, 4, 5] };
const GECE: Shift = { name: 'ORN-Gece', start: '22:00', end: '06:00', breaks: [], days: [5] };
const saat = (y: number, a: number, g: number, s: number, d: number): number => new Date(y, a - 1, g, s, d).getTime();

describe('vardiya günleri (3921-2)', () => {
  it('kapalı günde vardiya yazılmaz; açık günde yazılır; gün taşımayan vardiya her gün açıktır', () => {
    // 2026-11-29 pazardır, 2026-11-30 pazartesi.
    expect(anlikVardiya(saat(2026, 11, 29, 21, 3), [AKSAM], {})).toMatchObject({ label: 'Vardiya dışı', tanimsiz: false });
    expect(anlikVardiya(saat(2026, 11, 30, 21, 3), [AKSAM], {}).name).toBe('ORN-Akşam');
    const { days: _, ...gunsuz } = AKSAM;
    expect(anlikVardiya(saat(2026, 11, 29, 21, 3), [gunsuz], {}).name).toBe('ORN-Akşam');
  });
  it('gece yarısını geçen vardiya başladığı günün kuralına bakar', () => {
    // Cuma 22:00 başlayan gece, cumartesi 03:00'te sürer; cumartesi 22:00'de başlamaz.
    expect(anlikVardiya(saat(2026, 11, 28, 3, 0), [GECE], {}).name).toBe('ORN-Gece');
    expect(anlikVardiya(saat(2026, 11, 28, 23, 0), [GECE], {}).label).toBe('Vardiya dışı');
  });
  it('pencereler kapalı günde açılmaz', () => {
    const l = vardiyaPencereleri(saat(2026, 11, 27, 0, 0), saat(2026, 12, 1, 0, 0), [AKSAM], {});
    expect(l.map((w) => new Date(w.s).getDate())).toEqual([27, 30]);
  });
});
