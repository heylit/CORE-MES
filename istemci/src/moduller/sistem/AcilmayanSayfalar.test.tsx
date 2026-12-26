import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { AcilmayanSayfa, AcilmayanSayfalarCevabi } from '#paylasilan/sozlesme/performans.ts';
import { anahtarlar } from '../../ortak/veri/anahtarlar.ts';
import type { Kullanici } from '../../ortak/veri/oturum.ts';
import { AcilmayanSayfalar } from './AcilmayanSayfalar.tsx';

const sayfa = (yol: string, ad: string, o: Partial<AcilmayanSayfa> = {}): AcilmayanSayfa => ({ yol, ad, yer: 'Orn yer', ana: false, altAcik: false, ...o });
const SATIRLAR = [sayfa('/takvim', 'Takvim', { ana: true, altAcik: true }), sayfa('/stok/sepet', 'Sepet'), sayfa('/stok/okut', 'Okut')];
const cevap = (o: Partial<AcilmayanSayfalarCevabi> = {}): AcilmayanSayfalarCevabi => ({ kayit: { gun: 12, hedefGun: 90, tamam: false }, sayfaSayisi: 310, satirlar: SATIRLAR, ...o });

function ac(govde: AcilmayanSayfalarCevabi, durum = 200): void {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(govde), { status: durum })));
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  istemci.setQueryData<Kullanici>(anahtarlar.oturum, { id: 1, ad: 'Deneme', islemler: ['saglik.ayrinti-oku'] });
  istemci.setQueryData(anahtarlar.kapaliSayfalar, { kapali: ['/stok/sepet'] });
  render(<QueryClientProvider client={istemci}><MemoryRouter><AcilmayanSayfalar /></MemoryRouter></QueryClientProvider>);
}
const satirlar = () => within(screen.getByRole('table', { name: 'Açılmayan sayfalar' })).getAllByRole('row').slice(1).map((r) => r.textContent);

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Açılmayan sayfalar (5203)', () => {
  it('90 gün dolmadan kesin konuşmaz: kaydın süresini ve kalanı yazar', async () => {
    ac(cevap());
    expect(await screen.findByText('Kayıt 12 gündür tutuluyor, liste henüz kesin değil')).toBeTruthy();
    expect(screen.getByText(/90 gün dolmasına 78 gün var/)).toBeTruthy();
    expect(screen.queryByText(/hiç açılmadı/)).toBeNull();
  });

  it('süre dolunca son 90 günde hiç açılmadığını söyler', async () => {
    ac(cevap({ kayit: { gun: 90, hedefGun: 90, tamam: true } }));
    expect(await screen.findByText(/^Son 90 günde menüdeki 310 sayfa/)).toBeTruthy();
    expect(screen.queryByText(/henüz kesin değil/)).toBeNull();
  });

  it('kayıt yoksa hiçbir sayfa için açılmadı denmez', async () => {
    ac(cevap({ kayit: null, satirlar: [] }));
    expect(await screen.findByText(/Henüz açılış kaydı yok/)).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('altı kullanılan ve ayarlardan kapalı sayfa işaretlenir; arama ve tür süzgeci daraltır', async () => {
    ac(cevap());
    await screen.findByRole('table', { name: 'Açılmayan sayfalar' });
    expect(satirlar()[0]).toMatch(/Takvim.*Alt sayfaları açılıyor/);
    expect(satirlar()[1]).toMatch(/Sepet.*Ayarlardan kapalı/);
    expect(satirlar()[2]).not.toMatch(/açılıyor|kapalı/);
    fireEvent.change(screen.getByPlaceholderText('Sayfa ara'), { target: { value: '/stok' } });
    expect(satirlar()).toHaveLength(2);
    fireEvent.change(screen.getByPlaceholderText('Sayfa ara'), { target: { value: '' } });
    expect(within(screen.getByRole('table', { name: 'Açılmayan sayfalar' })).getByRole('button', { name: /Yeri/ })).toBeTruthy();
    fireEvent.click(screen.getByText('Ana menü 1'));
    expect(satirlar()).toHaveLength(1);
  });

  it('okunamazsa liste yerine hata yazar', async () => {
    ac(cevap(), 500);
    expect(await screen.findByRole('button', { name: /dene|yenile/i })).toBeTruthy();
  });
});
