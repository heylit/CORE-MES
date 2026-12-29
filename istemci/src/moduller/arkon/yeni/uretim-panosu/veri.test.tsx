import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { sorguIstemcisi } from '../../../../ortak/veri/sorgu-istemcisi.ts';
import { ornekCevap } from './ornek.ts';
import { useUretimPanosu } from './veri.ts';

vi.mock('../veri/baglam.ts', () => ({ useArkon: () => ({ depo: { Bus: { on: () => () => undefined } } }) }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

// "Gönder" Hazırlık sayfasına gidip döner; o sırada tablo ekranda olmadığından paket iletisini duymaz. Uygulamanın kendi sorgu
// ayarıyla denenir: orada 30 saniyelik okuma taze sayılır.
it('5363: ekrana dönünce tablo eldeki okuma taze olsa da yeniden okunur', async () => {
  let okuma = 0;
  vi.stubGlobal('fetch', () => { okuma += 1; return Promise.resolve(new Response(JSON.stringify({ ...ornekCevap(), okuma }))); });
  const istemci = sorguIstemcisi();
  const sarmal = ({ children }: { children: ReactNode }) => <QueryClientProvider client={istemci}>{children}</QueryClientProvider>;
  const ilk = renderHook(() => useUretimPanosu(), { wrapper: sarmal });
  await waitFor(() => { expect(ilk.result.current.data).toMatchObject({ okuma: 1 }); });
  ilk.unmount();
  const donus = renderHook(() => useUretimPanosu(), { wrapper: sarmal });
  await waitFor(() => { expect(donus.result.current.data).toMatchObject({ okuma: 2 }); });
});
