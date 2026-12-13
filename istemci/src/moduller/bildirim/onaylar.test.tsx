import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { OnaylarCevabi, OnaySatiri } from '#paylasilan/sozlesme/bildirim-onaylar.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { BekleyenOnaylar, OnayGecmisi } from './Onaylar.tsx';

// 4455 D1 (B Pano): modül kutuları, bekleyen tablo, satırdan kayda gidiş, boş durum. Veriler uydurmadır (ORN-).
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const once = (gun: number) => new Date(Date.now() - gun * 86_400_000).toISOString(); // saat-serbest: göreli gün farkı; ekran aynı şimdiyle sayar, tarih değeri sınanmaz

const satir = (id: number, modul: string, baslik: string, gelisGun: number, yol: string | null = `/${modul}`): OnaySatiri => ({
  id, tur: `${modul}.ornek-onay-bekliyor`, modul, baslik, metin: null, yol, geldi: once(gelisGun), kapandi: null, sonuc: null, kararVerenAdi: null, vekaletenAdi: null,
});

function kur(oge: React.ReactNode, cevaplar: { bekleyen?: OnaySatiri[]; gecmis?: OnaySatiri[]; islemler?: string[] }) {
  const cagrilar: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
    const yol = adres.replace('/api', '');
    cagrilar.push(yol);
    if (yol === '/oturum') return json(200, { kullanici: { id: 1, ad: 'ORN Onaycı', islemler: cevaplar.islemler ?? ['malzemeler.onayla', 'sayfa.onaylar'] } });
    const bekleyen = cevaplar.bekleyen ?? [];
    if (yol.startsWith('/bildirimler/onaylar?durum=bekleyen')) return json(200, { kayitlar: bekleyen, sayaclar: { bekleyen: bekleyen.length } } satisfies OnaylarCevabi);
    if (yol.startsWith('/bildirimler/onaylar?durum=gecmis')) return json(200, { kayitlar: cevaplar.gecmis ?? [], sayaclar: { bekleyen: bekleyen.length } } satisfies OnaylarCevabi);
    if (yol === '/kisiler/vekaletler') return json(200, { vekaletler: [], yeniVerebilir: true, herkesAdina: false, benId: 1 });
    return json(404, {});
  }));
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter initialEntries={['/onaylar']}>
      <Routes>
        <Route path="/onaylar" element={oge} />
        <Route path="/malzemeler" element={<p>Malzeme kartı ekranı</p>} />
        <Route path="/satin-alma/onaylar" element={<p>Satın alma onay ekranı</p>} />
      </Routes>
    </MemoryRouter></BildirimSaglayici></QueryClientProvider>,
  );
  return cagrilar;
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Onaylar ve Vekaletler, Bekleyen (4455 B Pano)', () => {
  it('modül kutuları sayıyı ve en eski bekleyişi gösterir; kutuya basınca tablo o modüle süzülür', async () => {
    kur(<BekleyenOnaylar />, {
      bekleyen: [satir(1, 'malzemeler', 'ORN-MK-1 kartı', 4), satir(2, 'malzemeler', 'ORN-MK-2 kartı', 0), satir(3, 'satin-alma', 'ORN-ST-1 talebi', 1)],
    });
    const kutular = await screen.findByRole('group', { name: 'Modüllere göre bekleyen' });
    const malzeme = within(kutular).getByRole('button', { name: /Malzeme/ });
    expect(malzeme.textContent).toContain('2');
    expect(malzeme.textContent).toContain('en eski 4 gün');
    expect(screen.getByText('3 bekliyor')).toBeTruthy();
    fireEvent.click(malzeme);
    expect(malzeme.getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryAllByText('ORN-ST-1 talebi').length).toBe(0);
    expect(screen.getAllByText('ORN-MK-1 kartı').length).toBeGreaterThan(0);
  });

  it('satıra basınca bildirimin yolu, yani kaydın onay ekranı açılır', async () => {
    kur(<BekleyenOnaylar />, { bekleyen: [satir(5, 'satin-alma', 'ORN-ST-2 talebi', 0, '/satin-alma/onaylar?talep=5')] });
    fireEvent.click((await screen.findAllByText('ORN-ST-2 talebi'))[0]!);
    expect(await screen.findByText('Satın alma onay ekranı')).toBeTruthy();
  });

  it('boş durum: "Bekleyen onayın yok." ve kutu yok', async () => {
    kur(<BekleyenOnaylar />, { bekleyen: [] });
    expect(await screen.findByText('Bekleyen onayın yok.')).toBeTruthy();
    expect(screen.queryByRole('group', { name: 'Modüllere göre bekleyen' })).toBeNull();
    expect(screen.getByText('0 bekliyor')).toBeTruthy();
  });

  it('satın alma onayı olmayan onaycıda vekalet listesi istenmez', async () => {
    const c = kur(<BekleyenOnaylar />, { bekleyen: [], islemler: ['malzemeler.onayla', 'sayfa.onaylar'] });
    expect(await screen.findByText('Vekalet şimdilik yalnız satın alma onayı için verilebiliyor.')).toBeTruthy();
    expect(c.includes('/kisiler/vekaletler')).toBe(false);
  });
});

describe('Onaylar ve Vekaletler, Geçmiş (4455)', () => {
  it('dönem cipi gün sınırını gönderir; kararı bilinmeyen kapanış "Kapandı"', async () => {
    const c = kur(<OnayGecmisi />, { gecmis: [{ ...satir(9, 'malzemeler', 'ORN-MK-9 kartı', 5), kapandi: once(1) }] });
    expect((await screen.findAllByText('Kapandı')).length).toBeGreaterThan(0);
    expect(c.some((y) => y === '/bildirimler/onaylar?durum=gecmis&gun=30')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Tümü' }));
    await vi.waitFor(() => { expect(c.some((y) => y === '/bildirimler/onaylar?durum=gecmis')).toBe(true); });
  });
});
