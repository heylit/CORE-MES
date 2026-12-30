import { describe, expect, it } from 'vitest';
import { fasonAdetleri, fasonFirmaHatasi, fasonSatiriHatalari, firmada, gidisKalani, siparisFirmaNotu } from './fason-satiri.ts';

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
    expect(fasonSatiriHatalari(d('', '', ''), F, false), 'kapalı kutuya imleç gidemez').toEqual({ saglam: 'Dönen adedi girin' });
  });
  it('gönderilebilir aşımı ve firmada kalandan çok dönen sağlam hata değil (sunucu sorar); hurda firmada kalan + bu satırda gideni aşamaz', () => {
    expect(fasonSatiriHatalari(d('30', '38', ''), F)).toEqual({});
    expect(fasonSatiriHatalari(d('31', '', ''), F)).toEqual({});
    expect(fasonSatiriHatalari(d('', '7', '2'), F)).toEqual({});
    expect(fasonSatiriHatalari(d('5', '14', ''), F)).toEqual({});
    expect(fasonSatiriHatalari(d('', '1', '9'), F)).toEqual({ hurda: 'Hurda en çok 8 (firmada 8)' });
    expect(fasonSatiriHatalari(d('5', '', '14'), F)).toEqual({ hurda: 'Hurda en çok 13 (firmada 8 + giden 5)' });
    expect(fasonSatiriHatalari(d('', '1', ''), { ...F, donen: 10 })).toEqual({ saglam: 'Firmada dönecek parça yok' });
  });
});

describe('Üretim akışı fason satırında firma (4668 D1)', () => {
  it('kayıtsız sipariş tedarikçisi adıyla söylenir; kayıtlıda ve siparişsizde not yok', () => {
    expect(siparisFirmaNotu({ no: 'SP-1', firmaId: null, tedarikciAdi: 'ORN Tedarik' })).toBe("SP-1 tedarikçisi 'ORN Tedarik' kayıtlı firma değil.");
    expect(siparisFirmaNotu({ no: null, firmaId: null, tedarikciAdi: null })).toBe('Sipariş tedarikçisi kayıtlı firma değil.');
    expect(siparisFirmaNotu({ no: 'SP-1', firmaId: 8, tedarikciAdi: null })).toBeNull();
    expect(siparisFirmaNotu(null)).toBeNull();
  });
  it('gidiş firma ister; işaretsiz firma onay ister; gidişsiz satır sormaz', () => {
    const isaretsiz = { id: '61', ad: 'ORN', fason: false, isaretle: false };
    expect(fasonFirmaHatasi(5, null)).toBe('Firma seçin');
    expect(fasonFirmaHatasi(5, isaretsiz)).toBe('Fason olarak işaretleme onayı gerekir');
    expect(fasonFirmaHatasi(5, { ...isaretsiz, isaretle: true })).toBeNull();
    expect(fasonFirmaHatasi(5, { ...isaretsiz, fason: true })).toBeNull();
    expect(fasonFirmaHatasi(0, null)).toBeNull();
  });
});
