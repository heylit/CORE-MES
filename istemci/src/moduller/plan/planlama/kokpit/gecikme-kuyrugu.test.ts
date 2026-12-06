import { describe, expect, it } from 'vitest';
import { gecikmeKuyrugu, kisaGecikme, kisaSure } from './gecikme-kuyrugu.ts';

describe('gecikme kuyruğu (4233 D1)', () => {
  it('kısa süre: gün aşağı yuvarlanır, gün altı saat, saat altı dakika', () => {
    expect(kisaSure(6 * 24 + 8.75)).toBe('6 gün');
    expect(kisaSure(24)).toBe('1 gün');
    expect(kisaSure(23.9)).toBe('1 gün');
    expect(kisaSure(23.5)).toBe('23 sa');
    expect(kisaSure(1)).toBe('1 sa');
    expect(kisaSure(0.5)).toBe('30 dk');
    expect(kisaSure(0.001)).toBe('1 dk');
    expect(kisaGecikme(6 * 24 + 8.75)).toBe('6 gün geç');
  });
  it('kuyruk yalnız bitiş terminden sonraysa; rozet kısa süre', () => {
    expect(gecikmeKuyrugu(100, 252.5)).toEqual({ bas: 100, son: 252.5, rozet: '+6 gün' });
    expect(gecikmeKuyrugu(100, 100)).toBeNull();
    expect(gecikmeKuyrugu(100, 90)).toBeNull();
    expect(gecikmeKuyrugu(null, 120)).toBeNull();
    expect(gecikmeKuyrugu(100, null)).toBeNull();
  });
});
