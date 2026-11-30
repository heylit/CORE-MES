import { describe, expect, it } from 'vitest';
import { aralikGunu, gecerliTarih, ayBasligi, ayEkle, ayIzgarasi, gunDurumu, gunSec } from './tarih-araligi.ts';

describe('tarih aralığı (4022)', () => {
  it('ilk tık başlangıç, ikinci tık bitiş; tam aralıkta ya da geriye tıklayınca yeniden başlar', () => {
    let a = gunSec({ baslangic: '', bitis: '' }, '2026-12-03');
    expect(a).toEqual({ baslangic: '2026-12-03', bitis: '' });
    a = gunSec(a, '2026-12-10');
    expect(a).toEqual({ baslangic: '2026-12-03', bitis: '2026-12-10' });
    expect(gunSec(a, '2026-12-05')).toEqual({ baslangic: '2026-12-05', bitis: '' });
    expect(gunSec({ baslangic: '2026-12-03', bitis: '' }, '2026-12-01')).toEqual({ baslangic: '2026-12-01', bitis: '' });
    expect(gunSec({ baslangic: '2026-12-03', bitis: '' }, '2026-12-03')).toEqual({ baslangic: '2026-12-03', bitis: '2026-12-03' });
  });

  it('uçlar ve aradaki günler işaretlenir; ters aralık vurgulanmaz; önizleme yalnız bitiş yokken', () => {
    const a = { baslangic: '2026-12-03', bitis: '2026-12-05' };
    expect(['2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06'].map((g) => gunDurumu(a, g)))
      .toEqual([null, 'baslangic', 'arada', 'bitis', null]);
    expect(gunDurumu({ baslangic: '2026-12-03', bitis: '2026-12-03' }, '2026-12-03')).toBe('tek');
    expect(gunDurumu({ baslangic: '2026-12-05', bitis: '2026-12-03' }, '2026-12-04')).toBeNull();
    expect(gunDurumu({ baslangic: '2026-12-03', bitis: '' }, '2026-12-04', '2026-12-06')).toBe('arada');
    expect(gunDurumu({ baslangic: '2026-12-03', bitis: '' }, '2026-12-02', '2026-12-01')).toBeNull();
    expect(gunDurumu({ baslangic: '2026-12-03', bitis: '' }, '2026-12-03', '2026-12-01')).toBe('baslangic');
    expect(gunDurumu({ baslangic: '2026-12-03', bitis: '2026-12-04' }, '2026-12-05', '2026-12-08')).toBeNull();
  });

  it('ay ızgarası pazartesiden başlar ve 42 gündür; ay geçişi yıl sınırını aşar', () => {
    const g = ayIzgarasi('2026-12-15');
    expect(g).toHaveLength(42);
    expect(g[0]).toBe('2026-11-30');
    expect(ayEkle('2026-12-15', 1)).toBe('2027-01-01');
    expect(ayEkle('2026-01-31', -1)).toBe('2025-12-01');
    expect(ayBasligi('2027-01-01')).toBe('Ocak 2027');
  });

  it('takvimde olmayan gün geçersizdir', () => {
    expect(gecerliTarih('2026-02-28')).toBe(true);
    expect(gecerliTarih('2026-02-30')).toBe(false);
    expect(gecerliTarih('2026-13-01')).toBe(false);
    expect(gunDurumu({ baslangic: '2026-02-30', bitis: '' }, '2026-03-02')).toBeNull();
  });

  it('gün sayısı iki uç dahildir; eksik ya da ters aralıkta null', () => {
    expect(aralikGunu({ baslangic: '2026-12-03', bitis: '2026-12-05' })).toBe(3);
    expect(aralikGunu({ baslangic: '2026-12-03', bitis: '' })).toBeNull();
    expect(aralikGunu({ baslangic: '2026-12-05', bitis: '2026-12-03' })).toBeNull();
  });
});
