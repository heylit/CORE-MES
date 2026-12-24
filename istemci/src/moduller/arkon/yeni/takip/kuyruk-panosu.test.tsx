import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { MerkezSeridiBaglami } from '../ortak/merkezSeridi.ts';
import { ornekCevap, ornekIs } from './test-ortak.ts';

const saha = vi.hoisted(() => ({ okunan: [] as (string | null)[] }));
const TESIS = { wcs: [{ id: 'W1', name: 'Talaşlı' }, { id: 'W2', name: 'Montaj' }], sts: [{ id: 'S1', name: 'Torna', wc: 'W1', t: 'cnc' }, { id: 'S2', name: 'Freze', wc: 'W1', t: 'cnc' }], mcs: [] };
vi.mock('../veri/baglam.ts', () => ({ useArkon: () => ({ ayarlar: { tesis: TESIS }, kisi: { st: 'S1', sts: ['S1'] }, yetkiVar: () => false }) }));
vi.mock('./veri.ts', () => ({ IS_TAKIBI: [], useIsTakibi: (i: string | null) => { saha.okunan.push(i); return { data: ornekCevap([ornekIs({ isEmriId: 1 })]), isError: false }; } }));
const { KuyrukPanosu } = await import('./KuyrukPanosu.tsx');

afterEach(() => { cleanup(); saha.okunan = []; window.localStorage.clear(); });
const ac = (merkezli: boolean) => render(
  <QueryClientProvider client={new QueryClient()}><MemoryRouter><MerkezSeridiBaglami.Provider value={{ wc: 'W2', wcYaz: () => undefined }}><KuyrukPanosu merkezli={merkezli} /></MerkezSeridiBaglami.Provider></MemoryRouter></QueryClientProvider>,
);

describe('Kuyruk panosu (4705)', () => {
  it('iş merkezi seçimi yalnız çipi olan İş panosu sekmesinde süzer; operatörün panosunu görünmeden süzmez', () => {
    ac(false);
    expect(screen.getByRole('button', { name: 'İşlerim 1' })).toBeTruthy();
    cleanup();
    ac(true);
    expect(screen.getByRole('button', { name: 'İşlerim 0' })).toBeTruthy();
  });

  it('istasyon terminalin çözdüğüdür: cihazda kalmış başkasının istasyonu sayılmaz', () => {
    window.localStorage.setItem('arkon:station', JSON.stringify('S2'));
    ac(false);
    expect(saha.okunan).toEqual(['S1']);
  });
});
