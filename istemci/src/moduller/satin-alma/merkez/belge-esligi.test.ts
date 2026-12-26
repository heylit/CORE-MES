import { describe, expect, it } from 'vitest';
import { istekMetniDoldur as sunucudaDoldur } from '#paylasilan/satin-alma-belgeleri.ts';
import { istekMetniDoldur } from './istek-formu.ts';

// 4425 E5: e-postaya eklenen belgeyi sunucu `paylasilan/satin-alma-belgeleri.ts` ile üretir; basılan formdaki yer tutucu kuralıyla aynı
// kalmalı (biri değişirse bu test düşer). Sipariş Emri'nin hesabı zaten tek işlevdir (siparisEmriToplami).
describe('basılan form ile e-posta belgesi eşliği (4425)', () => {
  it('teklif formu yer tutucu kuralı aynı', () => {
    const metin = 'Sayın {YETKILI}\n{TALEP_NO} / {KONU}\nİhtiyaç {IHTIYAC}\n{BILINMEYEN} {FIRMA}';
    const d = { YETKILI: 'ORN Y', TALEP_NO: 'T-1', KONU: 'ORN konu', IHTIYAC: '', FIRMA: 'ORN Kurum' };
    expect(sunucudaDoldur(metin, d)).toBe(istekMetniDoldur(metin, d));
  });
});
