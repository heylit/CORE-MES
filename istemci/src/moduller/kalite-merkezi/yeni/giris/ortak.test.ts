import { describe, expect, it } from 'vitest';
import { olcumSinirHatasi, olcumSinirSonucu } from './ortak.ts';

// 4645: ölçüm sonucu sınırdan; sınır dahil uygun, virgül ondalık; sınır ya da ölçülen sayı değilse elle seçilir (null).
describe('olcumSinirSonucu', () => {
  it('sınıra eşit ölçüm uygun, dışı uygun değil', () => {
    expect(olcumSinirSonucu({ alt: '39,95', ust: '40,05', olculen: '39,95' })).toBe('uygun');
    expect(olcumSinirSonucu({ alt: '39,95', ust: '40,05', olculen: '40,05' })).toBe('uygun');
    expect(olcumSinirSonucu({ alt: '39,95', ust: '40,05', olculen: '39,94' })).toBe('uygun_degil');
    expect(olcumSinirSonucu({ alt: '39,95', ust: '40,05', olculen: '40,06' })).toBe('uygun_degil');
  });
  it('tek sınır yeter; sınırsız ya da sayısız ölçüm elle seçilir', () => {
    expect(olcumSinirSonucu({ alt: '', ust: '5', olculen: '5' })).toBe('uygun');
    expect(olcumSinirSonucu({ alt: '10', ust: '', olculen: '9.9' })).toBe('uygun_degil');
    expect(olcumSinirSonucu({ alt: '', ust: '', olculen: '30' })).toBeNull();
    expect(olcumSinirSonucu({ alt: '1', ust: '2', olculen: 'iyi' })).toBeNull();
  });
  it('ters ya da sayı olmayan sınır hatadır', () => {
    expect(olcumSinirHatasi({ alt: '2', ust: '1' })).toBe('Alt sınır üst sınırdan büyük.');
    expect(olcumSinirHatasi({ alt: 'a', ust: '' })).toBe('Sınır sayı olmalı.');
    expect(olcumSinirHatasi({ alt: '1', ust: '1' })).toBeNull();
  });
});
