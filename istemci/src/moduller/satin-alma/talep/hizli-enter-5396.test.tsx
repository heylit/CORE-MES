import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { MalzemeSecenekleriCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import { TalepAc } from './TalepAc.tsx';

const KARTLAR = ['10', '20', '30'].map((n) => ({ no: Number(n), kod: `ORN-M-${n}`, ad: `ORN malzeme ${n}`, birim: 'adet', kategori: null, katalogId: null }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

// 5396: liste yazılanın 250 ms gerisinden gelir; kodu okutup Enter'a basan önceki listenin ilk kartını talebe koymaz.
async function ac() {
  vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
    const u = new URL(adres, 'http://ornek');
    if (u.pathname.endsWith('/satin-alma-malzeme-secenekleri')) {
      const ara = u.searchParams.get('ara') ?? '';
      return new Response(JSON.stringify({ malzemeler: KARTLAR.filter((k) => k.kod.includes(ara)) } satisfies MalzemeSecenekleriCevabi));
    }
    if (u.pathname.endsWith('/satin-alma-acik-emirler')) return new Response(JSON.stringify({ emirler: [] }));
    return new Response(JSON.stringify({ kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' }), { status: 404 });
  }));
  render(
    <MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <BildirimSaglayici><TalepAc duzenlenen={null} /></BildirimSaglayici>
    </QueryClientProvider></MemoryRouter>,
  );
  const kutu = await screen.findByRole('combobox', { name: 'Malzeme' });
  fireEvent.focus(kutu);
  await screen.findByRole('option', { name: /ORN-M-10/ });
  return kutu;
}

it('kod hızla yazılıp Enter\'a basılınca önceki listeden kart seçilmez; liste yetişince yazılan kart seçilir', async () => {
  const kutu = await ac();
  const secili = () => document.querySelector('.sa-talep-secili-metin')?.textContent ?? null;
  fireEvent.change(kutu, { target: { value: 'ORN-M-30' } });
  expect(kutu.getAttribute('aria-activedescendant')).toBeNull();
  // false: Enter formu da göndermez.
  expect(fireEvent.keyDown(kutu, { key: 'Enter' })).toBe(false);
  expect(secili()).toBeNull();
  await waitFor(() => { expect(kutu.getAttribute('aria-activedescendant')).not.toBeNull(); });
  fireEvent.keyDown(kutu, { key: 'Enter' });
  expect(secili()).toBe('ORN malzeme 30 ORN-M-30');
});

it('önceki listedeyken basılan ok yeni listede satır işaretlemez', async () => {
  const kutu = await ac();
  fireEvent.change(kutu, { target: { value: 'ORN-M' } });
  fireEvent.keyDown(kutu, { key: 'ArrowUp' });
  await waitFor(() => { expect(kutu.getAttribute('aria-activedescendant')).toMatch(/-0$/); });
});
