import { describe, expect, it } from 'vitest';
import { SAYFALAR, menudeGorunur } from '#paylasilan/sayfalar.ts';
import { IKINCI_MENU_TANIMLARI, menuMaddeleri } from '../../ortak/rota/ikinci-menu.ts';
import { rotalar } from './rotalar.tsx';

describe('Logo geçişinin menüdeki yeri (5111)', () => {
  it('ana menüde görünmez; adresi ve sayfa işlemi durur', () => {
    const gecis = SAYFALAR.find((s) => s.yol === '/logo-gecisi');
    expect(gecis?.islem).toBe('sayfa.logo-gecisi');
    expect(menudeGorunur(gecis!)).toBe(false);
    expect(rotalar.map((r) => r.yol)).toContain('/logo-gecisi');
  });

  it('Logo sayfasının yan menüsünden aynı ekran açılır', () => {
    const logo = menuMaddeleri(IKINCI_MENU_TANIMLARI.find((m) => m.kok === '/logo')!);
    expect(logo.find((m) => m.anahtar === 'gecis')).toMatchObject({ yol: '/logo/gecis', islem: 'sayfa.logo-gecisi' });
    const ekran = (yol: string) => rotalar.find((r) => r.yol === yol)?.ekran;
    expect(ekran('/logo/gecis')).toBe(ekran('/logo-gecisi'));
  });
});
