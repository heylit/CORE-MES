import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { ONERILEN_IKINCI_MENU } from '../planlama-menusu.ts';
import { rotalar } from '../rotalar.tsx';
import { RAPOR_SEKMELERI, raporAdresi } from './Raporlar.tsx';

// Raporların kendileri ayrı testlerde; burada yalnız sekme ve eski adres yönü.
vi.mock('../veri-sagligi/VeriSagligi.tsx', async (asil) => ({ ...(await asil<object>()), VeriSagligi: () => <h2>VS</h2> }));
vi.mock('../plan-sagligi/PlanSagligi.tsx', async (asil) => ({ ...(await asil<object>()), PlanSagligi: () => <h2>PS</h2> }));
vi.mock('../analiz/PlanAnalizi.tsx', async (asil) => ({ ...(await asil<object>()), PlanAnalizi: () => <h2>PA</h2> }));
afterEach(() => { cleanup(); });

function Adres() {
  const k = useLocation();
  return <p data-testid="adres">{`${k.pathname}${k.search}`}</p>;
}
const ac = (adres: string) => render(
  <MemoryRouter initialEntries={[adres]}>
    <Routes>{rotalar.map((r) => <Route key={r.yol} path={r.yol} element={<><r.ekran /><Adres /></>} />)}</Routes>
  </MemoryRouter>,
);

describe('Raporlar (4246)', () => {
  it('menüde tek madde; sekmeleri eski üç rapordur, sekme yolu raporun adresidir', () => {
    const maddeler = ONERILEN_IKINCI_MENU.gruplar.flatMap((g) => g.maddeler.map((m) => m.anahtar as string));
    for (const eski of ['veri-sagligi', 'plan-sagligi', 'analiz']) expect(maddeler).not.toContain(eski);
    expect(RAPOR_SEKMELERI.map((s) => s.anahtar)).toEqual(['veri-sagligi', 'plan-sagligi', 'analiz']);
    for (const s of RAPOR_SEKMELERI) expect(s.yol).toBe(raporAdresi(s.anahtar));
  });

  it('eski rapor adresi sekmesine yönlenir, öteki sorgu kalır; sekme değişince adres değişir', async () => {
    ac('/plan/plan-sagligi?x=1');
    await waitFor(() => { expect(screen.getByTestId('adres').textContent).toBe('/plan/raporlar?x=1&bolum=plan-sagligi'); });
    const sekmeler = screen.getByRole('tablist', { name: 'Rapor bölümleri' });
    expect(within(sekmeler).getByRole('tab', { name: /Plan sağlığı/ }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('heading', { name: 'PS' })).toBeTruthy();
    fireEvent.click(within(sekmeler).getByRole('tab', { name: /Veri sağlığı/ }));
    await waitFor(() => { expect(screen.getByTestId('adres').textContent).toBe('/plan/raporlar?x=1'); });
    expect(screen.getByRole('heading', { name: 'VS' })).toBeTruthy();
    fireEvent.click(within(sekmeler).getByRole('tab', { name: /Planlama analizi/ }));
    await waitFor(() => { expect(screen.getByTestId('adres').textContent).toBe('/plan/raporlar?x=1&bolum=analiz'); });
    // Her sekme kendi raporunu açar (4246-D2 Test bulgusu); yerine geçenler adını başlık çizer.
    expect(screen.getByRole('heading', { name: 'PA' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'PS' })).toBeNull();
  });

  it('bilinmeyen sekme ilk rapordur', () => {
    ac('/plan/raporlar?bolum=yok');
    expect(within(screen.getByRole('tablist', { name: 'Rapor bölümleri' })).getByRole('tab', { name: /Veri sağlığı/ }).getAttribute('aria-selected')).toBe('true');
  });
});
