import { describe, expect, test } from 'vitest';
import type { Taslak } from '../kurallar/index.ts';
import { aileDegisinceGenel, aileDegisinceTicari } from './durum.ts';

// Aile ve kalite seçimi taslağı yeniden kurar (Baslangic ve kaliteSec aynı yardımcıyı kullanır); ERP kodu düşmez.
describe('aile değişince ticari alanlar', () => {
  const bos = { kod: '', ad: '', std: '', ted: '', birim: '', sertifika: [], not: '' } as Taslak['com'];
  test('tedarikçi, not ve ERP kodu kalır; aileye bağlı alanlar boşalır', () => {
    const eski = { ...bos, kod: 'HM-ORN-00001', ad: 'ORN', birim: 'kg', ted: 'ORN Ted', tedId: 7, not: 'ORN not', eskiKod: 'ORN-LOGO-1' } as Taslak['com'];
    const c = aileDegisinceTicari(eski, bos, false);
    expect(c).toMatchObject({ ted: 'ORN Ted', tedId: 7, not: 'ORN not', eskiKod: 'ORN-LOGO-1', kod: '', ad: '', birim: '' });
  });
  test('kayıtlı kartın birimi kalır, birimi boş kayıtlı kart boş kalır', () => {
    expect(aileDegisinceTicari({ ...bos, birim: 'kg' }, bos, true).birim).toBe('kg');
    expect(aileDegisinceTicari(bos, bos, true).birim).toBe('');
  });
  test('tedarik tipi kalır, türün öteki alanları boşalır; seçilmemişse alan eklenmez', () => {
    expect(aileDegisinceGenel({ tedarik: ['Satın alma'], olcu: '10' }, {})).toEqual({ tedarik: ['Satın alma'] });
    expect(aileDegisinceGenel({ olcu: '10' }, {})).toEqual({});
  });
  test('ERP kodu olmayan taslağa alan eklenmez', () => {
    expect('eskiKod' in aileDegisinceTicari(bos, bos, false)).toBe(false);
  });
});
