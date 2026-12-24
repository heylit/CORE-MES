import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { DenemeSeridi } from './DenemeSeridi.tsx';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const ciz = (denemeKopyasi: boolean) => {
  const getir = vi.fn(async () => new Response(JSON.stringify({ denemeKopyasi }), { status: 200, headers: { 'content-type': 'application/json' } }));
  vi.stubGlobal('fetch', getir);
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><DenemeSeridi /></QueryClientProvider>);
  return getir;
};

test('deneme kopyasında şerit görünür ve kapatma düğmesi yoktur', async () => {
  ciz(true);
  expect((await screen.findByTestId('deneme-seridi')).textContent).toContain('DENEME');
  expect(screen.queryByRole('button')).toBeNull();
});

test('deneme kopyası değilse hiçbir şey çizilmez', async () => {
  const getir = ciz(false);
  await waitFor(() => { expect(getir).toHaveBeenCalled(); });
  await new Promise((c) => { setTimeout(c, 20); });
  expect(screen.queryByTestId('deneme-seridi')).toBeNull();
});
