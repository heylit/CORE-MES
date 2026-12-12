import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { ReactNode } from 'react';
import type { LogoOtomatikAlmaCevabi, LogoOtomatikAlmaTuru } from '#paylasilan/sozlesme/logo.ts';
import { AynaAyrintisi, AynaNo, AynaTutar, OtomatikAlmaSeridi, aynaParaMetni, type LogoAynaSatiri } from './disari.ts';

// SENKRON S0: değerler uydurma deneme değerleridir (ORN-).
const SALT: LogoAynaSatiri = {
  logoKayitNo: 5003, logoNo: 'ORN-TK-5003', tarih: '2026-12-11', cariKodu: 'ORN-C-2', firmaAdi: null, durum: 'salt',
  nedenler: ['Müşteri ORN-C-2 CORE\'da yok', 'Kalem ORN-K-2 CORE\'da yok'], sonDeneme: '2026-12-12T09:00:00Z', net: '1250.5', paraBirimi: 'TL',
  satirlar: [
    { kod: 'ORN-K-1', ad: 'ORN kalem', miktar: '2', birim: 'adet', birimFiyat: '50', tutar: '100', eksik: null },
    { kod: 'ORN-K-2', ad: 'ORN kalem 2', miktar: '1', birim: null, birimFiyat: null, tutar: null, eksik: 'CORE\'da yok' },
  ],
};
const sar = (c: ReactNode, veri?: LogoOtomatikAlmaCevabi, tur: LogoOtomatikAlmaTuru = 'satis-teklifi') => {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  if (veri) istemci.setQueryData(['logo', 'ayna', tur], veri);
  return render(<QueryClientProvider client={istemci}><MemoryRouter>{c}</MemoryRouter></QueryClientProvider>);
};
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Logo ayna satırı (SENKRON S0)', () => {
  it('liste hücreleri: Logo no ve durum rozeti, tutar "toplama girmez"; para metni Türkçe', () => {
    sar(<><AynaNo a={SALT} /><AynaTutar a={SALT} /></>);
    expect(screen.getByText('ORN-TK-5003')).toBeTruthy();
    expect(screen.getByText('Salt okunur')).toBeTruthy();
    expect(screen.getByText('1.250,50 TL')).toBeTruthy();
    expect(screen.getByText('toplama girmez')).toBeTruthy();
    expect(aynaParaMetni(null, 'TL')).toBe('—');
    expect(aynaParaMetni('-1234567.891', null)).toBe('−1.234.567,89');
  });

  it('ayrıntı: nedenler, eksiği açan sayfalar, Logo kalemleri ve CORE kartı; fiyatı gizli kalem "—"', () => {
    sar(<AynaAyrintisi tur="satis-teklifi" a={SALT} />);
    expect(screen.getByText('Logo\'dan geldi, CORE\'da eşleşmesi eksik')).toBeTruthy();
    expect(screen.getByText('Müşteri ORN-C-2 CORE\'da yok')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Müşteri-Tedarikçi' }).getAttribute('href')).toBe('/musteri-tedarikci');
    expect(screen.getByRole('link', { name: 'Malzemeler' }).getAttribute('href')).toBe('/malzemeler');
    expect(screen.getByText(/kendiliğinden CORE teklif olur/)).toBeTruthy();
    const satirlar = within(screen.getByRole('table')).getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell').map((h) => h.textContent));
    expect(satirlar).toEqual([
      ['ORN-K-1', 'ORN kalem', '2 adet', '50,00 TL', 'Var'],
      ['ORN-K-2', 'ORN kalem 2', '1', '—', 'CORE\'da yok'],
    ]);
  });

  it('bekleyen ve okunamayan satırın başlığı ve sonrası kendi metniyle', () => {
    sar(<AynaAyrintisi tur="satis-siparisi" a={{ ...SALT, durum: 'bekliyor', satirlar: [] }} />);
    expect(screen.getByText('Bekliyor: çift sayılmasın diye alınmadı')).toBeTruthy();
    expect(screen.getByText(/Logo gönderimi sayfasında CORE kaydına bağlanınca kalkar/)).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
    cleanup();
    sar(<AynaAyrintisi tur="satis-siparisi" a={{ ...SALT, durum: 'hata' }} />);
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(screen.getByText('Logo\'dan okunamadı')).toBeTruthy();
  });

  it('şerit tek cümle: son tur, bugün alınan, salt okunur sayısı; kapalıyken ayar yolu', () => {
    const veri: LogoOtomatikAlmaCevabi = {
      durum: 'calisiyor', sonTur: '2026-12-12T11:05:00Z', acanKisi: 'ORN Kisi A', durduNedeni: null, bugunAlinan: 6, alinamayanlar: [SALT], sonAlinanlar: [],
    };
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => undefined)));
    sar(<OtomatikAlmaSeridi tur="satis-teklifi" />, veri);
    expect(screen.getByText(/^Logo senkronu açık · son tur .+ · bugün 6 alındı · 1 salt okunur$/)).toBeTruthy();
    expect(document.body.textContent).toContain('ORN Kisi A adına Logo fiyatlarıyla verilmiş teklif açılır.');
    cleanup();
    sar(<OtomatikAlmaSeridi tur="satis-siparisi" />, veri, 'satis-siparisi');
    expect(document.body.textContent).toContain('ORN Kisi A adına taslak açılır.');
    cleanup();
    sar(<OtomatikAlmaSeridi tur="satis-teklifi" />, { ...veri, durum: 'kapali' });
    expect(screen.getByText(/Logo senkronu kapalı/)).toBeTruthy();
  });
});
