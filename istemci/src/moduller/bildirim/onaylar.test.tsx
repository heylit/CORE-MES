import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { OnaylarCevabi, OnaySatiri } from '#paylasilan/sozlesme/bildirim-onaylar.ts';
import { BildirimSaglayici, kurulImzasiEkraniniKur } from '../../ortak/arayuz/index.ts';
import { BekleyenOnaylar, OnayGecmisi, OnayVekaletleri } from './Onaylar.tsx';
import { rotalar } from './rotalar.tsx';

// 4455 D1 (B Pano): modül kutuları, bekleyen tablo, satırdan kayda gidiş, boş durum. Veriler uydurmadır (ORN-).
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const once = (gun: number) => new Date(Date.now() - gun * 86_400_000).toISOString(); // saat-serbest: göreli gün farkı; ekran aynı şimdiyle sayar, tarih değeri sınanmaz

const satir = (id: number, modul: string, baslik: string, gelisGun: number, yol: string | null = `/${modul}`): OnaySatiri => ({
  id, tur: `${modul}.ornek-onay-bekliyor`, modul, baslik, metin: null, yol, geldi: once(gelisGun), kapandi: null, sonuc: null, kararVerenAdi: null, vekaletenAdi: null, kendiGonderdi: null,
});

function kur(oge: React.ReactNode, cevaplar: { bekleyen?: OnaySatiri[]; gecmis?: OnaySatiri[]; islemler?: string[]; sayi?: number; adres?: string }) {
  const cagrilar: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
    const yol = adres.replace('/api', '');
    cagrilar.push(yol);
    if (yol === '/oturum') return json(200, { kullanici: { id: 1, ad: 'ORN Onaycı', islemler: cevaplar.islemler ?? ['malzemeler.onayla', 'sayfa.onaylar'] } });
    const bekleyen = cevaplar.bekleyen ?? [];
    if (yol.startsWith('/bildirimler/onaylar?durum=bekleyen')) return json(200, { kayitlar: bekleyen, sayaclar: { bekleyen: cevaplar.sayi ?? bekleyen.length } } satisfies OnaylarCevabi);
    if (yol.startsWith('/bildirimler/onaylar?durum=gecmis')) return json(200, { kayitlar: cevaplar.gecmis ?? [], sayaclar: { bekleyen: bekleyen.length } } satisfies OnaylarCevabi);
    if (yol === '/kisiler/vekaletler') return json(200, { vekaletler: [], yeniVerebilir: true, herkesAdina: false, benId: 1 });
    return json(404, {});
  }));
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter initialEntries={[cevaplar.adres ?? '/onaylar']}>
      <Routes>
        <Route path="/onaylar" element={oge} />
        <Route path="/onaylar/imza-yetkileri" element={<p>İmza yetkileri ekranı</p>} />
        <Route path="/malzemeler" element={<p>Malzeme kartı ekranı</p>} />
        <Route path="/satin-alma/onaylar" element={<p>Satın alma onay ekranı</p>} />
      </Routes>
    </MemoryRouter></BildirimSaglayici></QueryClientProvider>,
  );
  return cagrilar;
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); kurulImzasiEkraniniKur(null); });

