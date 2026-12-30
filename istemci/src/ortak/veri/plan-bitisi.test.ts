import { describe, expect, it } from 'vitest';
import { planBitisiNedeni } from './plan-bitisi.ts';

describe('planlanan bitişi bilinmeyen emrin nedeni (5657)', () => {
  it('eksik adım, bilinmeyen dönüş, ikisi birden; nedeni yoksa null', () => {
    expect(planBitisiNedeni({ planEksikAdim: 2, planDonusuBilinmiyor: true })).toBe('2 adım planda değil; fasondan dönüş tarihi belli değil');
    expect(planBitisiNedeni({ planEksikAdim: 0, planDonusuBilinmiyor: true })).toBe('Fasondan dönüş tarihi belli değil');
    expect(planBitisiNedeni({ planEksikAdim: 1 })).toBe('1 adım planda değil');
    expect(planBitisiNedeni({})).toBeNull();
  });
});
