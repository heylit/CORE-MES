import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { ornekCevap } from './test-ortak.ts';

const saha = vi.hoisted(() => ({ dinleyen: new Set<(m: Record<string, unknown>) => void>() }));
vi.mock('../veri/baglam.ts', () => ({ useArkon: () => ({ depo }) }));
const depo = { Bus: { on: (f: (m: Record<string, unknown>) => void) => { saha.dinleyen.add(f); return () => { saha.dinleyen.delete(f); }; } } };
const { useIsTakibi } = await import('./veri.ts');

const adresler: string[] = [];
beforeEach(() => {
  vi.useFakeTimers();
  adresler.length = 0;
  vi.stubGlobal('fetch', vi.fn((adres: string) => { adresler.push(adres); return Promise.resolve(new Response(JSON.stringify(ornekCevap([])), { headers: { 'Content-Type': 'application/json' } })); }));
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

const ilerle = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const ilet = (m: Record<string, unknown>) => { act(() => { for (const f of saha.dinleyen) f(m); }); };
function kur() {
  const istemci = new QueryClient();
  return renderHook(() => useIsTakibi('S 1'), { wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={istemci}>{children}</QueryClientProvider> });
}

describe('panonun canlı verisi (4705, T16)', () => {
  it('cihazın istasyonuyla okur ve otuz saniyede bir tazelenir', async () => {
    kur();
    await ilerle(0);
    expect(adresler).toEqual(['/api/arkon/is-takibi?istasyon=S%201']);
    await ilerle(30_000);
    expect(adresler).toHaveLength(2);
  });

  it('terminalin sayımı otuz saniyeyi beklemeden tazeler; art arda gelen iletiler tek okumadır, ilgisiz ileti okutmaz', async () => {
    const h = kur();
    await ilerle(0);
    await ilerle(12_000);
    ilet({ type: 'chat' });
    await ilerle(1000);
    expect(adresler).toHaveLength(1);
    ilet({ type: 'progress' });
    ilet({ type: 'result' });
    ilet({ type: 'pkgs', id: 'p1' });
    await ilerle(1000);
    expect(adresler).toHaveLength(2);
    // İki okumanın arası en az on saniyedir: her makinenin her sayımı sunucuyu yormaz.
    ilet({ type: 'x', store: 'results' });
    await ilerle(9000);
    expect(adresler).toHaveLength(2);
    await ilerle(1000);
    expect(adresler).toHaveLength(3);
    h.unmount();
    expect(saha.dinleyen.size).toBe(0);
  });

  it('görünmeyen sekme ne iletide ne otuz saniyede okur; görünür olunca okur', async () => {
    const gizli = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    const durum = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    kur();
    await ilerle(0);
    const ilk = adresler.length;
    ilet({ type: 'progress' });
    await ilerle(60_000);
    expect(adresler).toHaveLength(ilk);
    gizli.mockReturnValue(false);
    durum.mockReturnValue('visible');
    act(() => { document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('visibilitychange')); });
    await ilerle(0);
    expect(adresler).toHaveLength(ilk + 1);
    gizli.mockRestore();
    durum.mockRestore();
  });
});
