import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { Islem } from '#paylasilan/islemler.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import { rotalar } from './rotalar.tsx';

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });

function kur(islemler: Islem[], adres: string): string[] {
  const yollar: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (a: string) => {
    const yol = a.replace('/api', '');
    yollar.push(yol);
    return yol === '/oturum' ? json(200, { kullanici: { id: 3, ad: 'Deneme Kalite', islemler } } satisfies OturumCevabi) : json(403, { mesaj: 'Yetkiniz yok.' });
  }));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[adres]}>
        <Routes>
          {rotalar.map((r) => <Route key={r.yol} path={r.yol} element={<r.ekran />} />)}
          <Route path="/denetim/kalite-kayitlari" element={<p>ORN kalite kayıtları</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return yollar;
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Denetim Kaydı kökü (5364)', () => {
  it('yalnız kalite yetkisi olan kişiyi Kalite kayıtları\'na götürür, defterin uçlarına istek atmaz', async () => {
    for (const adres of ['/denetim', '/denetim?kayitlar=degisiklik&modul=stok']) {
      const yollar = kur(['sayfa.kalite-merkezi'], adres);
      expect(await screen.findByText('ORN kalite kayıtları')).toBeTruthy();
      expect(yollar).toEqual(['/oturum']);
      cleanup();
    }
  });

  it('defteri görebilen kişide defter açılır', async () => {
    const yollar = kur(['sayfa.denetim', 'denetim.oku', 'sayfa.kalite-merkezi'], '/denetim');
    await vi.waitFor(() => { expect(yollar.some((y) => y.startsWith('/denetim-kayitlari'))).toBe(true); });
    expect(screen.queryByText('ORN kalite kayıtları')).toBeNull();
  });
});
