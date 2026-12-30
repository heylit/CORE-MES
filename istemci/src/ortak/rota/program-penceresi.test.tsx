import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ProgramKoprusu } from './program-penceresi.tsx';

const Adres = () => <output>{useLocation().pathname}</output>;
beforeEach(() => { render(<MemoryRouter initialEntries={['/siparisler']}><ProgramKoprusu /><Adres /></MemoryRouter>); });
afterEach(cleanup);
const ilet = (data: unknown, origin = window.location.origin) => { act(() => { window.dispatchEvent(new MessageEvent('message', { data, origin })); }); };
const adres = () => screen.getByRole('status').textContent;

describe('başlangıç penceresinin iletisi (5645)', () => {
  it('aynı kökenden gelen yol o sayfayı açar', () => {
    ilet({ tur: 'tmi-git', yol: '/satin-alma/onaylar' });
    expect(adres()).toBe('/satin-alma/onaylar');
  });

  it('yabancı kökenden gelen ileti sayfa açmaz', () => {
    ilet({ tur: 'tmi-git', yol: '/satin-alma/onaylar' }, 'https://ornek.invalid');
    expect(adres()).toBe('/siparisler');
  });

  it.each(['//ornek.invalid/x', 'https://ornek.invalid/x', 'stok', undefined])('programın yolu olmayan ileti sayfa açmaz: %s', (yol) => {
    ilet({ tur: 'tmi-git', yol });
    expect(adres()).toBe('/siparisler');
  });

  it('başka amaçla gelen ileti sayfa açmaz', () => {
    ilet({ tur: 'baska', yol: '/stok' });
    ilet(null);
    expect(adres()).toBe('/siparisler');
  });
});
