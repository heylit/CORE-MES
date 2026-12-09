import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { AcikTakiplerCevabi, GecikenlerimCevabi } from '#paylasilan/sozlesme/bildirim-kademe.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { AcikTakipler, Gecikenlerim } from './Kademe.tsx';

// 4319: gecikme tablosu sütunları (Neden, Aksiyon). Veriler uydurmadır.
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
function kur(oge: React.ReactNode, cevap: (yol: string) => Response) {
  vi.stubGlobal('fetch', vi.fn(async (adres: string) => cevap(adres.replace('/api', ''))));
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter>{oge}</MemoryRouter></BildirimSaglayici></QueryClientProvider>);
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

type Satir = GecikenlerimCevabi['kayitlar'][number];
const satir = (kayit: string, ek: Partial<Satir>): Satir => ({
  kaynak: 'malzemeler.kart-onay', kayit, no: `ORN-MK-${kayit}`, baslik: 'Kart onayı', yol: '/malzemeler', sonGun: null, baslangic: '2030-01-02', kademe: 3,
  gecikmeGun: 1, kokNeden: null, aksiyon: null, ...ek,
});

describe('gecikme tablosu sütunları (4319)', () => {
  it('Gecikenlerim: nedensiz geciken satırda "Girilmedi", yaklaşan satırda boş; neden adı ve aksiyon özeti görünür', async () => {
    kur(<Gecikenlerim />, (yol) => (yol === '/bildirim-kademe/gecikenlerim' ? json(200, { kayitlar: [
      satir('a', {}),
      satir('b', { kademe: 2, gecikmeGun: null }),
      satir('c', { kokNeden: 'makine', aksiyon: { metin: 'Yedek takım siparişi', sorumlu: 'ORN-Kişi', hedef: '2030-01-10', digerAcik: 2 } }),
    ] }) : json(404, {})));
    const a = (await screen.findByText('ORN-MK-a')).closest('tr')!;
    expect(within(a).getByText('Girilmedi')).toBeTruthy();
    expect(within(a).getByText('Aksiyon yok')).toBeTruthy();
    expect(within(screen.getByText('ORN-MK-b').closest('tr')!).queryByText('Girilmedi')).toBeNull();
    const c = screen.getByText('ORN-MK-c').closest('tr')!;
    expect(within(c).getByText('Makine arızası, takım ya da aparat')).toBeTruthy();
    expect(within(c).getByText('Yedek takım siparişi')).toBeTruthy();
    expect(within(c).getByText(/ORN-Kişi · .*10.*· \+2/)).toBeTruthy();
  });

  it('Açık takipler: Neden ve Aksiyon sütun başlıkları tabloda', async () => {
    const cevap: AcikTakiplerCevabi = { kayitlar: [{ ...satir('a', {}), kimde: ['ORN-Kişi'] }], kesik: false };
    kur(<AcikTakipler />, (yol) => (yol === '/bildirim-kademe/acik-takipler' ? json(200, cevap) : json(404, {})));
    await screen.findByText('ORN-MK-a');
    expect(screen.getByRole('columnheader', { name: 'Neden' })).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'Aksiyon' })).toBeTruthy();
  });
});
