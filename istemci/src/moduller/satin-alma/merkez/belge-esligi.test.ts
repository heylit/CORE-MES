import { describe, expect, it } from 'vitest';
import { istekMetniDoldur as sunucudaDoldur, siparisEmriToplami as sunucudaToplam } from '#paylasilan/satin-alma-belgeleri.ts';
import { istekMetniDoldur } from './istek-formu.ts';
import { siparisEmriToplami } from './siparis-emri.ts';

// 4425 E5: e-postaya eklenen belgeyi sunucu `paylasilan/satin-alma-belgeleri.ts` ile üretir; basılan formdaki hesap ve yer tutucu
// kuralıyla aynı kalmalı (biri değişirse bu test düşer).
const KALEMLER = [
  { ad: 'A', kod: '', ek: [], miktar: 3, birim: 'adet', net: 0.335, teslim: '' },
  { ad: 'B', kod: '', ek: [], miktar: 1, birim: 'kg', net: 0.335, teslim: '' },
  { ad: 'C', kod: '', ek: [], miktar: 2.5, birim: 'm', net: 12.3456, teslim: '' },
];
describe('basılan form ile e-posta belgesi eşliği (4425)', () => {
  it.each([
    { kalemler: KALEMLER, nakliye: null, kdvOrani: 20 },
    { kalemler: KALEMLER, nakliye: 40.005, kdvOrani: 18 },
    { kalemler: KALEMLER, nakliye: null, kdvOrani: null },
    { kalemler: [...KALEMLER, { ...KALEMLER[0]!, net: null }], nakliye: 5, kdvOrani: 20 },
  ])('Sipariş Emri toplamı aynı (%#)', (g) => {
    expect(sunucudaToplam(g)).toEqual(siparisEmriToplami(g));
  });
  it('teklif formu yer tutucu kuralı aynı', () => {
    const metin = 'Sayın {YETKILI}\n{TALEP_NO} / {KONU}\nİhtiyaç {IHTIYAC}\n{BILINMEYEN} {FIRMA}';
    const d = { YETKILI: 'ORN Y', TALEP_NO: 'T-1', KONU: 'ORN konu', IHTIYAC: '', FIRMA: 'ORN Kurum' };
    expect(sunucudaDoldur(metin, d)).toBe(istekMetniDoldur(metin, d));
  });
});
