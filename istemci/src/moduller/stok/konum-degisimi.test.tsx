import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import type { BakiyeSatiri, KonumAyrintiCevabi } from '#paylasilan/sozlesme/stok.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { kirliAdlar } from '../../ortak/rota/ayrilma-uyarisi.tsx';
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
function Gecis() {
  const git = useNavigate();
  return (
    <>
      <button type="button" onClick={() => { void git('/stok/konumlar/42?bolum=sayim'); }}>Öteki konum</button>
      <button type="button" onClick={() => { void git(-1); }}>Geri git</button>
    </>
  );
}
function ac(adres: string) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <BildirimSaglayici><MemoryRouter initialEntries={[adres]}>
        <Gecis /><Routes>{rotalar.map((r) => <Route key={r.yol} path={r.yol} element={<r.ekran />} />)}</Routes>
      </MemoryRouter></BildirimSaglayici>
    </QueryClientProvider>,
  );
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

// Geri, bir konum sayfasından ötekine rotayı değiştirmeden döner; ekran yeniden kurulmazsa öncekinin yazdıkları kalır.
describe('Geri ile önceki konuma dönünce', () => {
  it('öteki konumda yazılan sayım bu konuma geçmez (kart 5289)', async () => {
    sunucuKur(DEPOCU, {
      'GET /stok/konumlar/41': () => json(200, konum(41, 'A-01-1')), 'GET /stok/konumlar/42': () => json(200, konum(42, 'A-01-2')),
      'GET /stok/hareketler': () => json(200, { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 50 }),
    });
    ac('/stok/depo/konumlar/41?bolum=sayim');
    await screen.findByRole('heading', { name: /A-01-1/ });
    fireEvent.click(screen.getByRole('button', { name: 'Öteki konum' }));
    await screen.findByRole('heading', { name: /A-01-2/ });
    fireEvent.click(await screen.findByRole('button', { name: /Kör sayım/ }));
    fireEvent.change(await screen.findByLabelText('Sayılan Deneme flanş LOT-DENEME-77'), { target: { value: '9' } });
    fireEvent.click(screen.getByRole('button', { name: 'Geri git' }));
    await screen.findByRole('heading', { name: /A-01-1/ });
    expect(screen.queryByRole('button', { name: 'Sayımı kaydet' })).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: /Kör sayım/ }));
    expect((await screen.findByLabelText<HTMLInputElement>('Sayılan Deneme flanş LOT-DENEME-77')).value).toBe('');
  });

  it('yarım kalan sayım kaydedilmemiş iştir, sayfadan ayrılırken sorulur; Vazgeç ile kalkar (kart 5290)', async () => {
    sunucuKur(DEPOCU, {
      'GET /stok/konumlar/41': () => json(200, konum(41, 'A-01-1')), 'GET /stok/hareketler': () => json(200, { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 50 }),
    });
    ac('/stok/depo/konumlar/41?bolum=sayim');
    fireEvent.click(await screen.findByRole('button', { name: /Kör sayım/ }));
    const kutu = await screen.findByLabelText('Sayılan Deneme flanş LOT-DENEME-77');
    expect(kirliAdlar()).toEqual([]);
    fireEvent.change(kutu, { target: { value: '9' } });
    expect(kirliAdlar()).toEqual(['A-01-1 sayımı']);
    fireEvent.click(screen.getByRole('button', { name: 'Vazgeç' }));
    expect(kirliAdlar()).toEqual([]);
  });
});
