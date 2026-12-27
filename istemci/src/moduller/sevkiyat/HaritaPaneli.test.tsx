import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { HaritaOzellikleri } from '../../ortak/harita/Harita.tsx';
import { HaritaPaneli } from './HaritaPaneli.tsx';
import { BOS_HARITA } from './test-verisi.ts';

let son: HaritaOzellikleri | null = null;
vi.mock('../../ortak/harita/Harita.tsx', () => ({ Harita: (o: HaritaOzellikleri) => { son = o; return <div data-testid="harita" />; } }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); son = null; });

const FABRIKA = { boylam: 32.75, enlem: 39.95 };
const isaret = (boylam: number, enlem: number) => ({ boylam, enlem, etiket: '1', renk: 1, sekil: 'yuvarlak' as const });
function ac(isaretler: readonly ReturnType<typeof isaret>[]) {
  vi.stubGlobal('fetch', vi.fn(async (adres: string) => new Response(JSON.stringify(adres.endsWith('/harita') ? { harita: BOS_HARITA } : { kod: 'BULUNAMADI', mesaj: 'yok' }), { status: adres.endsWith('/harita') ? 200 : 404 })));
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <HaritaPaneli tarih="2026-10-08" dakika={480} cizgiler={[]} isaretler={isaretler} noktalar={[]} fabrika={FABRIKA} sigdirma={{ anahtar: 'a', noktalar: [[32.8, 39.9]] }} trafikAcikBaslar={false} />
  </QueryClientProvider>);
}

it('K23: il dışında yer varsa düğme sayısını söyler; Türkiye görünümü bütün yerleri ve fabrikayı sığdırır, şehre dönülür', async () => {
  ac([isaret(32.8, 39.9), isaret(29, 41), isaret(29, 41)]);
  fireEvent.click(await screen.findByRole('button', { name: 'Türkiye · 1 yer il dışında' }));
  await waitFor(() => { expect(son!.cevre?.iller.length).toBe(81); });
  expect(son!.ilkNoktalar).toEqual([[32.8, 39.9], [29, 41], [29, 41], [32.75, 39.95]]);
  expect(son!.isaretler[0]).toMatchObject({ ...FABRIKA, etiket: 'F' });
  expect(screen.queryByRole('checkbox', { name: /^Trafik/ })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Şehre dön' }));
  expect(screen.getByRole('checkbox', { name: /^Trafik/ })).toBeTruthy();
  expect([son!.cevre, son!.isaretler.length, son!.ilkNoktalar]).toEqual([undefined, 3, [[32.8, 39.9]]]);
});

it('il dışında yer yoksa Türkiye görünümü bütün ülkeyi sığdırır', async () => {
  ac([isaret(32.8, 39.9)]);
  fireEvent.click(await screen.findByRole('button', { name: 'Türkiye' }));
  await waitFor(() => { expect(son!.ilkNoktalar).toEqual([[25.9, 36.1], [44.7, 41.9]]); });
});
