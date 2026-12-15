import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type { IsKutusuCevabi, MalKabulOzeti } from '#paylasilan/sozlesme/stok.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { rotalar } from './rotalar.tsx';
import { ISLER_BOS } from './isler-ornek.ts';
import { DEPOCU, MUDUR, OKUYUCU, json, sunucuKur } from './test-ortak.tsx';

// 4470 D8a: komut kartı, başlangıç stoğu ve yerleşim düzenleyici ayrı sayfa değil, kendi sayfasının penceresidir. Pencere
// adreste durur (yer imi ve eski adres açar); kapanınca yalnız pencere parametresi silinir, sayfa değişmez. Veriler uydurmadır.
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
const konum = () => screen.getByTestId('konum').textContent;
const BOS_KUTU = { kabuldeBekleyen: 0, eksiBakiye: 0, kritik: 0, sayimBekleyen: 0, logoFarki: 0, logoHatasi: 0, fasondaEksik: 0, fasonEksikGonderimi: 0 } satisfies IsKutusuCevabi;
const ISLER = { 'GET /stok/isler': () => json(200, ISLER_BOS), 'GET /stok/is-kutusu': () => json(200, BOS_KUTU) };
const BELGE: MalKabulOzeti = {
  id: 42, no: 'ORN-MK-0042', tur: 'baslangic', irsaliyeNo: null, irsaliyeTarihi: null, zaman: '2026-11-12T14:05:00+03:00', kisiAd: 'ORN Depo Sorumlusu',
  satirSayisi: 2, farkSayisi: 0, duzeltilenId: null, duzeltenId: null, malzemeSayisi: 2,
};
const MALZEMELER = {
  'GET /stok/malzemeler': () => json(200, { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 50 }), 'GET /stok/panel': () => json(200, { malzemeCesidi: 0, kritik: 0, eksi: 0, kabulde: 0 }),
  'GET /stok/mal-kabuller': () => json(200, { satirlar: [BELGE], toplam: 1, sayfa: 1, sayfaBoyu: 50 }),
};

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Komut kartı Depo işleri penceresinde (4470 D8a)', () => {
  it('Diğer işlemler > Komut kartını bas sayfa değiştirmeden pencereyi açar; kapatınca pencere parametresi silinir', async () => {
    const istekler = sunucuKur(DEPOCU, ISLER);
    ac('/stok?tur=sevk');
    fireEvent.click(await screen.findByRole('button', { name: 'Depo işleri: diğer işlemler' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: /Komut kartını bas/ }));
    const pencere = await screen.findByRole('dialog', { name: 'Komut kartı' });
    expect(konum()).toBe('/stok?tur=sevk&pencere=komut-karti');
    expect(within(pencere).getAllByRole('img', { name: /^QR: CMD:/ }).length).toBeGreaterThan(20);
    const yazdir = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    fireEvent.click(within(pencere).getByRole('button', { name: 'Yazdır' }));
    expect(yazdir).toHaveBeenCalledTimes(1);
    yazdir.mockRestore();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kapat' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Komut kartı' })).toBeNull());
    expect(konum()).toBe('/stok?tur=sevk');
    expect(istekler.some((i) => i.yontem === 'POST')).toBe(false);
  });
});

describe('Başlangıç stoğu Malzemeler penceresinde (4470 D8a)', () => {
  it('Diğer işlemler > Başlangıç stoğu yükle pencereyi açar: belgeler, şablon ve yükleme; kapatınca listede kalır', async () => {
    sunucuKur(DEPOCU, MALZEMELER);
    ac('/stok/malzemeler?gorunum=sahipsiz');
    fireEvent.click(await screen.findByRole('button', { name: 'Malzemeler: diğer işlemler' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: /Başlangıç stoğu yükle/ }));
    const pencere = await screen.findByRole('dialog', { name: 'Başlangıç stoğu' });
    expect(konum()).toBe('/stok/malzemeler?gorunum=sahipsiz&pencere=baslangic');
    expect(await within(pencere).findByRole('table', { name: 'Başlangıç stoğu belgeleri' })).toBeTruthy();
    expect(within(pencere).getByRole('button', { name: 'Şablonu indir' })).toBeTruthy();
    expect(within(pencere).getByRole('button', { name: 'Dosya yükle' })).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kapat' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Başlangıç stoğu' })).toBeNull());
    expect(konum()).toBe('/stok/malzemeler?gorunum=sahipsiz');
  });

  it('mal kabul yetkisi olmayana menü yok; eski adresle açılan pencere yalnız belgeleri gösterir, yükleme yok', async () => {
    sunucuKur(OKUYUCU, MALZEMELER);
    ac('/stok/baslangic-stogu');
    const pencere = await screen.findByRole('dialog', { name: 'Başlangıç stoğu' });
    expect(await within(pencere).findByRole('table', { name: 'Başlangıç stoğu belgeleri' })).toBeTruthy();
    expect(within(pencere).queryByRole('button', { name: 'Dosya yükle' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Malzemeler: diğer işlemler' })).toBeNull();
  });
});

describe('Yerleşim düzenleyici Raflar sekmesinin penceresi (4470 D8a)', () => {
  it('Yerleşimi düzenle düğmesi yalnız Raflar sekmesinde; tıklayınca tam ekran pencere açılır', async () => {
    sunucuKur(MUDUR, { 'GET /stok/yerlesim': () => json(500, { kod: 'DENEME', ileti: 'Deneme hata' }) });
    ac('/stok/depo');
    await screen.findByRole('tab', { name: /Konumlar/, selected: true });
    expect(screen.queryByRole('button', { name: 'Yerleşimi düzenle' })).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: /Raflar/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Yerleşimi düzenle' }));
    expect(await screen.findByRole('dialog', { name: 'Depo yerleşimi' })).toBeTruthy();
    expect(konum()).toBe('/stok/depo?bolum=raflar&pencere=yerlesim');
  });

  it('?pencere=yerlesim başka sekmede açmaz', async () => {
    sunucuKur(MUDUR, {});
    ac('/stok/depo?bolum=harita&pencere=yerlesim');
    await screen.findByRole('tab', { name: /Depo haritası/, selected: true });
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.queryByRole('dialog', { name: 'Depo yerleşimi' })).toBeNull();
  });
});
