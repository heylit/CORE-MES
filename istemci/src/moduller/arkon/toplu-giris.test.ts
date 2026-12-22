import { describe, expect, it } from 'vitest';
import { topluGirisBuyukMu, topluGirisHatasi, topluGirisSayilari } from '../../../../arkon/web/src/data/toplu-giris.ts';

// Kart #1046: operatör bir seferde N sağlam ve N hurda girer; olağan sayım olarak yazılır.
describe('Arkon terminali toplu giriş', () => {
  it('izinli: sağlam, hurda ve nedeniyle ya da yalnız biri', () => {
    expect(topluGirisHatasi({ saglam: 12, hurda: 3, neden: 'H-01' }, 40)).toBeNull();
    expect(topluGirisHatasi({ saglam: 40, hurda: 0, neden: null }, 40)).toBeNull();
    expect(topluGirisHatasi({ saglam: 0, hurda: 2, neden: 'H-02' }, 0)).toBeNull();
  });

  it('reddedilen: nedensiz hurda, 0 adet, tam sayı olmayan ya da eksi adet, kalanı aşan sağlam', () => {
    expect(topluGirisHatasi({ saglam: 5, hurda: 2, neden: null }, 40)).toMatch(/Hurda nedeni/);
    expect(topluGirisHatasi({ saglam: 5, hurda: 2, neden: '' }, 40)).toMatch(/Hurda nedeni/);
    expect(topluGirisHatasi({ saglam: 0, hurda: 0, neden: null }, 40)).toMatch(/adet girin/);
    expect(topluGirisHatasi({ saglam: 2.5, hurda: 0, neden: null }, 40)).toMatch(/tam sayı/);
    expect(topluGirisHatasi({ saglam: -3, hurda: 0, neden: null }, 40)).toMatch(/tam sayı/);
    expect(topluGirisHatasi({ saglam: Number.NaN, hurda: 1, neden: 'H-01' }, 40)).toMatch(/tam sayı/);
    expect(topluGirisHatasi({ saglam: 41, hurda: 0, neden: null }, 40)).toMatch(/kalan 40/);
  });

  it('girilen metin sayıya çevrilir: boş alan 0, harf ya da ondalık geçersiz kalır', () => {
    expect(topluGirisSayilari('12', '')).toEqual({ saglam: 12, hurda: 0 });
    expect(topluGirisSayilari(' 7 ', '3')).toEqual({ saglam: 7, hurda: 3 });
    expect(Number.isInteger(topluGirisSayilari('1,5', '0').saglam)).toBe(false);
    expect(Number.isInteger(topluGirisSayilari('a', '0').saglam)).toBe(false);
  });

  it('4675: büyük giriş yalnız hedefi 20 adetten ve yüzde 10undan çok aşan girişte', () => {
    const buyuk = (giris: number, hedef: number, sayilan = 0) => topluGirisBuyukMu({ saglam: giris, hurda: 0 }, { hedef, sayilan });
    expect(buyuk(5000, 20)).toBe(true);
    expect(buyuk(40, 20)).toBe(false);
    expect(buyuk(41, 20)).toBe(true);
    expect(buyuk(1100, 1000)).toBe(false);
    expect(buyuk(1101, 1000)).toBe(true);
    // Hatalı adet de sayılır.
    expect(topluGirisBuyukMu({ saglam: 0, hurda: 500 }, { hedef: 20, sayilan: 0 })).toBe(true);
    // Hedef önceden aşılmışsa olağan küçük giriş sorulmaz.
    expect(buyuk(5, 20, 300)).toBe(false);
    expect(buyuk(21, 20, 300)).toBe(true);
    // Hedefsiz iş: sayaca göre.
    expect(buyuk(20, 0)).toBe(false);
    expect(buyuk(21, 0)).toBe(true);
    expect(buyuk(50, 0, 1000)).toBe(false);
  });
});
