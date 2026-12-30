import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { afterEach, expect, it, vi } from 'vitest';
import { cikisDuyur, girisDuyur, useOturumDuyurulari } from './pencereler.ts';

afterEach(cleanup);

function kur(ilk: { id: number } | null, sonraki: { id: number } | null) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  istemci.setQueryData(['oturum'], ilk);
  istemci.setQueryData(['siparisler'], ['öncekinin kaydı']);
  const baskasi = vi.fn();
  const oku = vi.fn(() => Promise.resolve(sonraki));
  function Pencere() {
    useOturumDuyurulari(baskasi);
    const o = useQuery({ queryKey: ['oturum'], queryFn: oku });
    return <p>{o.data === undefined ? 'okunuyor' : `kişi ${String(o.data?.id ?? 'yok')}`}</p>;
  }
  render(<QueryClientProvider client={istemci}><Pencere /></QueryClientProvider>);
  return { istemci, baskasi, oku };
}

it('başka kişi girince önceki kişinin verisi silinir, oturum yeniden okunur, ana sayfaya dönülür (5645 T15)', async () => {
  const { istemci, baskasi } = kur({ id: 1 }, { id: 2 });
  girisDuyur(2);
  expect(await screen.findByText('kişi 2')).toBeTruthy();
  expect(istemci.getQueryData(['siparisler'])).toBeUndefined();
  expect(baskasi).toHaveBeenCalledTimes(1);
});

it('giriş ekranında bekleyen pencere girişi duyunca açılır; açık sayfası olmadığından yeri değişmez (5645 T8)', async () => {
  const { baskasi } = kur(null, { id: 2 });
  girisDuyur(2);
  expect(await screen.findByText('kişi 2')).toBeTruthy();
  expect(baskasi).not.toHaveBeenCalled();
});

it('çıkış duyurusu oturumu yeniden okutur', async () => {
  const { oku } = kur({ id: 1 }, null);
  cikisDuyur();
  await waitFor(() => { expect(screen.getByText('kişi yok')).toBeTruthy(); });
  expect(oku).toHaveBeenCalledTimes(1);
});
