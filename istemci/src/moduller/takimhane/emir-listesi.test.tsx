import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { EmirTakimDurumu, EmirTakimOzeti } from '#paylasilan/sozlesme/takimhane.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { anahtarlar as ortakAnahtarlar } from '../../ortak/veri/anahtarlar.ts';
import { anahtarlar } from './anahtarlar.ts';
import { EmirTakimlariSayfasi } from './Ekranlar.tsx';

const emir = (id: number, durum: EmirTakimDurumu, o: Partial<EmirTakimOzeti> = {}): EmirTakimOzeti => ({
  id, emirNo: `ORN-UE-${String(id)}`, parca: 'ORN Flanş', istasyon: 'ORN-CNC-02', baslangic: '2026-12-01T06:00:00Z', durum, takim: 2, eksikCepler: [], ...o,
});
const EMIRLER = [emir(1, 'eksik', { eksikCepler: ['T4', 'T11'] }), emir(2, 'toplanacak'), emir(3, 'hazirlandi'), emir(4, 'tezgahta'), emir(5, 'liste-yok', { takim: 0, baslangic: null })];

function ac(): void {
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: true, media: q, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  istemci.setQueryData(ortakAnahtarlar.oturum, { id: 1, ad: 'ORN Kişi', islemler: ['sayfa.takimhane'] });
  istemci.setQueryData(anahtarlar.emirOzetleri, { emirler: EMIRLER });
  istemci.setQueryData(anahtarlar.takimlar, { takimlar: [] });
  istemci.setQueryData(anahtarlar.emirListesi('2'), { emirNo: 'ORN-UE-2', parca: 'ORN Flanş', istasyon: 'ORN-CNC-02', hazir: false, hazirlik: null, satirlar: [] });
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404 })));
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter><EmirTakimlariSayfasi /></MemoryRouter></BildirimSaglayici></QueryClientProvider>);
}
const satirlar = () => within(screen.getByRole('table')).getAllByRole('row').slice(1);
const nolar = () => satirlar().map((s) => /ORN-UE-\d/.exec(s.textContent)?.[0]);
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Emir listesi (4968)', () => {
  it('eksik cepler ve planda olmayan emir satırda yazar', () => {
    ac();
    expect(nolar()).toEqual(EMIRLER.map((e) => e.emirNo));
    expect(satirlar()[0]!.textContent).toContain('T4, T11');
    expect(satirlar()[4]!.textContent).toContain('Planda yok');
    expect(satirlar()[0]!.textContent).not.toContain('Planda yok');
  });

  it('süzgeç yalnız o durumdaki emirleri bırakır; emirden listeye dönünce kalır', async () => {
    ac();
    for (const [ad, no] of [['Takımı eksik 1', 1], ['Hazırlandı 1', 3], ['Listesi yok 1', 5], ['Hazırlanacak 1', 2]] as const) {
      fireEvent.click(screen.getByRole('button', { name: ad }));
      expect(nolar()).toEqual([`ORN-UE-${String(no)}`]);
    }
    fireEvent.click(within(satirlar()[0]!).getByText('ORN-UE-2'));
    expect(await screen.findByText('Bu emir için takım listesi girilmemiş.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Bütün emirler' }));
    expect(nolar()).toEqual(['ORN-UE-2']);
  });
});
