import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { SablonListesiCevabi, SablonTasarimCevabi } from '#paylasilan/sozlesme/formlar.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { FormListesi } from './Formlar.tsx';
import { FormTasarlayici } from './FormTasarlayici.tsx';
import { ayarEkranlari } from './ayar-ekranlari.tsx';

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });

const LISTE = {
  sablonlar: [{ id: 3, kod: 'ORN-FR-021', ad: 'ORN-Giriş Kontrol Formu', kategori: 'Kalite', durum: 'yayinda', yon: 'dikey', revNo: '03', revTarihi: '2026-09-12', guncelleme: null, surum: 4 }],
} satisfies SablonListesiCevabi;

const TASARIM = {
  id: 3,
  bilgi: { kod: 'ORN-FR-021', ad: 'ORN-Giriş Kontrol Formu', kategori: 'Kalite', yon: 'dikey', dolduranRoller: [], onaylayanRoller: [2] },
  durum: 'yayinda',
  icerik: { ogeler: [
    { anahtar: 'tedarikci', baslik: 'Tedarikçi', ipucu: null, tur: 'bagli-alan', kaynak: 'firma', zorunlu: true },
    { anahtar: 'kontrol', baslik: 'Kontrol maddeleri', ipucu: null, tur: 'kontrol-maddeleri', maddeler: ['ORN-Ambalaj hasarsız'], udVar: true },
  ] },
  revizyonlar: [{ id: 9, revNo: '03', revTarihi: '2026-09-12', yayinlayan: 'ORN-Yönetici', zaman: '2026-09-12T08:00:00Z' }],
  surum: 4,
} satisfies SablonTasarimCevabi;

function ac(icerik: ReactNode) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter>{icerik}</MemoryRouter></BildirimSaglayici></QueryClientProvider>);
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Ortak Formlar (4016)', () => {
  it('tasarlayıcı Sistem Ayarları > Formlar altında ve yalnız şablon yazma işlemiyle görünür', () => {
    expect(ayarEkranlari.map((e) => [e.anahtar, e.bolum, e.islem])).toEqual([['sirket-formlari', 'form', 'formlar.sablon-yaz']]);
  });

  it('liste yayındaki formu kategorisiyle, doküman no ve revizyonuyla gösterir', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(200, LISTE)));
    ac(<FormListesi />);
    const bag = await screen.findByRole('link', { name: /ORN-Giriş Kontrol Formu/ });
    expect(bag.getAttribute('href')).toBe('/formlar/3');
    expect(within(bag).getByText('ORN-FR-021 · Rev 03 · 12.09.2026')).toBeTruthy();
  });

  it('öğe eklenir ve taslak kaydı son okunan sürümle gider; başlık doküman no ve revizyonu taşır', async () => {
    const gonderilen: unknown[] = [];
    vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
      if (adres.endsWith('/formlar/tasarim')) return json(200, LISTE);
      if (adres.endsWith('/formlar/tasarim/3')) return json(200, TASARIM);
      if (adres.endsWith('/roller')) return json(200, { roller: [{ id: 2, ad: 'ORN-Kalite', yonetici: false }] });
      if (adres.endsWith('/kurum-logosu')) return json(200, { logo: null });
      if (adres.endsWith('/formlar/tasarim/3/kaydet')) { gonderilen.push(JSON.parse(String(secenek?.body))); return json(200, { ...TASARIM, surum: 5 }); }
      return json(404, { kod: 'BULUNAMADI', mesaj: 'yok' });
    }));
    ac(<FormTasarlayici />);
    const baslik = await screen.findByRole('group', { name: 'Form başlığı' });
    expect(within(baslik).getByText('ORN-FR-021')).toBeTruthy();
    expect(within(baslik).getByText('12.09.2026')).toBeTruthy();
    const kaydet = screen.getByRole('button', { name: 'Taslağı kaydet' });
    expect((kaydet as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: /Tablo \/ ölçüm tablosu/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Ölçüm tablosu yap' }));
    fireEvent.click(kaydet);
    await waitFor(() => expect(gonderilen).toHaveLength(1));
    const govde = gonderilen[0] as { surum: number; icerik: { ogeler: { tur: string; sutunlar?: { tur: string }[] }[] } };
    expect(govde.surum).toBe(4);
    expect(govde.icerik.ogeler.map((o) => o.tur)).toEqual(['bagli-alan', 'kontrol-maddeleri', 'tablo']);
    expect(govde.icerik.ogeler[2]?.sutunlar?.map((s) => s.tur)).toEqual(['metin', 'nominal', 'alt-tolerans', 'ust-tolerans', 'olculen']);
  });
});
