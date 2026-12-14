import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { rotalar } from './rotalar.tsx';
import { MUDUR, sunucuKur } from './test-ortak.tsx';

// 4470 D1: menüden kalkan sayfanın adresi yeni yerine gider, sorgu korunur (hedefin kendi sorgusu önce gelir). İş satırları
// tabloya geçene dek (D2, D3) liste sayfaları kendi adresinde kalır. Bir yönlendirme silinir ya da sorgu düşerse kırılır.
function Konum() {
  const { pathname, search } = useLocation();
  return <output data-testid="konum">{pathname + search}</output>;
}
function ac(adres: string) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={istemci}>
      <BildirimSaglayici>
        <MemoryRouter initialEntries={[adres]}>
          <Konum />
          <Routes>{rotalar.map((r) => <Route key={r.yol} path={r.yol} element={<r.ekran />} />)}</Routes>
        </MemoryRouter>
      </BildirimSaglayici>
    </QueryClientProvider>,
  );
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Stok eski adresleri (4470)', () => {
  it.each([
    ['/stok/konumlar', '/stok/depo'],
    ['/stok/konumlar?metin=A-01', '/stok/depo?metin=A-01'],
    ['/stok/raflar', '/stok/depo?bolum=raflar'],
    ['/stok/raflar?bolum=liste', '/stok/depo?bolum=raflar'],
    ['/stok/ayarlar', '/stok/depo?bolum=ayarlar'],
    ['/stok/kontrol', '/stok/malzemeler?bolum=olcu'],
    ['/stok/mal-kabul', '/stok?pencere=mal-kabul'],
    ['/stok/mal-kabul?emir=7', '/stok?pencere=mal-kabul&emir=7'],
    ['/stok/sepet', '/stok?pencere=transfer'],
    ['/stok/depo-sevk', '/stok?tur=sevk&pencere=sevk'],
    ['/stok/defter-farklari', '/stok/malzemeler?gorunum=defter'],
    ['/stok/sahipsiz-statulu', '/stok/malzemeler?gorunum=sahipsiz'],
    ['/stok/malzemeler/kimyasallar?metin=yag', '/stok/malzemeler?tur=kimyasal&metin=yag'],
    ['/stok/kesici-takimlar', '/stok/malzemeler?tur=takim'],
    ['/stok/malzemeler/aparatlar', '/stok/malzemeler?tur=aparat'],
  ])('%s -> %s', async (eski, yeni) => {
    sunucuKur(MUDUR, {});
    ac(eski);
    await waitFor(() => expect(screen.getByTestId('konum').textContent).toBe(yeni));
  });

  it.each(['/stok/hazirlik', '/stok/hareketler?malzemeId=3', '/stok/sayim-duzeltme',
    '/stok/malzeme-fisleri', '/stok/refakat-kartlari', '/stok/seri-listeler', '/stok/baslangic-stogu', '/stok/komut-karti'])(
    '%s yerinde kalır (menüde yok; Depo işleri "Diğer işlemler"den açılır)', async (adres) => {
      sunucuKur(MUDUR, {});
      ac(adres);
      await new Promise((r) => setTimeout(r, 20));
      expect(screen.getByTestId('konum').textContent).toBe(adres);
    });
});
