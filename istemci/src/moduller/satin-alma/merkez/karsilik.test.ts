import { describe, expect, it } from 'vitest';
import { karsiBirim, karsiTutar, kisaPara, toplamMetni, type Karsilik } from './karsilik.ts';
import type { Currency } from './tipler.ts';

const k = (secili: Currency, kurlar: Partial<Record<Currency, number>>, yaklasik = false): Karsilik => ({ secili, kuru: (c) => (c === 'TRY' ? 1 : kurlar[c] ?? null), notu: (c) => c, yaklasik: () => yaklasik });

describe('5670: parantezdeki karşılık', () => {
  it('TL tutarda dolar, dövizde TL; başka para seçilince o', () => {
    expect([karsiBirim('TRY', 'TRY'), karsiBirim('USD', 'TRY'), karsiBirim('TRY', 'EUR'), karsiBirim('EUR', 'EUR')]).toEqual(['USD', 'TRY', 'EUR', 'TRY']);
    expect(karsiTutar(11340, 'USD', k('TRY', { USD: 45 }))!.metin).toBe('11.340 ₺');
    expect(toplamMetni(45000, k('TRY', { USD: 45 }))).toBe('45.000 ₺ (1.000 $)');
  });
  it('seçilen paranın kuru yoksa kendiliğinden olana dönülür; hiç kur yoksa sayı uydurulmaz', () => {
    expect(karsiTutar(90, 'TRY', k('EUR', { USD: 45 }))!.metin).toBe('2,00 $');
    expect(karsiTutar(90, 'TRY', k('TRY', {}))).toBeNull();
    expect(toplamMetni(90, k('TRY', {}))).toBe('90 ₺');
  });
  it('güncel kurla yazılan karşılık yaklaşık olduğunu söyler; kuruş yalnız küçük tutarda yazar', () => {
    expect(karsiTutar(45000, 'TRY', k('TRY', { USD: 45 }, true))!.metin).toBe('≈ 1.000 $');
    expect([kisaPara(99.5, 'TRY'), kisaPara(1234.56, 'TRY')]).toEqual(['99,50 ₺', '1.235 ₺']);
  });
});
