import { describe, expect, it } from 'vitest';
import { gunAdi, miktarMetni, rotaKilometresi, saatMetni, yaklasikMi } from './bicim.ts';

describe('gunAdi (uyarılar seçili güne göre yazılır)', () => {
  const simdi = new Date(2026, 9, 11, 10, 0);
  it('bugün, yarın ve dün adıyla; başka gün tarihiyle', () => {
    expect(gunAdi('2026-10-11', simdi)).toBe('bugün');
    expect(gunAdi('2026-10-12', simdi)).toBe('yarın');
    expect(gunAdi('2026-10-10', simdi)).toBe('dün');
    expect(gunAdi('2026-10-15', simdi)).toBe('15.10.2026 günü');
  });
});

describe('miktarMetni (3925)', () => {
  it('kartın birimiyle yazar; birimi bilinmeyen kalem adettir', () => {
    expect(miktarMetni('30.0000', 'kg')).toBe('30 kg');
    expect(miktarMetni('12.5000', null)).toBe('12,5 adet');
    expect(miktarMetni('3', ' ')).toBe('3 adet');
  });
});

describe('yaklaşık yol (5105)', () => {
  it('tahmini kilometre öyle olduğunu yazar; günün toplamı tek tahminle tahmin olur', () => {
    expect(rotaKilometresi({ kilometre: 874, yaklasik: true })).toMatch(/^yaklaşık 874/);
    expect(rotaKilometresi({ kilometre: 874, yaklasik: false })).toMatch(/^874/);
    expect(yaklasikMi({ rotalar: [{ hesap: null }, { hesap: { yaklasik: false } }] })).toBe(false);
    expect(yaklasikMi({ rotalar: [{ hesap: { yaklasik: false } }, { hesap: { yaklasik: true } }] })).toBe(true);
  });
  it('gece yarısını aşan dönüş kaç gün sonra olduğunu yazar', () => {
    expect(saatMetni(1439)).toBe('23:59');
    expect(saatMetni(1440 + 90)).toBe('01:30 (+1 gün)');
    expect(saatMetni(2 * 1440)).toBe('00:00 (+2 gün)');
  });
});
