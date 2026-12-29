import { describe, expect, test } from 'vitest';
import type { GelecekSatiri } from '#paylasilan/sozlesme/malzeme-izi.ts';
import type { BakiyeSatiri } from '#paylasilan/sozlesme/stok.ts';
import { ayrilanOzeti, ayrilmamisMetni, eksikAlanlar, gelecekOzeti, gelecekToplamlari, neredeOzeti, uretimdekiler } from './sayilar.ts';

type Stok = Parameters<typeof ayrilanOzeti>[0];
const stok = (serbest: string, rezerveler: [number | null, number, string][]): Stok => ({
  satir: { serbest } as Stok['satir'], rezerveler: rezerveler.map(([statuId, uretimEmriId, miktar]) => ({ statuId, uretimEmriId, emirNo: null, miktar })),
});
const gelen = (miktar: string, birim: string, tarih: string | null = null): GelecekSatiri => ({ siparisNo: 'ORN-SA-1', miktar, birim, tarih });
const bakiye = (id: number, miktar: string, serbestte?: boolean): BakiyeSatiri => ({ id, miktar, konumKod: `ORN-${String(id)}`, ...(serbestte === undefined ? {} : { serbestte }) } as BakiyeSatiri);

describe('5369 işlere ayrılan', () => {
  test('ara durumdaki parçadan ayrılan sayılmaz; serbest, ayrılan ve ayrılmamış tutar', () => {
    const o = ayrilanOzeti(stok('10.3', [[null, 1, '0.1'], [null, 2, '0.2'], [7, 3, '50']]));
    expect(o).toEqual({ ayrilan: 0.3, isSayisi: 2, ayrilmamis: 10, aradan: 50 });
    expect(ayrilmamisMetni(o)).toBe('ayrılmamış 10');
  });
  test('ayrılan serbesti aşınca eksi yazmaz, farkı söyler', () => {
    expect(ayrilmamisMetni(ayrilanOzeti(stok('5', [[null, 1, '12.5']])))).toBe('ayrılan serbestten 7,5 fazla');
  });
});

describe('5369 gelecek', () => {
  test('yalnız kartın birimindeki satır toplanır; boşluk ve harf farkı ayrı birim sayılmaz', () => {
    const o = gelecekOzeti([gelen('10', 'KG'), gelen('2.5', ' kg '), gelen('3', 'boy'), gelen('4', '')], 'kg', '2026-12-27');
    expect([o.toplam, o.siparis, o.digerBirim]).toEqual([12.5, 4, 2]);
  });
  test('hiçbir satır kartın biriminde değilse toplam yoktur; sipariş yoksa sıfırdır', () => {
    expect(gelecekOzeti([gelen('3', 'boy')], 'kg', '2026-12-27').toplam).toBeNull();
    expect(gelecekOzeti([gelen('3', 'kg')], null, '2026-12-27').toplam).toBeNull();
    expect(gelecekOzeti([], 'kg', '2026-12-27')).toEqual({ toplam: 0, siparis: 0, digerBirim: 0, ilk: null, gecikti: false });
  });
  test.each([['2026-12-26', true], ['2026-12-27', false], ['2026-12-28', false]])('ilk teslim en erken tarihtir; %s gecikti: %s', (ilk, gecikti) => {
    const o = gelecekOzeti([gelen('1', 'kg', '2027-02-01'), gelen('1', 'kg'), gelen('1', 'kg', ilk)], 'kg', '2026-12-27');
    expect([o.ilk, o.gecikti]).toEqual([ilk, gecikti]);
  });
});

test('5369 gelecek toplamı birim başına ayrıdır, kartın birimi önce; ondalık artık yazılmaz', () => {
  expect(gelecekToplamlari([gelen('3', 'boy'), gelen('0.1', 'KG'), gelen('0.2', 'kg'), gelen('2', 'Boy ')], 'kg')).toEqual(['0,3 kg', '5 boy']);
  expect(gelecekToplamlari([], 'kg')).toEqual([]);
});

test('5369 üretimde: planlı ve başlamış işler; taslak, biten ve partilere dağıtılmış ana iş toplama girmez', () => {
  const e = (durum: 'taslak' | 'planli' | 'basladi' | 'bitti', adet: number, ustKayit = false) => ({ durum, adet, ustKayit });
  const o = uretimdekiler([e('planli', 100, true), e('basladi', 60), e('planli', 40), e('taslak', 500), e('bitti', 7)]);
  expect([o.adet, o.isler.length, o.taslak]).toEqual([100, 2, 1]);
});

test('5369 nerede: serbest sayılan yerler çoktan aza; ötekilerin miktarı ayrı, eksi bakiye listede yok', () => {
  const o = neredeOzeti([bakiye(1, '5', true), bakiye(2, '40', false), bakiye(3, '12', true), bakiye(4, '-3', true), bakiye(5, '2.5')]);
  expect(o.yerler.map((b) => b.id)).toEqual([3, 1]);
  expect([o.serbestDisi, o.eksi]).toEqual([42.5, 1]);
});

describe('5369 eksik bilgi türe göre', () => {
  const kart = (tur: string, com: object = {}, g: object = {}) => ({ tur, com, g }) as unknown as Parameters<typeof eksikAlanlar>[0];
  test.each([
    ['hammadde', ['tedarikçi']], ['ticari_mal', ['tedarikçi']], ['sarf', ['tedarikçi', 'marka']],
    ['mamul', ['teknik resim no', 'net ağırlık']], ['yarimamul', ['teknik resim no', 'net ağırlık']], ['demirbas', []], ['hizmet', []],
  ])('%s: %j', (tur, beklenen) => { expect(eksikAlanlar(kart(tur)).map((e) => e.ad)).toEqual(beklenen); });
  test('5459: yalnız müşterinin gönderdiği malzemede tedarikçi eksik sayılmaz, birlikte seçilende sayılır', () => {
    const adlar = (tedarik: unknown) => eksikAlanlar(kart('hammadde', {}, { tedarik })).map((e) => e.ad);
    expect([adlar(['Müşteri malzemesi']), adlar(['Satın alma', 'Müşteri malzemesi'])]).toEqual([[], ['tedarikçi']]);
  });
  test('dolu alan ve sıfır eksik sayılmaz, yalnız boşluk eksiktir', () => {
    expect(eksikAlanlar(kart('sarf', { ted: '  ' }, { marka: 'ORN' })).map((e) => e.ad)).toEqual(['tedarikçi']);
    expect(eksikAlanlar(kart('mamul', {}, { resim: 'ORN-1', net: 0 }))).toEqual([]);
  });
});
