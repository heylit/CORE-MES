import { describe, expect, it } from 'vitest';
import { BILINMEYEN_EKRAN, ekranAdi, ekranKalibi } from '#paylasilan/ekran-yollari.ts';
import { modulRotalari } from './kesif.ts';

describe('ekran yolu kalıbı', () => {
  it('her rotanın kalıbı bilinir; yeni rota menüde değilse paylasilan/ekran-yollari.ts listesine eklenir', () => {
    expect(modulRotalari.map((r) => r.yol).filter((yol) => ekranKalibi(yol) !== yol)).toEqual([]);
  });

  it('adresteki kimlik ve sorgu atılır, sabit parça parametreden önce gelir', () => {
    expect(ekranKalibi('/siparisler/4123?ara=ORN#x')).toBe('/siparisler/:id');
    expect(ekranKalibi('/siparisler/yeni')).toBe('/siparisler/yeni');
    expect(ekranKalibi('/siparisler/teklifler/7/duzenle')).toBe('/siparisler/teklifler/:id/duzenle');
    expect(ekranKalibi('/')).toBe('/');
  });

  it('tanınmayan adresin içindeki ad geçmez (K22)', () => {
    expect(ekranKalibi('/orn-metal-sanayi/7')).toBe(BILINMEYEN_EKRAN);
    expect(ekranKalibi('/siparisler/7/orn-metal-sanayi')).toBe(BILINMEYEN_EKRAN);
    expect(ekranKalibi('')).toBe('/');
  });

  it('ekranın adı menüden, alt ekranınki üst sayfadan gelir', () => {
    expect(ekranAdi('/siparisler/:id')).toBe(ekranAdi('/siparisler'));
    expect(ekranAdi('/')).toBe('Ana sayfa');
    expect(ekranAdi(BILINMEYEN_EKRAN)).toBe('Bilinmeyen ekran');
  });
});
