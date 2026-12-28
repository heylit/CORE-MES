import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { ReactNode } from 'react';
import type { LogoOtomatikAlmaCevabi, LogoOtomatikAlmaTuru } from '#paylasilan/sozlesme/logo.ts';
import { AynaAyrintisi, AynaNo, AynaTutar, LogoSenkronDugmesi, aynaParaMetni, type LogoAynaSatiri } from './disari.ts';
import { SENKRON_GECIKME_MS, senkronOzeti } from './LogoSenkronDugmesi.tsx';
import { GECMIS_FIS_ILETISI } from './AynaSatiri.tsx';
import { malzemeLogoParcalariniKur } from '../../ortak/arayuz/malzeme-logo-yuvasi.tsx';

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
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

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
    cleanup();
    // 4515 (1 a): senkrondan önceki fiş kendiliğinden alınmaz; ayrıntı "CORE'a al" der, "kendiliğinden" demez.
    sar(<AynaAyrintisi tur="satis-teklifi" a={{ ...SALT, gecmis: true }} />);
    expect(screen.getByText((_, o) => o?.tagName === 'P' && (o.textContent ?? '').startsWith(GECMIS_FIS_ILETISI))).toBeTruthy();
    expect(screen.queryByText(/kendiliğinden CORE teklif olur/)).toBeNull();
    cleanup();
    sar(<AynaAyrintisi tur="satis-teklifi" a={SALT} />);
    const satirlar = within(screen.getByRole('table')).getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell').map((h) => h.textContent));
    expect(satirlar).toEqual([
      ['ORN-K-1', 'ORN kalem', '2 adet', '50,00 TL', 'Var'],
      ['ORN-K-2', 'ORN kalem 2', '1', '—', 'CORE\'da yok'],
    ]);
  });

  // 4667: talep kaleminde hizmet satırı "Hizmet" rozetiyle; Logo'dan malzeme kartı alma eylemi hizmet satırında çizilmez. Başka tür numarasıyla.
  it('talep kalemi türü: Hizmet rozeti, hizmette malzeme alma eylemi yok, başka tür numarası', () => {
    malzemeLogoParcalariniKur({ KalemEylemleri: ({ kod }: { kod: string }) => <button type="button">{`CORE'a al ${kod}`}</button> } as never);
    const talep: LogoAynaSatiri = {
      ...SALT, logoNo: 'ORN-TF-7', cariKodu: null, net: null, paraBirimi: null,
      satirlar: [
        { kod: 'ORN-M-1', ad: 'ORN malzeme', miktar: '2', birim: 'adet', birimFiyat: null, tutar: null, eksik: 'CORE\'da yok', satirTuru: 0 },
        { kod: 'ORN-H-1', ad: 'ORN hizmet', miktar: '1', birim: 'adet', birimFiyat: null, tutar: null, eksik: 'CORE\'da yok', satirTuru: 4 },
        { kod: null, ad: null, miktar: '1', birim: null, birimFiyat: null, tutar: null, eksik: 'Malzeme ya da hizmet değil', satirTuru: 3 },
      ],
    };
    try {
      sar(<AynaAyrintisi tur="satin-alma-talebi" a={talep} />);
      const satirlar = within(screen.getByRole('table')).getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell').map((h) => h.textContent));
      expect(satirlar).toEqual([
        ['ORN-M-1', 'ORN malzeme', '2 adet', 'CORE\'da yok' + 'CORE\'a al ORN-M-1'],
        ['ORN-H-1Hizmet', 'ORN hizmet', '1 adet', 'CORE\'da yok'],
        ['—Tür 3', '—', '1', 'Malzeme ya da hizmet değil'],
      ]);
    } finally {
      malzemeLogoParcalariniKur(null);
    }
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

  it('4434 düğme: başlıkta yalnız küçük Logo düğmesi; basınca yan pencerede tek cümle, açılış kişisi; kapalıyken ayar yolu', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-12T11:10:00Z'));
    const veri: LogoOtomatikAlmaCevabi = {
      durum: 'calisiyor', sonTur: '2026-12-12T11:05:00Z', acanKisi: 'ORN Kisi A', durduNedeni: null, bugunAlinan: 6, alinamayanlar: [SALT], sonAlinanlar: [],
    };
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => undefined)));
    sar(<LogoSenkronDugmesi tur="satis-teklifi" />, veri);
    expect(screen.queryByText(/Logo senkronu açık/)).toBeNull();
    const dugme = screen.getByRole('button', { name: 'Logo senkronu: açık, 1 bekliyor' });
    expect(dugme.getAttribute('data-ton')).toBe('uyari');
    fireEvent.click(dugme);
    const p = screen.getByRole('dialog', { name: 'Logo senkronu' });
    expect(within(p).getByText(/^Logo senkronu açık · son tur .+ · bugün 6 alındı · 1 bekliyor$/)).toBeTruthy();
    expect(p.textContent).toContain('ORN Kisi A adına Logo fiyatlarıyla verilmiş teklif açılır, eksiği olan listede bekler.');
    expect(within(p).getByRole('table', { name: 'Logo\'dan alınamayan teklifler' }).textContent).toContain('ORN-TK-5003');
    expect(p.textContent).not.toContain('15 dakikadan uzun');
    cleanup();
    sar(<LogoSenkronDugmesi tur="satis-siparisi" />, veri, 'satis-siparisi');
    fireEvent.click(screen.getByRole('button', { name: /^Logo senkronu:/ }));
    expect(document.body.textContent).toContain('ORN Kisi A adına taslak açılır, eksiği olan listede bekler.');
    cleanup();
    sar(<LogoSenkronDugmesi tur="satis-teklifi" />, { ...veri, durum: 'kapali' });
    const kapali = screen.getByRole('button', { name: 'Logo senkronu: kapalı' });
    expect(kapali.getAttribute('data-ton')).toBe('kapali');
    fireEvent.click(kapali);
    expect(screen.getByText(/Logo senkronu kapalı\. Açmak için Sistem Ayarları > Logo \(muhasebe\)\./)).toBeTruthy();
  });

  it('4434 güncellik: tamam yalnız açık, bekleyensiz ve son tur 15 dakika içindeyse; gecikme, durdu ve eski yardımcı renk değiştirir', () => {
    const t = Date.parse('2026-12-12T11:05:00Z');
    const d: LogoOtomatikAlmaCevabi = {
      durum: 'calisiyor', sonTur: '2026-12-12T11:05:00Z', acanKisi: null, durduNedeni: null, bugunAlinan: 0, alinamayanlar: [], sonAlinanlar: [],
    };
    expect(senkronOzeti(d, t + SENKRON_GECIKME_MS)).toMatchObject({ ton: 'tamam', gecikti: false });
    expect(senkronOzeti(d, t + SENKRON_GECIKME_MS + 1)).toMatchObject({ ton: 'uyari', gecikti: true });
    expect(senkronOzeti(d, t + SENKRON_GECIKME_MS + 1).kisa).toMatch(/gecikti$/);
    expect(senkronOzeti({ ...d, sonTur: null }, t)).toMatchObject({ ton: 'uyari', kisa: 'henüz tur yok', gecikti: true });
    expect(senkronOzeti({ ...d, alinamayanlar: [SALT, SALT] }, t)).toMatchObject({ ton: 'uyari', kisa: 'açık, 2 bekliyor' });
    expect(senkronOzeti({ ...d, durum: 'durdu' }, t).ton).toBe('hata');
    expect(senkronOzeti({ ...d, durum: 'yardimci-eski' }, t).ton).toBe('uyari');
    expect(senkronOzeti({ ...d, durum: 'kapali' }, t).ton).toBe('kapali');
  });

  it('4434 gecikme pencerede söylenir', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-12T12:00:00Z'));
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => undefined)));
    sar(<LogoSenkronDugmesi tur="satis-teklifi" />, {
      durum: 'calisiyor', sonTur: '2026-12-12T11:05:00Z', acanKisi: null, durduNedeni: null, bugunAlinan: 0, alinamayanlar: [], sonAlinanlar: [],
    });
    const dugme = screen.getByRole('button', { name: /^Logo senkronu: son tur .+, gecikti$/ });
    expect(dugme.getAttribute('data-ton')).toBe('uyari');
    fireEvent.click(dugme);
    expect(screen.getByText(/15 dakikadan uzun geçti/)).toBeTruthy();
  });
});
