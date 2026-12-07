import { describe, expect, it } from 'vitest';
import { agirlikGirdisi, agirlikMetni, kalibrasyonOzeti, kisiUnvanMetni } from './ppap-kurallari.ts';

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

// 4206 D4: PSW bilgilerinin ağırlık girişi ve kişi metni.
describe('agirlikGirdisi', () => {
  it('virgül ondalık sayılır, boş null, 4 ondalığa kadar geçer', () => {
    expect(agirlikGirdisi(' 1,25 ')).toBe('1.25');
    expect(agirlikGirdisi('0.0001')).toBe('0.0001');
    expect(agirlikGirdisi('')).toBeNull();
  });
  it('sıfır, eksi, 5 ondalık, 9 tam basamak ve harf hatadır', () => {
    for (const m of ['0', '0,0000', '-1', '1.23456', '123456789', '1e3', 'ORN']) expect(agirlikGirdisi(m)).toBe('hata');
  });
  it('ağırlık metni gereksiz sıfırları atar; kişi metni görevsizde yalnız ad', () => {
    expect(agirlikMetni('1.2500')).toBe('1,25 kg');
    expect(agirlikMetni(null)).toBeNull();
    expect(kisiUnvanMetni('ORN-Ayse', 'Kalite sorumlusu')).toBe('ORN-Ayse (Kalite sorumlusu)');
    expect(kisiUnvanMetni('ORN-Ayse', null)).toBe('ORN-Ayse');
    expect(kisiUnvanMetni(null, 'X')).toBeNull();
  });
});
