import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { AcikTeslim } from '#paylasilan/sozlesme/takimhane.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { anahtarlar as ortakAnahtarlar } from '../../ortak/veri/anahtarlar.ts';
import { anahtarlar } from './anahtarlar.ts';
import { YerlesimSayfasi } from './Yerlesim.tsx';
import { alanlar, iadeBekler, yerlesimSayilari, yerlesimSuz } from './yerlesim.ts';

const teslim = (t: Partial<AcikTeslim> = {}): AcikTeslim => ({
  konumKimligi: 21, kartKimlik: 1, kod: 'SF-ORN-00001', ad: 'ORN Freze 10', adet: 2, alan: 'ORN-CNC-02', alanTuru: 'istasyon', verildi: '2026-12-01T10:00:00Z', emirler: [], ...t,
});
const EMIR = { id: 7, no: 'ORN-UE-118', kapandi: false };
const KAPALI = { id: 5, no: 'ORN-UE-115', kapandi: true };
const ornek = [
  teslim({ emirler: [EMIR] }),
  teslim({ kartKimlik: 2, kod: 'AP-ORN-0003', ad: 'ORN Mengene 125', adet: 1, verildi: '2026-11-27T08:00:00Z', emirler: [EMIR] }),
  teslim({ konumKimligi: 22, kartKimlik: 3, kod: 'SF-ORN-00031', ad: 'ORN CNMG uç', adet: 10, alan: 'ORN-TRN-01', emirler: [KAPALI] }),
  teslim({ konumKimligi: 30, kartKimlik: 1, adet: 1, alan: 'ORN Kişi A', alanTuru: 'kisi', verildi: '2026-12-02T07:00:00Z' }),
];

function ac(islemler: string[], teslimler: AcikTeslim[]) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  istemci.setQueryData(ortakAnahtarlar.oturum, { id: 1, ad: 'ORN Kişi', islemler });
  istemci.setQueryData(anahtarlar.acikTeslimler, { teslimler });
  istemci.setQueryData(anahtarlar.takimlar, { takimlar: [] });
  istemci.setQueryData(anahtarlar.aparat, { konumlar: { raf: null, tezgah: null, kisi: null, bekler: null, bileme: null, ara: null }, bekleyenIade: 0, satirlar: [], karsilastirma: [] });
  istemci.setQueryData([...anahtarlar.ozet, 'secenekler'], { kisiler: [], istasyonlar: [], emirler: [] });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter><YerlesimSayfasi /></MemoryRouter></BildirimSaglayici></QueryClientProvider>);
}
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('Takımhane Yerleşim (4090-3)', () => {
  it('alanlar: önce tezgâhlar sonra kişiler, ada göre; alan içinde en eski teslim önce; emirler tekil', () => {
    const l = alanlar(ornek);
    expect(l.map((a) => a.ad)).toEqual(['ORN-CNC-02', 'ORN-TRN-01', 'ORN Kişi A']);
    expect(l[0]!.teslimler.map((t) => t.ad)).toEqual(['ORN Mengene 125', 'ORN Freze 10']);
    expect(l[0]!.emirler).toEqual([EMIR]);
    // Gelişi bilinmeyen teslim alanın sonunda durur.
    const bilinmeyen = teslim({ kartKimlik: 9, ad: 'ORN Bilinmeyen', verildi: null });
    expect(alanlar([bilinmeyen, ...ornek])[0]!.teslimler.map((t) => t.ad)).toEqual(['ORN Mengene 125', 'ORN Freze 10', 'ORN Bilinmeyen']);
  });

  it('emri kapanmış takım iade bekler; emirsiz ya da açık emirli beklemez', () => {
    expect(iadeBekler(ornek[2]!)).toBe(true);
    expect(iadeBekler(ornek[0]!)).toBe(false);
    expect(iadeBekler(ornek[3]!)).toBe(false);
    expect(iadeBekler(teslim({ emirler: [EMIR, KAPALI] }))).toBe(false);
    expect(yerlesimSayilari(ornek)).toEqual({ tezgah: 13, kisi: 1, kapanan: 10 });
  });

  it('süzgeç: tezgâh, kişi, iade bekleyen; arama alan, emir ve takımda', () => {
    const l = alanlar(ornek);
    expect(yerlesimSuz(l, 'kisi', '').map((a) => a.ad)).toEqual(['ORN Kişi A']);
    expect(yerlesimSuz(l, 'kapanan', '').map((a) => a.ad)).toEqual(['ORN-TRN-01']);
    expect(yerlesimSuz(l, 'hepsi', 'ue-118').map((a) => a.ad)).toEqual(['ORN-CNC-02']);
    expect(yerlesimSuz(l, 'hepsi', 'mengene').flatMap((a) => a.teslimler.map((t) => t.ad))).toEqual(['ORN Mengene 125']);
  });

  it('kartlar: emir rozeti, kapanan emir ve iade bekliyor işareti; 3 gün ve üstü kırmızı süre', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-02T12:00:00Z'));
    ac(['sayfa.takimhane'], ornek);
    const cnc = screen.getByRole('list', { name: 'ORN-CNC-02 üzerindekiler' });
    expect(within(cnc).getAllByText(/ORN-UE-118/).length).toBeGreaterThan(0);
    expect(within(cnc).getByText('5 gündür').closest('.tc-rozet')).not.toBeNull();
    expect(within(cnc).getByText('1 gündür').closest('.tc-rozet')).toBeNull();
    expect(screen.getByText('ORN-UE-115 kapandı')).toBeTruthy();
    expect(within(screen.getByRole('list', { name: 'ORN-TRN-01 üzerindekiler' })).getByText('İade bekliyor')).toBeTruthy();
  });

  it('Teslim al yalnız çıkış-iade yetkisinde; basınca iade penceresi o teslimle açılır', () => {
    ac(['sayfa.takimhane'], ornek);
    expect(screen.queryByRole('button', { name: /teslim al/ })).toBeNull();
    cleanup();
    ac(['sayfa.takimhane', 'takimhane.cikis-iade'], ornek);
    fireEvent.click(screen.getByRole('button', { name: 'ORN Mengene 125 teslim al' }));
    expect(within(screen.getByRole('dialog', { name: /İade/ })).getAllByText(/ORN Mengene 125/).length).toBeGreaterThan(0);
  });

  it('sekmeler adetleri taşır; İade bekleyen sekmesi yalnız emri kapanmış takımın kartını gösterir', () => {
    ac(['sayfa.takimhane'], ornek);
    const sekmeler = screen.getByRole('tablist', { name: 'Göster' });
    expect(within(sekmeler).getByRole('tab', { name: /İade bekleyen.*10/ })).toBeTruthy();
    fireEvent.click(within(sekmeler).getByRole('tab', { name: /İade bekleyen/ }));
    expect(screen.queryByRole('list', { name: 'ORN-CNC-02 üzerindekiler' })).toBeNull();
    expect(screen.getByRole('list', { name: 'ORN-TRN-01 üzerindekiler' })).toBeTruthy();
    fireEvent.change(screen.getByRole('textbox', { name: 'Ara' }), { target: { value: 'yok-boyle' } });
    expect(screen.getByText('Bu süzgeçte kayıt yok.')).toBeTruthy();
  });

  it('boş yerleşim uydurulmaz: tezgâhta ya da kişide takım yoksa yazılır', () => {
    ac(['sayfa.takimhane'], []);
    expect(screen.getByText('Tezgâhta ya da kişide duran takım yok.')).toBeTruthy();
  });
});
