import { describe, expect, it } from 'vitest';
import { kalibrasyonOzeti } from './ppap-kurallari.ts';

// 4206 D2b: kalibrasyon sütununun tonu ve ek bilgisi.
describe('kalibrasyonOzeti', () => {
  it('tür eşleşmesinde ton geçerli alet oranına göredir: hepsi tamam, hiçbiri hata, bir kısmı uyarı', () => {
    expect(kalibrasyonOzeti({ eslesme: 'tur', toplam: 3, gecerli: 3 })).toEqual({ metin: '3/3 alet geçerli', ton: 'tamam', no: null, vade: null });
    expect(kalibrasyonOzeti({ eslesme: 'tur', toplam: 3, gecerli: 0 }).ton).toBe('hata');
    expect(kalibrasyonOzeti({ eslesme: 'tur', toplam: 3, gecerli: 2 }).ton).toBe('uyari');
  });
  it('tek alette durum, no ve gün.ay.yıl vade; kullanım dışı alette vade gösterilmez', () => {
    expect(kalibrasyonOzeti({ eslesme: 'alet', no: 'ORN-M-7', durum: 'yaklasan', vade: '2026-12-20' }))
      .toEqual({ metin: 'Vadesi yaklaşıyor', ton: 'uyari', no: 'ORN-M-7', vade: '20.12.2026' });
    expect(kalibrasyonOzeti({ eslesme: 'alet', no: 'ORN-M-8', durum: 'kullanim-disi', vade: '2026-12-20' }))
      .toEqual({ metin: 'Kullanım dışı', ton: 'pasif', no: 'ORN-M-8', vade: null });
    expect(kalibrasyonOzeti({ eslesme: 'alet', no: 'ORN-M-9', durum: 'kayit-yok', vade: null }).vade).toBeNull();
  });
  it('kayıtlı olmayan alet pasif tonla ve eksiz döner', () => {
    expect(kalibrasyonOzeti({ eslesme: 'yok' })).toEqual({ metin: 'Kayıtlı alet değil', ton: 'pasif', no: null, vade: null });
  });
});
