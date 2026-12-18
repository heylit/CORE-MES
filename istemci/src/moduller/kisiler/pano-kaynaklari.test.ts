import { describe, expect, it } from 'vitest';
import { anaSayfaKaynaklari, eksikBilgiKalemi } from './pano-kaynaklari.tsx';

describe('personel rol panosu kaynağı (4594 D6)', () => {
  it('eksik bilgili personel haftalık iş; ayrıntıda eksik türleri', () => {
    const k = eksikBilgiKalemi({ eksik: 3, sicilsiz: 2, gorevsiz: 1 });
    expect(k.map((x) => [x.anahtar, x.aciliyet, x.ayrinti])).toEqual([['eksik-bilgi', 'hafta', '2 sicil no, 1 görev boş']]);
    expect(eksikBilgiKalemi({ eksik: 0, sicilsiz: 0, gorevsiz: 0 })).toEqual([]);
  });

  it('eksiği yalnız kişi yazabilen görür', () => {
    expect(anaSayfaKaynaklari.map((k) => k.islem)).toEqual(['kisiler.yaz']);
  });
});
