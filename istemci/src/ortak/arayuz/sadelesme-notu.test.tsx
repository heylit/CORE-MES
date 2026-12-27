import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { SAYFALAR } from '#paylasilan/sayfalar.ts';
import { ETKILER, etkileriSifirla } from '../veri/etki.ts';
import { PERFORMANS_ANAHTARI, etkileriUygula, performansOku, performansiSifirla, useGorunum } from '../veri/gorunum.ts';
import { Kabuk } from './Kabuk.tsx';

const izlenen = vi.hoisted(() => ({ tetik: null as (() => void) | null }));
vi.mock('../veri/takilma.ts', async (asil) => ({
  ...await asil<object>(),
  takilmaIzle: (tetik: () => void) => { izlenen.tetik = tetik; return () => { izlenen.tetik = null; }; },
}));

const NOT = 'Cihaz yavaşladı; bu oturumda hareketler sadeleşti.';

const koruma = (acik: boolean) => { act(() => { etkileriUygula(Object.fromEntries(ETKILER.map((e) => [e, e !== 'takilma-korumasi' || acik])) as Parameters<typeof etkileriUygula>[0]); }); };
function kabuk() {
  render(
    <MemoryRouter initialEntries={['/stok']}>
      <Kabuk sayfalar={SAYFALAR} kullaniciAdi="Deneme Kişi" cikis={() => undefined} islemler={[]}><p>icerik</p></Kabuk>
    </MemoryRouter>,
  );
}
function takil() {
  kabuk();
  koruma(true);
  expect(screen.queryByText(NOT)).toBeNull();
  act(() => { izlenen.tetik?.(); });
}

beforeEach(() => {
  etkileriSifirla();
  localStorage.clear();
  sessionStorage.clear();
  localStorage.setItem(PERFORMANS_ANAHTARI, 'kapali');
  performansiSifirla();
  vi.stubGlobal('matchMedia', (sorgu: string) => ({ matches: false, media: sorgu, addEventListener: () => undefined, removeEventListener: () => undefined }));
});
afterEach(() => { vi.unstubAllGlobals(); document.documentElement.removeAttribute('data-etki-kapali'); performansiSifirla(); });

describe('sadeleşme notu (kart 4995)', () => {
  it('takılınca sade kipe geçer ve notu gösterir; yenilenen sayfada yine sadeleşir ama notu tekrarlamaz', () => {
    takil();
    expect(performansOku()).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Tamam' }));
    expect(screen.queryByText(NOT)).toBeNull();

    cleanup();
    performansiSifirla();
    takil();
    expect(performansOku()).toBe(true);
    expect(screen.queryByText(NOT)).toBeNull();
  });

  it('5367: ayar gelmeden ölçmez; ölçüm sürerken kapanırsa bırakır, yeniden açılınca sayfa yenilenmeden ölçer', () => {
    kabuk();
    expect(izlenen.tetik).toBeNull();
    koruma(true);
    expect(izlenen.tetik).not.toBeNull();
    koruma(false);
    expect(izlenen.tetik).toBeNull();
    expect(performansOku()).toBe(false);
    koruma(true);
    expect(izlenen.tetik).not.toBeNull();
  });

  it('5367: ayar okunamazsa koruma varsayılanla çalışır', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response(JSON.stringify({ kod: 'IC_HATA', mesaj: 'olmadı' }), { status: 500 }))));
    const Okuyan = () => { useGorunum(true); return null; };
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><Okuyan /></QueryClientProvider>);
    kabuk();
    await waitFor(() => { expect(izlenen.tetik).not.toBeNull(); });
  });
});
