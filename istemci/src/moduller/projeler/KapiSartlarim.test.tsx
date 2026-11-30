import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { SartlarimCevabi } from '#paylasilan/sozlesme/projeler-apqp.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { ProjeGorevlerim } from './ProjeGorevlerim.tsx';

interface Cagri { yontem: string; yol: string; govde: unknown }

function ac(sartlar: SartlarimCevabi['sartlar']) {
  const cagrilar: Cagri[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => {
    const yol = adres.replace('/api', '');
    const yontem = ayar?.method ?? 'GET';
    cagrilar.push({ yontem, yol, govde: typeof ayar?.body === 'string' ? JSON.parse(ayar.body) : undefined });
    const govde = yol === '/oturum' ? { kullanici: { id: 2, ad: 'ORN-Kisi', islemler: ['sayfa.proje-gorevlerim'] } }
      : yol === '/projeler/gorevlerim/sartlar' ? { sartlar }
        : yol === '/projeler/gorevlerim/liste' ? { gorevler: [] } : { sart: null };
    return new Response(JSON.stringify(govde), { status: 200 });
  }));
  render(
    <MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><BildirimSaglayici><ProjeGorevlerim /></BildirimSaglayici></QueryClientProvider></MemoryRouter>,
  );
  return cagrilar;
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Görevlerim: kapı şartlarım (4025 A4)', () => {
  it('sorumlunun açık şartları ayrı grupta: proje, kapı, metin, son gün ve gecikme; buradan kapatılır', async () => {
    const cagrilar = ac([
      { projeId: 7, projeKod: 'ORN-PRJ-7', faz: 4, sira: 1, metin: 'ORN- PSW gönder', sonGun: '2026-01-05' },
      { projeId: 7, projeKod: 'ORN-PRJ-7', faz: 4, sira: 2, metin: 'ORN- ölçü raporu', sonGun: '2099-12-31' },
    ]);
    const tablo = await screen.findByRole('table', { name: 'Kapı şartlarım' });
    expect(within(tablo).getAllByRole('link', { name: 'ORN-PRJ-7' })).toHaveLength(2);
    expect(within(tablo).getAllByText('Kapı 4')).toHaveLength(2);
    expect(within(tablo).getByText(/^Gecikti · \d+ g$/)).toBeTruthy();
    expect(within(tablo).getByText('Açık')).toBeTruthy();
    fireEvent.click(within(tablo).getAllByRole('button', { name: /^Şartı kapat: / })[0] as HTMLElement);
    const pencere = await screen.findByRole('dialog');
    fireEvent.change(within(pencere).getByLabelText(/Açıklama/), { target: { value: 'ORN- gönderildi' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Şartı kapat' }));
    await waitFor(() => { expect(cagrilar.some((c) => c.yontem === 'POST')).toBe(true); });
    expect(cagrilar.find((c) => c.yontem === 'POST')).toMatchObject({ yol: '/projeler/7/apqp/kapilar/4/sartlar/1/kapat', govde: { aciklama: 'ORN- gönderildi' } });
  });

  it('açık şart yoksa grup çizilmez', async () => {
    ac([]);
    expect(await screen.findByText('Sana düşen açık proje görevi yok')).toBeTruthy();
    expect(screen.queryByRole('table', { name: 'Kapı şartlarım' })).toBeNull();
  });
});
