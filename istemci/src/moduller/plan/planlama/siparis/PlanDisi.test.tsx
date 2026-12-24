import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { BildirimSaglayici } from '../../../../ortak/arayuz/index.ts';
import { ACILIS_OLCEGI, BOS_SECIM } from '../gorunumler.ts';
import type { PlanlamaDeposu } from '../veri.ts';
import { yetkiKur } from '../yetki.ts';
import { Siparisler } from './Siparisler.tsx';
import { calismaKur, type CALISMA_DEGERI } from './test-veri.ts';

// Gerçek saat plan başlangıcından (2026-10-19) altı gün sonradır; kayıttaki saatle termin sınıfı değişirdi.
beforeEach(() => { vi.useFakeTimers({ now: Date.parse('2026-10-25T08:00:00+03:00'), toFake: ['Date'] }); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

const DISI = [
  { id: '41', urun: 'U1', adet: 5, termin: '2026-10-22 17:00', havuz: true }, { id: '42', urun: 'U1', adet: 5, termin: '2026-10-30 17:00', havuz: true }, { id: '43', urun: 'U1', adet: 5, termin: null, havuz: true },
];
function ac(siparisler: readonly Record<string, unknown>[], o: { emirler?: unknown; islemler?: string[]; degis?: (c: typeof CALISMA_DEGERI) => void } = {}) {
  const calisma = calismaKur((c) => { (c.D.siparisler as Record<string, unknown>[]).push(...siparisler); c.plan.J.S1 = { C: 60, T: 0 }; o.degis?.(c); });
  render(
    <QueryClientProvider client={new QueryClient()}><MemoryRouter><BildirimSaglayici>
      <Siparisler depo={{ durum: { emirler: o.emirler ?? { orders: [] } }, receteRotaKaydi: null } as unknown as PlanlamaDeposu} calisma={calisma} komut={null} yenile={vi.fn()} git={vi.fn()}
        yetki={yetkiKur(o.islemler ?? [])} olcek={ACILIS_OLCEGI} olcekSec={vi.fn()} kaydir={vi.fn()} secim={BOS_SECIM} sec={vi.fn()} />
    </BildirimSaglayici></MemoryRouter></QueryClientProvider>,
  );
}
const satirlar = () => within(screen.getByRole('table', { name: 'Planda olmayan siparişler' })).getAllByRole('row').slice(1).map((r) => [...r.querySelectorAll('td, th')].at(-1)!.textContent);

describe('Siparişler: planda olmayanlar (4948)', () => {
  it('termin gerçek saate göre geçmiş ya da yakındır; listede ve cümlede aynıdır, termini olmayan "yok" yazar', () => {
    ac(DISI);
    expect(satirlar()).toEqual([expect.stringMatching(/geçti$/), expect.stringMatching(/7 gün içinde$/), 'yok']);
    expect(screen.getByText(/Plandaki 2 sipariş termininde bitiyor; planda olmayan 3 sipariş var \(1'inin termini geçti, 1'inin termini 7 gün içinde\)\./)).toBeTruthy();
  });
  it('emir sayfası yetkisi yokken emir no düz yazıdır', () => {
    ac(DISI);
    expect(within(screen.getByRole('table', { name: 'Planda olmayan siparişler' })).queryAllByRole('link')).toEqual([]);
  });
  it('işi biten emir ekranda plana sığmamış sayılmaz', () => {
    ac([{ id: '51', urun: 'U1', adet: 5, termin: '2026-10-28 17:00' }], { emirler: { orders: [{ id: '51', status: 'tamam' }] } });
    expect(screen.getByText('Bütün 2 sipariş termininde bitiyor.')).toBeTruthy();
    expect(screen.queryByText(/Planda olmayan/)).toBeNull();
  });
  it('plan kurulmamışken de liste görünür', () => {
    ac(DISI, { degis: (c) => { (c as { plan: unknown }).plan = null; } });
    expect(satirlar()).toHaveLength(3);
  });
});
