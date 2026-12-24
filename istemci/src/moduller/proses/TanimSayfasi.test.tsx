import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { IKINCI_MENULER } from '#paylasilan/sayfalar.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { rotalar } from './rotalar.tsx';

function Adres() { return <output aria-label="adres">{useLocation().pathname}</output>; }

function cizdir(adres: string) {
  vi.stubGlobal('fetch', vi.fn(async (a: string) => {
    if (a.endsWith('/proses/operasyon-kurallari')) return new Response(JSON.stringify({ kurallar: [] }));
    if (a.endsWith('/proses/kesme-degerleri')) return new Response(JSON.stringify({ degerler: [] }));
    return new Response(JSON.stringify({ kod: 'BULUNAMADI', mesaj: 'yok' }), { status: 404 });
  }));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><BildirimSaglayici>
      <MemoryRouter initialEntries={[adres]}>
        <Adres />
        <Routes>
          {rotalar.map((r) => <Route key={r.yol} path={r.yol} element={<r.ekran />} />)}
          <Route path="/proses/tanimlar/sartnameler" element="Şartname ekranı" />
        </Routes>
      </MemoryRouter>
    </BildirimSaglayici></QueryClientProvider>,
  );
}
const adres = () => screen.getByLabelText('adres').textContent;
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Proses tanımları (4967)', () => {
  it('üç kütüphane tek maddenin sekmeleridir; sekme adresi değiştirir', async () => {
    cizdir('/proses/tanimlar');
    expect((await screen.findByRole('tab', { name: 'Operasyon kuralları' })).getAttribute('aria-selected')).toBe('true');
    fireEvent.click(screen.getByRole('tab', { name: 'Kesme değerleri' }));
    expect(adres()).toBe('/proses/tanimlar/kesme-degerleri');
    expect((await screen.findByRole('tab', { name: 'Kesme değerleri' })).getAttribute('aria-selected')).toBe('true');
    fireEvent.click(screen.getByRole('tab', { name: 'Şartname ve talimatlar' }));
    expect(adres()).toBe('/proses/tanimlar/sartnameler');
    expect(screen.getByText('Şartname ekranı')).toBeTruthy();
  });
  it.each([['/proses/operasyon-kurallari', '/proses/tanimlar'], ['/proses/kesme-degerleri', '/proses/tanimlar/kesme-degerleri']])('eski adres %s yönlenir', async (eski, yeni) => {
    cizdir(eski);
    await screen.findByRole('tab', { name: 'Kesme değerleri' });
    expect(adres()).toBe(yeni);
  });
  it('menü bölümleri ile sekmeler aynı', () => {
    cizdir('/proses/tanimlar');
    const madde = IKINCI_MENULER.find((m) => m.kok === '/proses')!.gruplar.flatMap((g): readonly { anahtar: string; bolumler?: readonly { baslik: string }[] }[] => g.maddeler).find((m) => m.anahtar === 'tanimlar');
    expect(screen.getAllByRole('tab').map((x) => x.textContent)).toEqual(madde?.bolumler?.map((b) => b.baslik));
  });
});
