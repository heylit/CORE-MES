import { vi } from 'vitest';
import { render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import type { Teslim } from '#paylasilan/sozlesme/stok.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { rotalar } from './rotalar.tsx';

// Stok yazan ama tanım ve geri alma yetkisi olmayan kişi (depo rolü kart #1225'ten beri tanım da taşır).
export const DEPOCU: Kullanici = { id: 5, ad: 'Deneme Depocu', islemler: ['sayfa.stok', 'stok.giris', 'stok.cikis', 'stok.transfer', 'stok.sayim', 'stok.toplama'] };
// Teslim açan uçların (gönder, çek, okutarak al, serbest al) cevabı için en küçük geçerli teslim kaydı.
export const ornekTeslim = (ek: Partial<Teslim> = {}): Teslim => ({
  id: 900, no: 'TS-000900', malzemeId: 901, malzemeAd: 'Deneme sac', miktar: '1.000', partiId: null, statuId: null,
  kaynak: { konumId: 5, kod: 'KABUL', ad: 'Mal kabul', istasyonId: null }, hedef: { konumId: 40, kod: 'IST-4', ad: 'Torna 1', istasyonId: 4 },
  uretimEmriId: null, istekId: null, aciklama: null, durum: 'yolda', alinan: null, redNedeni: null, gonderenAd: 'Deneme Depocu', kapatanAd: null, aliciAd: null,
  gonderim: '2026-11-11T08:00:00Z', kapanis: null, surum: 1, ...ek,
});
export const OKUYUCU: Kullanici = { id: 6, ad: 'Deneme Okuyucu', islemler: ['sayfa.stok'] };
export const MUDUR: Kullanici = { id: 7, ad: 'Deneme Müdür', islemler: ['sayfa.stok', 'stok.giris', 'stok.cikis', 'stok.transfer', 'stok.sayim', 'stok.konum-yaz', 'stok.raf-yaz', 'stok.harita-yaz', 'stok.malzeme-ayari', 'stok.geri-al', 'stok.toplama'] };

export const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
export interface Istek { yontem: string; yol: string; govde: unknown }

// Yol → cevap; bilinmeyen yol 404. Gelen istekler sırasıyla kaydedilir.
export function sunucuKur(kullanici: Kullanici, yollar: Record<string, (govde: unknown) => Response | Promise<Response>>) {
  const istekler: Istek[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    const yontem = secenek?.method ?? 'GET';
    const govde = secenek?.body ? JSON.parse(String(secenek.body)) : undefined;
    istekler.push({ yontem, yol, govde });
    if (yol === '/oturum') return json(200, { kullanici } satisfies OturumCevabi);
    const isle = yollar[`${yontem} ${yol}`] ?? yollar[`${yontem} ${yol.split('?')[0]}`];
    return isle ? isle(govde) : json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  return istekler;
}

export function ac(adres: string) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={istemci}>
      <BildirimSaglayici>
        <MemoryRouter initialEntries={[adres]}>
          <Routes>{rotalar.map((r) => <Route key={r.yol} path={r.yol} element={<r.ekran />} />)}</Routes>
        </MemoryRouter>
      </BildirimSaglayici>
    </QueryClientProvider>,
  );
}
