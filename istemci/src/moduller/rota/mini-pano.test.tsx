import { afterEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { miniPanolar } from '../../ortak/rota/mini-pano.ts';

const pano = miniPanolar.find((p) => p.anahtar === 'planlama')!;
const Ekran = pano.ekran; const Serit = pano.serit!;
const plan = (geride: object | null) => ({ gostergeler: { geciken: 3 }, emirler: [{ engelli: true }, { engelli: false }, { engelli: true }], istasyonYuku: [], geride });
const OZET = { planlanacak: 7, acik: 9, kuyrugum: 0, bugunSaglam: null };
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function ac(islemler: string[], cevaplar: Record<string, unknown>) {
  const istekler: string[] = [];
  vi.stubGlobal('fetch', async (adres: string) => {
    const yol = adres.replace('/api', '');
    istekler.push(yol);
    return cevaplar[yol] === undefined ? new Response(JSON.stringify({ kod: 'IC_HATA', mesaj: 'Hata' }), { status: 500 }) : new Response(JSON.stringify(cevaplar[yol]));
  });
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  istemci.setQueryData(['oturum'], { id: 1, ad: 'Deneme', islemler });
  render(<QueryClientProvider client={istemci}><MemoryRouter><Ekran /><div data-testid="serit"><Serit /></div></MemoryRouter></QueryClientProvider>);
  return istekler;
}
const kutu = (ad: string) => screen.queryByText(ad)?.closest<HTMLElement>('.tc-mp-kutu') ?? null;
const sayi = (ad: string) => kutu(ad)?.querySelector('.tc-mp-kutu-sayi')?.textContent;

describe('planlama widget\'ı (5645)', () => {
  it('geciken, yerleşemeyen ve plana alınacak emir; yalnız listesi olan kutucuk basılır (T20)', async () => {
    ac(['plan.oku', 'sayfa.uretim-emirleri'], { '/plan': plan({ saat: 5, baslamayan: 4 }), '/uretim-emirleri/ozet': OZET });
    await waitFor(() => { expect(sayi('Plana alınacak')).toBe('7'); });
    expect([sayi('Geciken emir'), sayi('Yerleşemeyen emir'), sayi('Başlamayan iş')]).toEqual(['3', '2', '4']);
    expect(screen.getAllByRole('button')).toEqual([kutu('Plana alınacak')]);
    expect(screen.getByTestId('serit').textContent).toBe('3geciken');
  });

  it('plan geride değilken başlamayan iş sayısı uydurulmaz: kutucuk yoktur', async () => {
    ac(['plan.oku'], { '/plan': plan(null) });
    await waitFor(() => { expect(sayi('Geciken emir')).toBe('3'); });
    expect(kutu('Başlamayan iş')).toBeNull();
  });

  it('emirleri okuyamayan kişide o kutucuk yoktur, ucu istenmez; sayfayı göremeyende basılmaz (T4)', async () => {
    const istekler = ac(['plan.oku'], { '/plan': plan(null), '/uretim-emirleri/ozet': OZET });
    await waitFor(() => { expect(sayi('Geciken emir')).toBe('3'); });
    expect(kutu('Plana alınacak')).toBeNull();
    expect(istekler).toEqual(['/plan']);
    cleanup();
    ac(['plan.yaz'], { '/plan': plan(null), '/uretim-emirleri/ozet': OZET });
    await waitFor(() => { expect(sayi('Plana alınacak')).toBe('7'); });
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('okunamayan sayı tiredir, sıfır yazılmaz', async () => {
    ac(['plan.oku', 'sayfa.uretim-emirleri'], {});
    await waitFor(() => { expect([sayi('Geciken emir'), sayi('Yerleşemeyen emir'), sayi('Plana alınacak')]).toEqual(['—', '—', '—']); });
    expect(screen.getByTestId('serit').textContent).toBe('—');
  });

  it('plan hesabı ağırdır: seyrek yenilenir', () => { expect(pano.seyrek).toBe(true); });
});
