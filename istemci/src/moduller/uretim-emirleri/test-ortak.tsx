import { vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { ComponentType } from 'react';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';

export const YAZAR: Kullanici = { id: 7, ad: 'Deneme Planlamaci', islemler: ['sayfa.uretim-emirleri', 'uretim-emirleri.emir-ac', 'uretim-emirleri.rotasiz-ac', 'uretim-emirleri.duzenle', 'uretim-emirleri.adim-yaz', 'uretim-emirleri.bol-birlestir', 'uretim-emirleri.plana-al', 'uretim-emirleri.beklet', 'uretim-emirleri.iptal'] };
export const OKUYUCU: Kullanici = { id: 9, ad: 'Deneme Okuyucu', islemler: ['sayfa.uretim-emirleri'] };
// Kayıt listesini okuyamayan operatör: emrin Kayıtlar sekmesinde yalnız emrin kendi defterini görür (5425).
export const TERMINALCI: Kullanici = { ...OKUYUCU, islemler: ['terminal.uret'] };

export const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });

// kimlik: tekrar korumalı komutun `istek-kimligi` başlığı; başlıksız istekte yoktur.
export interface Istek { yontem: string; yol: string; govde: unknown; kimlik?: string }

// Yol → cevap; bilinmeyen yol 404. Gelen istekler sırasıyla kaydedilir.
export function sunucuKur(kullanici: Kullanici, yollar: Record<string, (govde: unknown, sorgu: URLSearchParams) => Response | Promise<Response>>) {
  const istekler: Istek[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    const yontem = secenek?.method ?? 'GET';
    const govde = secenek?.body ? JSON.parse(String(secenek.body)) : undefined;
    const kimlik = (secenek?.headers as Record<string, string> | undefined)?.['istek-kimligi'];
    istekler.push({ yontem, yol, govde, ...(kimlik === undefined ? {} : { kimlik }) });
    if (yol === '/oturum') return json(200, { kullanici } satisfies OturumCevabi);
    const anahtar = `${yontem} ${yol.split('?')[0]}`;
    const isle = yollar[anahtar] ?? yollar[`${yontem} ${yol}`];
    return isle ? isle(govde, new URLSearchParams(yol.split('?')[1])) : json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  return istekler;
}

export function ac(ekranlar: { yol: string; ekran: ComponentType }[], adres: string) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={istemci}>
      <BildirimSaglayici>
        <MemoryRouter initialEntries={[adres]} useTransitions={false}>
          <Routes>
            {ekranlar.map((e) => <Route key={e.yol} path={e.yol} element={<e.ekran />} />)}
            <Route path="*" element={<p>Başka sayfa</p>} />
          </Routes>
        </MemoryRouter>
      </BildirimSaglayici>
    </QueryClientProvider>,
  );
  return istemci;
}

// 5655: listenin süzgeçleri "Filtre" düğmesinin panelindedir; panel seçimden sonra açık kalır.
export function filtrePaneli(): HTMLElement {
  if (screen.queryByRole('group', { name: 'Filtre' }) === null) fireEvent.click(screen.getByRole('button', { name: /^Filtre( \(\d+\))?$/ }));
  return screen.getByRole('group', { name: 'Filtre' });
}
