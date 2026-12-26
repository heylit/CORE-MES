import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useSiraTakibi } from './siradaki-is.ts';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('5031 sıra panosu', () => {
  it('işin durumu değişince yeni okuma gelene dek önceki pano gösterilir ama güncel sayılmaz', async () => {
    const bekleyen: (() => void)[] = [];
    vi.stubGlobal('fetch', () => new Promise((coz) => {
      const no = bekleyen.length + 1;
      bekleyen.push(() => { coz(new Response(JSON.stringify({ isler: [{ isEmriId: no }], emirler: [] }), { status: 200 })); });
    }));
    const istemci = new QueryClient();
    const { result, rerender } = renderHook(({ durum }) => useSiraTakibi('IST-1', durum), {
      initialProps: { durum: 'a:queued' }, wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={istemci}>{children}</QueryClientProvider>,
    });
    const gorunen = () => [result.current.takip?.isler[0]?.isEmriId ?? null, result.current.guncel];
    expect(gorunen()).toEqual([null, false]);
    act(() => { bekleyen[0]!(); });
    await waitFor(() => { expect(gorunen()).toEqual([1, true]); });
    rerender({ durum: 'a:done' });
    expect(gorunen()).toEqual([1, false]);
    await waitFor(() => { expect(bekleyen).toHaveLength(2); });
    act(() => { bekleyen[1]!(); });
    await waitFor(() => { expect(gorunen()).toEqual([2, true]); });
  });
});
