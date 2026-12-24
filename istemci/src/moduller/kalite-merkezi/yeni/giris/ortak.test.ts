import { describe, expect, it } from 'vitest';
import type { KmGirisKaydi, KmIadeKarari, KmIadeKararSatiri } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { bosIadeSatiri, gkkSonucu, iadeKalani, iadeKarariIhlali, olcumSinirHatasi, olcumSinirSonucu, yenidenKontrolIhlali } from './ortak.ts';

// 4645: ölçüm sonucu sınırdan; sınır dahil uygun, virgül ondalık; sınır ya da ölçülen sayı değilse elle seçilir (null).
describe('olcumSinirSonucu', () => {
  it('sınıra eşit ölçüm uygun, dışı uygun değil', () => {
    expect(olcumSinirSonucu({ alt: '39,95', ust: '40,05', olculen: '39,95' })).toBe('uygun');
    expect(olcumSinirSonucu({ alt: '39,95', ust: '40,05', olculen: '40,05' })).toBe('uygun');
    expect(olcumSinirSonucu({ alt: '39,95', ust: '40,05', olculen: '39,94' })).toBe('uygun_degil');
    expect(olcumSinirSonucu({ alt: '39,95', ust: '40,05', olculen: '40,06' })).toBe('uygun_degil');
  });
  it('tek sınır yeter; sınırsız ya da sayısız ölçüm elle seçilir', () => {
    expect(olcumSinirSonucu({ alt: '', ust: '5', olculen: '5' })).toBe('uygun');
    expect(olcumSinirSonucu({ alt: '10', ust: '', olculen: '9.9' })).toBe('uygun_degil');
    expect(olcumSinirSonucu({ alt: '', ust: '', olculen: '30' })).toBeNull();
    expect(olcumSinirSonucu({ alt: '1', ust: '2', olculen: 'iyi' })).toBeNull();
  });
  it('ters ya da sayı olmayan sınır hatadır', () => {
    expect(olcumSinirHatasi({ alt: '2', ust: '1' })).toBe('Alt sınır üst sınırdan büyük.');
    expect(olcumSinirHatasi({ alt: 'a', ust: '' })).toBe('Sınır sayı olmalı.');
    expect(olcumSinirHatasi({ alt: '1', ust: '1' })).toBeNull();
  });
});

describe('müşteri iadesinin adetli kararı (4892)', () => {
  const satir = (karar: KmIadeKarari | null, miktar: string | null, saglam: string | null = null): KmIadeKararSatiri =>
    ({ id: 1, asama: karar === null ? 'yeniden_kontrol' : 'karar', karar, miktar, saglam, hatali: karar === null ? '0' : null, irsaliyeNo: null, not: null, kisiAd: null, zaman: '2026-12-23T09:00:00.000Z' });
  const sonuc = (kabulMiktar: string, satirlar: KmIadeKararSatiri[], karar: KmGirisKaydi['karar'] = 'kabul') =>
    gkkSonucu({ kabulMiktar, hataliMiktar: '3', karar, iadeKarari: { bekleyen: '0', yenidenIslenen: '0', ozet: 'x', satirlar } });
  it('sonuç rozeti stoktan çıkan adedi gizlemez', () => {
    expect(sonuc('0', [satir('hurda', '3')])).toBe('ret');
    expect(sonuc('2', [satir('hurda', '3')])).toBe('kismi');
    expect(sonuc('0', [satir('hurda', '2'), satir('yeniden_isle', '1'), satir(null, null, '1')])).toBe('kismi');
    expect(sonuc('0', [satir('yeniden_isle', '3'), satir(null, null, '3')])).toBe('kabul');
    expect(sonuc('0', [satir('sartli_kabul', '1'), satir('hurda', '2')])).toBe('sartli');
    expect(sonuc('0', [satir('hurda', '1')], null)).toBeNull();
  });
  it('kalan binde birlik hesaplanır; sunucunun "3.000" biçimi alana sade gelir', () => {
    expect(bosIadeSatiri(1, '3.000').miktar).toBe('3');
    expect(bosIadeSatiri(1, '2.500').miktar).toBe('2,5');
    expect(bosIadeSatiri(1, '10').miktar).toBe('10');
    const l = [{ ...bosIadeSatiri(1, '0.1'), karar: 'hurda' as const, not: 'x' }, { ...bosIadeSatiri(2, '0.2'), karar: 'kabul' as const, not: 'x' }];
    expect([iadeKalani(l, '0.300'), iadeKarariIhlali(l, '0.300')]).toEqual(['0', null]);
    expect(iadeKalani([{ ...l[0]!, miktar: 'bir' }], '1')).toBeNull();
    expect([yenidenKontrolIhlali('', '', '2'), yenidenKontrolIhlali('2', '', '2.000')]).toEqual(['Sağlam ya da hatalı miktarı girin.', null]);
  });
});
