// @vitest-environment jsdom
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useBildirdiklerim } from './Bildirdiklerim.tsx';

const sahte = vi.hoisted(() => ({ dinleyen: null as ((tur: string, satir: unknown) => void) | null, cagri: 0, hatali: 0 }));
const depo = vi.hoisted(() => ({ Log: {
  query: () => { sahte.cagri++; return Promise.resolve([]); },
  on: (f: (tur: string, satir: unknown) => void) => { sahte.dinleyen = f; return () => { sahte.dinleyen = null; }; },
} }));
vi.mock('../veri/baglam.ts', async (asil) => ({ ...(await asil<object>()), useArkon: () => ({ depo }) }));
vi.mock('../../../../ortak/veri/oturum.ts', async (asil) => ({ ...(await asil<object>()), useOturum: () => ({ data: { islemler: ['terminal.uret'] } }) }));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.localStorage.clear(); });

// Aralıklı okuma 60 sn'dedir; test onu beklemez, sayı artarsa yenileme olaydan gelmiştir.
async function kur() {
  Object.assign(sahte, { cagri: 0, hatali: 0 });
  vi.stubGlobal('fetch', vi.fn(() => { sahte.hatali++; return Promise.resolve(new Response('{"kayitlar":[]}', { status: 200, headers: { 'Content-Type': 'application/json' } })); }));
  const istemci = new QueryClient();
  const sarici = ({ children }: { children: ReactNode }) => <QueryClientProvider client={istemci}>{children}</QueryClientProvider>;
  const k = renderHook(({ hataliSayisi }) => useBildirdiklerim({ istasyon: 'IST-1', emirId: 9, isEmriId: 91, vardiyaBasi: 1, hataliSayisi, kapali: false, duyur: () => undefined }),
    { wrapper: sarici, initialProps: { hataliSayisi: 1 } });
  await waitFor(() => { expect([sahte.hatali, sahte.cagri]).toEqual([1, 1]); });
  return k;
}

describe('useBildirdiklerim yenileme (4870 T5a)', () => {
  it('hatalı sayısı değişince liste hemen yeniden okunur, değişmeyince okunmaz', async () => {
    const k = await kur();
    k.rerender({ hataliSayisi: 1 });
    k.rerender({ hataliSayisi: 2 });
    await waitFor(() => { expect(sahte.hatali).toBe(2); });
    expect(sahte.cagri).toBe(1);
  });

  it('bu istasyonun çağrı kaydı gelince çağrılar hemen yeniden okunur, başka istasyonunki okutmaz', async () => {
    await kur();
    sahte.dinleyen!('calls', { machine: 'IST-2', callId: '5' });
    sahte.dinleyen!('calls', { machine: 'IST-1', callId: '5' });
    await waitFor(() => { expect(sahte.cagri).toBe(2); });
    expect(sahte.hatali).toBe(1);
  });
});
