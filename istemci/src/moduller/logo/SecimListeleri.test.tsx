import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { LogoSecimListeleriCevabi } from '#paylasilan/sozlesme/logo-ek.ts';
import { SecimListeleri } from './SecimListeleri.tsx';

// 4172-2: değerler uydurmadır (ORN-).
const T = '2026-12-03T09:00:00.000Z';
const DOLU: LogoSecimListeleriCevabi = {
  odemePlanlari: [{ kod: 'ORN-30G', ad: 'ORN 30 gün' }], masrafMerkezleri: [], projeler: [], dovizler: [{ tur: 1, kod: 'USD', ad: 'ORN dolar' }],
  kurlar: [{ dovizTuru: 1, kod: 'USD', tarih: '2026-12-03', kurlar: ['34.3', '34.4', null, '34.35'] }],
  okumalar: [{ liste: 'odeme-plani', sonOkuma: T, sayi: 1 }, { liste: 'kur', sonOkuma: T, sayi: 1 }],
};

function ac(govde: LogoSecimListeleriCevabi) {
  const yollar: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string) => { yollar.push(adres); return new Response(JSON.stringify(govde), { status: 200 }); }));
  const { container } = render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><SecimListeleri /></QueryClientProvider>);
  return { yollar, container };
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Logo sayfasında seçim listeleri ve kurlar (4172-2)', () => {
  it('hiç okuma yoksa bölüm çizilmez', async () => {
    const { yollar, container } = ac({ ...DOLU, kurlar: [], okumalar: [] });
    await waitFor(() => expect(yollar.length).toBe(1));
    expect(container.textContent).toBe('');
  });

  it('liste sayıları ve kurun dört değeri Logo sırasıyla, adsız', async () => {
    ac(DOLU);
    expect(await screen.findByText('Seçim listeleri ve kurlar')).toBeTruthy();
    expect(screen.getByText('Ödeme planı').parentElement?.textContent).toContain('1');
    expect(screen.getByText('Masraf merkezi').parentElement?.textContent).toContain('okunmadı');
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Döviz', 'Tarih', 'Kur 1', 'Kur 2', 'Kur 3', 'Kur 4']);
    const hucreler = screen.getAllByRole('cell').map((h) => h.textContent);
    expect(hucreler).toEqual(['USD', '03.12.2026', '34,3', '34,4', '—', '34,35']);
    expect(screen.queryByText(/^Alış$|^Satış$/)).toBeNull();
  });
});
