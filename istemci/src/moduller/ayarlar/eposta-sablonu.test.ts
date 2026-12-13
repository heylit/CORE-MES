import { describe, expect, it } from 'vitest';
import { belgeSablonuDoldur } from '#paylasilan/sozlesme/belge-eposta-sabitleri.ts';

// 4425 E4: şablon yer tutucuları ekranda yazıldığı gibi doldurulur (gönderim penceresi ve sunucu aynı işlevi kullanır).
describe('belge şablonu doldurma (4425)', () => {
  it('bilinen yer tutucular değerle, değeri olmayanlar boşla dolar', () => {
    const metin = belgeSablonuDoldur('Sayın {tedarikçi}, {RFQ no} için son gün {son gün}. {gönderen} / {kurum}', {
      '{tedarikçi}': 'ORN-TED-01', '{RFQ no}': 'RFQ-ORN-7', '{gönderen}': 'Örnek Satınalma', '{kurum}': null,
    });
    expect(metin).toBe('Sayın ORN-TED-01, RFQ-ORN-7 için son gün . Örnek Satınalma / ');
  });

  it('bilinmeyen yer tutucu ve süslü parantezli başka metin olduğu gibi kalır', () => {
    expect(belgeSablonuDoldur('{bilinmeyen} {sipariş no} {}', { '{sipariş no}': 'SS-ORN-1' })).toBe('{bilinmeyen} SS-ORN-1 {}');
  });

  it('değer içindeki yer tutucu ikinci kez doldurulmaz', () => {
    expect(belgeSablonuDoldur('{tedarikçi} {kurum}', { '{tedarikçi}': '{kurum}', '{kurum}': 'ORN Kurum' })).toBe('{kurum} ORN Kurum');
  });
});
