import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BagliSecici } from './BagliSecici.tsx';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Formda bağlı kayıt seçici', () => {
  it('5307: cevap gelmeden basılan Enter önceki aramanın kaydını yazmaz; cevap gelince yenisi yazılır', async () => {
    let birak = () => undefined as void;
    vi.stubGlobal('fetch', vi.fn(async (girdi: RequestInfo | URL) => {
      const q = new URL(String(girdi), 'http://yerel').searchParams.get('q');
      if (q === 'ORN-B') await new Promise<void>((r) => { birak = r; });
      return new Response(JSON.stringify({ sonuclar: [q === 'ORN-B' ? { id: 2, ad: 'ORN-B Tedarikçi', aciklama: null } : { id: 1, ad: 'ORN-A Tedarikçi', aciklama: null }] }), { status: 200 });
    }));
    const sec = vi.fn();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <BagliSecici kaynak="firma" kayitId={7} oge="tedarikci" deger={null} sec={sec} kapali={false} etiket="Tedarikçi" />
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Tedarikçi: seç' }));
    const ara = screen.getByRole('combobox', { name: 'Tedarikçi ara' });
    fireEvent.change(ara, { target: { value: 'ORN' } });
    expect((await screen.findByRole('option', { name: /ORN-A/ })).dataset.etkin).toBe('true');
    fireEvent.change(ara, { target: { value: 'ORN-B' } });
    fireEvent.keyDown(ara, { key: 'Enter' });
    await waitFor(() => { expect(fetch).toHaveBeenCalledTimes(2); });
    expect(screen.getByRole('option', { name: /ORN-A/ }).dataset.etkin).toBe('false');
    fireEvent.keyDown(ara, { key: 'Enter' });
    expect(sec).not.toHaveBeenCalled();
    birak();
    await screen.findByRole('option', { name: /ORN-B/ });
    fireEvent.keyDown(ara, { key: 'Enter' });
    expect(sec.mock.calls).toEqual([[{ id: 2, ad: 'ORN-B Tedarikçi' }]]);
  });
});
