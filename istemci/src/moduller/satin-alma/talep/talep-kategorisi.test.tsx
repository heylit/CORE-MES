import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { Talebim } from '#paylasilan/sozlesme/satin-alma.ts';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import { TalepListesi } from './TalepListesi.tsx';

// 4543 a: Talepler tablosunda Kategori sütunu; kategorisiz talepte hücre boş. Talepler uydurmadır.
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const talep = (n: number, ek: Partial<Talebim> = {}): Talebim => ({
  id: `00000000-0000-4000-8000-00000000000${n}`, no: `ST-2026-00${n}`, baslik: `Deneme talep ${n}`, durum: 'taslak', ihtiyacTarihi: null,
  olusturma: '2026-12-01T08:00:00Z', uretimEmriNo: null, kaynak: 'elle', kalemler: [], ...ek,
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('4543 Talepler Kategori sütunu', () => {
  it('başlık ve değer görünür; kategorisiz talep satırında kategori yazmaz', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(401, {})));
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><BildirimSaglayici><MemoryRouter>
        <TalepListesi talepler={[talep(1, { kategori: 'Takımhane' }), talep(2, { kategori: null })]} onTalepler={[]} yukleniyor={false} durum="acik" durumYaz={() => undefined}
          sec={() => undefined} cevir={null} yoksay={null} birlestir={null} />
      </MemoryRouter></BildirimSaglayici></QueryClientProvider>,
    );
    await waitFor(() => expect(screen.getAllByText('Takımhane').length).toBeGreaterThan(0));
    expect(screen.getAllByRole('columnheader').some((h) => h.textContent?.includes('Kategori'))).toBe(true);
    const ikinci = screen.getAllByRole('row').find((r) => r.textContent?.includes('ST-2026-002'))!;
    expect(ikinci.textContent).not.toContain('Takımhane');
  });
});
