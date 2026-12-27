import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import type { BakiyeSatiri, KonumAyrintiCevabi } from '#paylasilan/sozlesme/stok.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { rotalar } from './rotalar.tsx';
import { DEPOCU, json, sunucuKur } from './test-ortak.tsx';

const bakiye = (konumId: number, konumKod: string): BakiyeSatiri => ({
  id: konumId * 10, malzemeId: 921, malzemeAd: 'Deneme flanş', konumId, konumKod, partiId: 77, partiEtiketi: 'LOT-DENEME-77', miktar: '10.000',
  ilkGiris: '2026-10-28T09:00:00+03:00', ambalaj: null, statuId: null, kaliteDurumu: 'serbest',
});
const konum = (id: number, kod: string): KonumAyrintiCevabi => ({
  konum: { id, kod, tur: 'raf_gozu', ad: null, depoId: 1, depoKod: 'ANA', rafId: null, bolmeNo: null, katNo: null, sonSayim: null, aktif: true, satirSayisi: 1, haritaGozId: null, haritaAlanId: null, surum: 3 },
  raf: null, bakiyeler: [bakiye(id, kod), { ...bakiye(id, kod), id: id * 10 + 1, partiId: 78, partiEtiketi: 'LOT-DENEME-78' }], haritaYeri: null, zemin: null, pasif: null, sonHareketId: 90,
});
function Yer() {
  const { pathname, search } = useLocation();
  const git = useNavigate();
  return (
    <>
      <output data-testid="yer">{pathname + search}</output>
      <button type="button" onClick={() => { void git('/stok/konumlar/42?bolum=sayim'); }}>Öteki konum</button>
      <button type="button" onClick={() => { void git(-1); }}>Geri git</button>
    </>
  );
}
function ac(adres: string) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <BildirimSaglayici><MemoryRouter initialEntries={[adres]}>
        <Yer /><Routes>{rotalar.map((r) => <Route key={r.yol} path={r.yol} element={<r.ekran />} />)}</Routes>
      </MemoryRouter></BildirimSaglayici>
    </QueryClientProvider>,
  );
}
const yer = () => screen.getByTestId('yer').textContent;
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Geri ile önceki konuma dönünce', () => {
  it('arama kendi konumunun adresinde kalır (5237)', async () => {
    sunucuKur(DEPOCU, { 'GET /stok/konumlar/41': () => json(200, konum(41, 'A-01-1')), 'GET /stok/konumlar/42': () => json(200, konum(42, 'A-01-2')) });
    ac('/stok/depo/konumlar/41');
    fireEvent.change(await screen.findByRole('searchbox', { name: 'Gözdeki stokta ara' }), { target: { value: 'flanş' } });
    await waitFor(() => { expect(yer()).toBe('/stok/depo/konumlar/41?ara=flan%C5%9F'); });
    fireEvent.click(screen.getByRole('button', { name: 'Öteki konum' }));
    await screen.findByRole('heading', { name: /A-01-2/ });
    fireEvent.click(screen.getByRole('tab', { name: /^Malzemeler/ }));
    fireEvent.change(await screen.findByRole('searchbox', { name: 'Gözdeki stokta ara' }), { target: { value: 'lot' } });
    await waitFor(() => { expect(yer()).toBe('/stok/depo/konumlar/42?ara=lot'); });
    fireEvent.click(screen.getByRole('button', { name: 'Geri git' }));
    await screen.findByRole('heading', { name: /A-01-1/ });
    fireEvent.change(await screen.findByRole('searchbox', { name: 'Gözdeki stokta ara' }), { target: { value: 'çubuk' } });
    await waitFor(() => { expect(yer()).toBe('/stok/depo/konumlar/41?ara=%C3%A7ubuk'); });
  });
});
