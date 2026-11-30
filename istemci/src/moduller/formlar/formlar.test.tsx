import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { KayitCevabi, KayitListesiCevabi, SablonListesiCevabi, SablonTasarimCevabi } from '#paylasilan/sozlesme/formlar.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { KayitSayfasi } from './FormDoldur.tsx';
import { FormListesi, KayitListesi } from './Formlar.tsx';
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

function ac(icerik: ReactNode, adres = '/') {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter initialEntries={[adres]}>{icerik}</MemoryRouter></BildirimSaglayici></QueryClientProvider>);
}

const KAYIT = {
  id: 7, no: 'FK-2026-0007', durum: 'taslak',
  sablon: {
    sablonId: 3, surumId: 9, kod: 'ORN-FR-021', ad: 'ORN-Giriş Kontrol Formu', kategori: 'Kalite', yon: 'dikey', revNo: '03', revTarihi: '2026-09-12',
    icerik: { ogeler: [
      { anahtar: 'miktar', baslik: 'Miktar', ipucu: null, tur: 'alan', tip: 'sayi', zorunlu: true, birim: 'adet', secenekler: [] },
      { anahtar: 'kontrol', baslik: 'Kontrol maddeleri', ipucu: null, tur: 'kontrol-maddeleri', maddeler: ['ORN-Ambalaj hasarsız'], udVar: false },
      { anahtar: 'olcum', baslik: 'Ölçüm sonuçları', ipucu: null, tur: 'tablo', satirEnCok: 50, sutunlar: [
        { ad: 'Ölçü', tur: 'metin' }, { ad: 'Nominal', tur: 'nominal' }, { ad: 'Alt', tur: 'alt-tolerans' }, { ad: 'Üst', tur: 'ust-tolerans' }, { ad: 'Ölçülen', tur: 'olculen' },
      ] },
    ] },
  },
  cevaplar: {}, olcumSonuclari: {},
  hazirlayan: { id: 4, ad: 'ORN-Kalite Teknikeri' }, olusturma: '2026-11-30T09:15:00+03:00', guncelleme: null, onaylayan: null, onayZamani: null,
  yazabilir: true, surum: 1,
} satisfies KayitCevabi;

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

  it('kayıt kâğıt düzeninde doldurulur: ölçüm yazarken RED görünür, uygun değil açıklama ister, taslak sürümle kaydedilir', async () => {
    const gonderilen: unknown[] = [];
    vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
      if (adres.endsWith('/formlar/kayitlar/7')) return json(200, KAYIT);
      if (adres.endsWith('/kurum-logosu')) return json(200, { logo: null });
      if (adres.endsWith('/formlar/kayitlar/7/kaydet')) { gonderilen.push(JSON.parse(String(secenek?.body))); return json(200, { ...KAYIT, surum: 2 }); }
      return json(404, { kod: 'BULUNAMADI', mesaj: 'yok' });
    }));
    ac(<Routes><Route path="/formlar/kayitlar/:id" element={<KayitSayfasi />} /></Routes>, '/formlar/kayitlar/7');
    expect(await screen.findByText('Kayıt no FK-2026-0007')).toBeTruthy();
    expect(screen.getByText('ORN-Kalite Teknikeri · 30.11.2026 09:15')).toBeTruthy();
    // UD seçeneği şablonda kapalıysa sütun yok.
    expect(screen.queryByRole('radio', { name: 'ORN-Ambalaj hasarsız: UD' })).toBeNull();
    fireEvent.change(screen.getByRole('textbox', { name: /^Miktar/ }), { target: { value: '12' } });
    fireEvent.click(screen.getByRole('radio', { name: 'ORN-Ambalaj hasarsız: Uygun değil' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'ORN-Ambalaj hasarsız: açıklama' }), { target: { value: 'ORN-Ezik koli' } });
    const hucre = (ad: string) => screen.getByRole('textbox', { name: `1. satır ${ad}` });
    fireEvent.change(hucre('Ölçü'), { target: { value: 'Çap' } });
    fireEvent.change(hucre('Nominal'), { target: { value: '40' } });
    fireEvent.change(hucre('Alt'), { target: { value: '-0,1' } });
    fireEvent.change(hucre('Üst'), { target: { value: '+0,1' } });
    fireEvent.change(hucre('Ölçülen'), { target: { value: '40,2' } });
    expect(screen.getByText('RED')).toBeTruthy();
    fireEvent.change(hucre('Ölçülen'), { target: { value: '40,05' } });
    expect(screen.getByText('KABUL')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Taslağı kaydet' }));
    await waitFor(() => expect(gonderilen).toHaveLength(1));
    expect(gonderilen[0]).toEqual({
      surum: 1,
      cevaplar: {
        miktar: { deger: '12' },
        kontrol: { maddeler: [{ cevap: 'uygun-degil', aciklama: 'ORN-Ezik koli' }] },
        olcum: { satirlar: [['Çap', '40', '-0,1', '+0,1', '40,05']] },
      },
    });
  });

  it('başkasının ya da onaydaki kaydı salt okunur açılır; kaydet düğmesi yoktur', async () => {
    vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
      if (adres.endsWith('/formlar/kayitlar/7')) return json(200, { ...KAYIT, yazabilir: false, durum: 'onay-bekliyor', cevaplar: { miktar: { deger: '5' } } });
      return json(200, { logo: null });
    }));
    ac(<Routes><Route path="/formlar/kayitlar/:id" element={<KayitSayfasi />} /></Routes>, '/formlar/kayitlar/7');
    const miktar = await screen.findByRole('textbox', { name: /^Miktar/ });
    expect((miktar as HTMLInputElement).disabled).toBe(true);
    expect((miktar as HTMLInputElement).value).toBe('5');
    expect(screen.getByText('Onay bekliyor')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Taslağı kaydet' })).toBeNull();
  });

  it('kayıt listesi adresteki süzgeçle ister ve kayda bağlanır', async () => {
    const istenen: string[] = [];
    const LISTE_K = { kayitlar: [{ id: 7, no: 'FK-2026-0007', sablonId: 3, kod: 'ORN-FR-021', ad: 'ORN-Giriş Kontrol Formu', revNo: '03', durum: 'taslak',
      hazirlayan: { id: 4, ad: 'ORN-Kalite Teknikeri' }, olusturma: '2026-11-30T09:15:00+03:00', guncelleme: null }], dahaVar: false } satisfies KayitListesiCevabi;
    vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
      istenen.push(adres);
      if (adres.includes('/formlar/kayitlar')) return json(200, LISTE_K);
      return json(200, LISTE);
    }));
    ac(<KayitListesi />, '/formlar/kayitlar?sablon=3');
    const bag = await screen.findByRole('link', { name: /FK-2026-0007/ });
    expect(bag.getAttribute('href')).toBe('/formlar/kayitlar/7');
    expect(istenen.some((a) => a.endsWith('/formlar/kayitlar?sablonId=3'))).toBe(true);
  });
});
