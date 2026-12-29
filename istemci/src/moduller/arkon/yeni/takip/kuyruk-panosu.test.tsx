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
const ac = () => render(
  <QueryClientProvider client={new QueryClient()}><MemoryRouter><MerkezSeridiBaglami.Provider value={{ wc: 'W2', wcYaz: () => undefined }}><KuyrukPanosu /></MerkezSeridiBaglami.Provider></MemoryRouter></QueryClientProvider>,
);

describe('Kuyruk panosu (4705)', () => {
  it('cihazda kalmış iş merkezi seçimi operatörün panosunu görünmeden süzmez; sütun seçimi ve sıra yoktur, düğmesi yazılıdır', () => {
    ac();
    expect(screen.getByRole('button', { name: 'İşlerim 1' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByRole('group', { name: 'Sütunlar' })).toBeNull();
    expect(screen.getByRole('button', { name: 'ORN-UE-1 OP 20 · İşi aç' }).textContent).toBe('İşi aç');
  });

  it('istasyon terminalin çözdüğüdür: cihazda kalmış başkasının istasyonu sayılmaz', () => {
    window.localStorage.setItem('arkon:station', JSON.stringify('S2'));
    ac();
    expect(saha.okunan).toEqual(['S1']);
  });
});