describe('Onaylar ve Vekaletler, Bekleyen (4455 B Pano)', () => {
  it('4877: kurul imzası adresi ya da satırı pencereyi listenin üstünde açar; kapanınca liste durur', async () => {
    kurulImzasiEkraniniKur(({ id, kapat }) => <p>ORN kurul {id} <button type="button" onClick={kapat}>Bitir</button></p>);
    kur(<BekleyenOnaylar />, { bekleyen: [satir(1, 'kalite-merkezi', 'ORN kurul imzası', 0, '/onaylar?kurul=9')], adres: '/onaylar?kurul=4' });
    expect(await screen.findByText(/ORN kurul 4/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Bitir' }));
    expect(screen.queryByText(/ORN kurul 4/)).toBeNull();
    fireEvent.click((await screen.findAllByText('ORN kurul imzası')).at(-1)!);
    expect(await screen.findByText(/ORN kurul 9/)).toBeTruthy();
  });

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

  // 4674: sayfayı yalnız sayfa.imza-yetkileri ile gören rol, göremediği Bekleyen onaylar yerine kendi maddesine gider.
  it('kök adres onay sayfası olmayanı İmza yetkileri\'ne götürür, olanı Bekleyen onaylar\'da bırakır', async () => {
    const Kok = rotalar.find((r) => r.yol === '/onaylar')!.ekran;
    kur(<Kok />, { islemler: ['sayfa.imza-yetkileri'] });
    expect(await screen.findByText('İmza yetkileri ekranı')).toBeTruthy();
    cleanup();
    kur(<Kok />, { islemler: ['sayfa.imza-yetkileri', 'sayfa.onaylar'] });
    expect(await screen.findByText('Bekleyen onayın yok.')).toBeTruthy();
    expect(screen.queryByText('İmza yetkileri ekranı')).toBeNull();
  });

  it('boş durum: "Bekleyen onayın yok." ve kutu yok', async () => {
    kur(<BekleyenOnaylar />, { bekleyen: [] });
    expect(await screen.findByText('Bekleyen onayın yok.')).toBeTruthy();
    expect(screen.queryByRole('group', { name: 'Modüllere göre bekleyen' })).toBeNull();
    expect(screen.getByText('0 bekliyor')).toBeTruthy();
  });

  // 4663 D1-D3: kendi gönderdiği kayıt rozetle görünür; kararı başkası verecekse yazı ayrıdır ve başlıktaki sayı sunucunun sayısıdır.
  it('kendi gönderdiği satırda "Siz gönderdiniz" rozeti; başkası onaylayacaksa ayrı yazı; başlık sayısı sunucudan', async () => {
    kur(<BekleyenOnaylar />, {
      bekleyen: [
        { ...satir(6, 'satin-alma', 'ORN-ST-3 talebi', 0, '/satin-alma/onaylar?talep=6'), kendiGonderdi: 'onaylayabilir' },
        { ...satir(7, 'finans', 'ORN-FN-1 işlemi', 0), kendiGonderdi: 'baskasi-onaylar' },
        satir(8, 'malzemeler', 'ORN-MK-9 kartı', 0),
      ],
      sayi: 2,
    });
    expect((await screen.findAllByText('Siz gönderdiniz')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Siz gönderdiniz, başka biri onaylamalı').length).toBeGreaterThan(0);
    expect(screen.getByText('2 bekliyor · 1 başkasında')).toBeTruthy();
    // Arayüz bakışı: kutuların toplamı başlıktaki sayıyla aynı; başkasındaki satır kutuda ayrıca yazılır.
    const kutular = within(screen.getByRole('group', { name: 'Modüllere göre bekleyen' })).getAllByRole('button');
    const toplam = kutular.reduce((t, k) => t + Number(k.querySelector('b')?.textContent ?? 'NaN'), 0);
    expect(toplam).toBe(2);
    const finans = kutular.find((k) => k.textContent.includes('Finans'))!;
    expect(finans.querySelector('b')?.textContent).toBe('0');
    expect(within(finans).getByText('1 başkasında')).toBeTruthy();
    expect(screen.getAllByText('Siz gönderdiniz, başka biri onaylamalı')[0]!.closest('[title]')?.getAttribute('title')).toContain('Bekleyen sayınıza girmez');
    fireEvent.click(screen.getAllByText('ORN-ST-3 talebi')[0]!);
    expect(await screen.findByText('Satın alma onay ekranı')).toBeTruthy();
  });

  it('satın alma onayı olmayan onaycıda vekalet listesi istenmez', async () => {
    const c = kur(<BekleyenOnaylar />, { bekleyen: [], islemler: ['malzemeler.onayla', 'sayfa.onaylar'] });
    expect(await screen.findByText('Şimdilik yalnız satın alma, izin ve prosedür yayımlama onayları devredilir.')).toBeTruthy();
    expect(c.includes('/kisiler/vekaletler')).toBe(false);
  });
});

describe('Onaylar ve Vekaletler, Geçmiş (4455)', () => {
  it('ONY-2: Vekaletler sekmesi yalnız satın alma onayının devredildiğini söyler', () => {
    kur(<OnayVekaletleri />, {});
    expect(screen.getByText(/Şimdilik yalnız satın alma, izin ve prosedür yayımlama onayları devredilir\./)).toBeTruthy();
  });

  it('dönem cipi gün sınırını gönderir; kararı bilinmeyen kapanış "Kapandı"', async () => {
    const c = kur(<OnayGecmisi />, { gecmis: [{ ...satir(9, 'malzemeler', 'ORN-MK-9 kartı', 5), kapandi: once(1) }] });
    expect((await screen.findAllByText('Kapandı')).length).toBeGreaterThan(0);
    expect(c.some((y) => y === '/bildirimler/onaylar?durum=gecmis&gun=30')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Tümü' }));
    await vi.waitFor(() => { expect(c.some((y) => y === '/bildirimler/onaylar?durum=gecmis')).toBe(true); });
  });
});
