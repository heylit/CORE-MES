import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { rotalar } from './rotalar.tsx';
import { MUDUR, sunucuKur } from './test-ortak.tsx';
import { IKINCI_MENU_TANIMLARI, etkinMadde, menuMaddeleri } from '../../ortak/rota/ikinci-menu.ts';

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
    // 4604: Raflar ve Ayarlar sekmeleri kalktı; raf Depo haritası'nda, stok ayarları Sistem Ayarları'nda.
    ['/stok/raflar', '/stok/depo?bolum=harita'],
    ['/stok/raflar?bolum=liste', '/stok/depo?bolum=harita'],
    ['/stok/ayarlar', '/ayarlar?sekme=moduller&modul=stok'],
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
    ['/stok/konumlar/41?bolum=sayim', '/stok/depo/konumlar/41?bolum=sayim'],
    ['/stok/raflar/7', '/stok/depo/raflar/7'],
    ['/stok/baslangic-stogu', '/stok/malzemeler?pencere=baslangic'],
    ['/stok/komut-karti', '/stok?pencere=komut-karti'],
    ['/stok/yerlesim', '/stok/depo?bolum=harita'],
    ['/stok/hazirlik', '/stok?pencere=istekler'],
    ['/stok/istekler', '/stok?pencere=istekler'],
    ['/stok/toplama', '/stok?pencere=istekler'],
    ['/stok/sayim-duzeltme', '/stok?pencere=sayim'],
    ['/stok/sayim-duzeltme?sekme=sifirla&malzeme=921', '/stok?pencere=sayim&sekme=sifirla&malzeme=921'],
    ['/stok/sayim-onaylari', '/stok?pencere=sayim&sekme=onay'],
    ['/stok/seri-listeler', '/stok?pencere=seri-listeler'],
    ['/stok/hareketler?malzemeId=3', '/stok?bolum=yapilanlar&malzemeId=3'],
    ['/stok/malzeme-fisleri', '/stok?bolum=yapilanlar&liste=belgeler'],
    ['/stok/malzeme-fisleri?logoDurumu=hata', '/stok?bolum=yapilanlar&liste=belgeler&logoDurumu=hata'],
    ['/stok/refakat-kartlari', '/stok?bolum=yapilanlar&liste=akis'],
    ['/stok/refakat-kartlari?kart=12', '/stok?bolum=yapilanlar&liste=akis&kart=12'],
  ])('%s -> %s', async (eski, yeni) => {
    sunucuKur(MUDUR, {});
    ac(eski);
    await waitFor(() => expect(screen.getByTestId('konum').textContent).toBe(yeni));
  });

  it.each(['/stok/hazirlik/3'])(
    '%s yerinde kalır (menüde yok; Depo işleri "Diğer işlemler"den açılır)', async (adres) => {
      sunucuKur(MUDUR, {});
      ac(adres);
      await new Promise((r) => setTimeout(r, 20));
      expect(screen.getByTestId('konum').textContent).toBe(adres);
    });

  it('konum ve raf içi ikinci menüde Depo ve konumlar maddesini etkin gösterir (4470 D7)', () => {
    const stok = IKINCI_MENU_TANIMLARI.find((t) => t.kok === '/stok')!;
    for (const adres of ['/stok/depo/konumlar/41', '/stok/depo/raflar/7']) expect(etkinMadde(menuMaddeleri(stok), adres)?.anahtar).toBe('depo');
  });
});
