import { describe, expect, it } from 'vitest';
import { fasonAdetleri, fasonSatiriHatalari, firmada, gidisKalani } from './fason-satiri.ts';

const F = { gonderilebilir: 40, gonderilen: 10, donen: 2 };
const d = (giden: string, saglam: string, hurda: string) => ({ giden, saglam, hurda });

describe('Üretim akışı fason satırı (4560)', () => {
  it('önceki giden ve dönenden firmada kalan ve gönderilebilecek kalan', () => {
    expect(firmada(F)).toBe(8);
    expect(gidisKalani(F)).toBe(30);
    expect(firmada({ gonderilebilir: 0, gonderilen: 0, donen: 0 })).toBe(0);
  });
  it('boş hücre 0; tam sayı olmayan işaretlenir; hepsi 0 ise satır eksik', () => {
    expect(fasonAdetleri(d('5', '', ''))).toEqual({ giden: 5, saglam: 0, hurda: 0 });
    expect(fasonSatiriHatalari(d('2,5', '', '-1'), F)).toEqual({ giden: 'Tam sayı girin', hurda: 'Tam sayı girin' });
    expect(fasonSatiriHatalari(d('', '', ''), F)).toEqual({ giden: 'Giden ya da dönen girin' });
  });
  it('gidiş gönderilebilecek kalanı, dönüş firmada kalan + bu satırda gideni aşamaz (toplam korunur)', () => {
    expect(fasonSatiriHatalari(d('30', '38', ''), F)).toEqual({});
    expect(fasonSatiriHatalari(d('31', '', ''), F)).toEqual({ giden: 'En çok 30 gönderilebilir' });
    expect(fasonSatiriHatalari(d('', '7', '2'), F)).toEqual({ saglam: 'Dönen en çok 8 (firmada 8)' });
    expect(fasonSatiriHatalari(d('5', '12', '2'), F)).toEqual({ saglam: 'Dönen en çok 13 (firmada 8 + giden 5)' });
  });
});
