import { describe, expect, it } from 'vitest';
import { esikDenetimi, esikGovdesi, esikMetni, esikNormal } from './onay-esigi.ts';

describe('3972 onay eşiği alanı', () => {
  it('Türkçe yazım sunucu biçimine döner; boş alan null (onay istenmez)', () => {
    expect(esikNormal('1.500,50')).toBe('1500.50');
    expect(esikNormal(' 2500 ')).toBe('2500');
    expect(esikNormal('2500.5')).toBe('2500.5');
    expect(esikNormal('12.500.000')).toBe('12500000');
    expect(esikNormal('')).toBeNull();
    expect(esikGovdesi({ esikOdeme: '1.000', esikIptal: '', esikEsitleme: '250,75' }, 3)).toEqual({ surum: 3, esikOdeme: '1000', esikIptal: null, esikEsitleme: '250.75' });
  });

  it('sıfır, eksi, üç ondalık ve metin reddedilir; alan adıyla döner', () => {
    expect(esikDenetimi({ esikOdeme: '0', esikIptal: '-5', esikEsitleme: '1,234' })).toEqual({
      esikOdeme: expect.any(String), esikIptal: expect.any(String), esikEsitleme: expect.any(String),
    });
    expect(esikDenetimi({ esikOdeme: 'bin', esikIptal: '', esikEsitleme: '900' })).toEqual({ esikOdeme: expect.any(String) });
    expect(esikDenetimi({ esikOdeme: '1500', esikIptal: '1.500,25', esikEsitleme: '' })).toEqual({});
  });

  it('sunucu değeri alanda kuruşsuz görünür, kuruş varsa korunur', () => {
    expect(esikMetni('1500.00')).toBe('1500');
    expect(esikMetni('1500.50')).toBe('1500.50');
    expect(esikMetni(null)).toBe('');
  });
});
