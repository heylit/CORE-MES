import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { AlternatifTanimlariCevabi } from '#paylasilan/sozlesme/malzeme-alternatifleri.ts';
import { BildirimSaglayici } from '../../../../ortak/arayuz/index.ts';
import { rotalar } from '../../rotalar.tsx';
import { YONETICI, json, sunucuKur, yeniIstemci } from '../test-ortak.tsx';

// Uygulamada kaydırılan kap pencere değil kabuğun içerik alanıdır; adım değişince yeni adım onun en üstünden açılır.
beforeEach(() => { localStorage.clear(); window.scrollTo = vi.fn(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); document.body.innerHTML = ''; });

// Sihirbazda alternatif kipi yok; aynı adımlı ortak kart kipi ölçülür.
const TANIMLAR: AlternatifTanimlariCevabi = { kurallar: [], kaliteMuadilleri: [], durumMuadilleri: [] };

function kabuktaAc(): HTMLElement {
  const kap = document.createElement('main');
  kap.className = 'tc-kabuk-icerik';
  document.body.appendChild(kap);
  render(
    <QueryClientProvider client={yeniIstemci()}><BildirimSaglayici>
      <MemoryRouter initialEntries={['/malzemeler/yeni?ortak=yeni']}>
        <Routes>{rotalar.map((e) => <Route key={e.yol} path={e.yol} element={<e.ekran />} />)}</Routes>
      </MemoryRouter>
    </BildirimSaglayici></QueryClientProvider>,
    { container: kap },
  );
  return kap;
}

describe('sihirbazda adım değişince sayfa başa döner', () => {
  test('İleri ve Geri içerik alanını en üste kaydırır, pencereyi değil', async () => {
    sunucuKur(YONETICI, { 'GET /malzeme-alternatifleri': () => json(200, TANIMLAR), 'GET /malzeme-alternatifleri/ortak-kartlar': () => json(200, { kartlar: [] }) });
    const kap = kabuktaAc();
    const kaydir = vi.fn();
    kap.scrollTo = kaydir as unknown as typeof kap.scrollTo;
    expect(await screen.findByRole('heading', { name: 'Kalite ve standart' })).toBeTruthy();
    const nav = screen.getByRole('navigation', { name: 'Sihirbaz' });
    fireEvent.click(within(nav).getByRole('button', { name: 'İleri' }));
    expect(await screen.findByRole('heading', { name: 'Form, ölçü, tolerans' })).toBeTruthy();
    expect(kaydir).toHaveBeenLastCalledWith({ top: 0, behavior: 'smooth' });
    fireEvent.click(within(nav).getByRole('button', { name: /Geri/ }));
    expect(await screen.findByRole('heading', { name: 'Kalite ve standart' })).toBeTruthy();
    expect(kaydir).toHaveBeenCalledTimes(2);
    expect(window.scrollTo).not.toHaveBeenCalled();
  });
});
