import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { PlanCanliOzeti } from '#paylasilan/sozlesme/plan.ts';
import { MemoryRouter } from 'react-router-dom';
import { PLANLAMA_YOLU, PlanSeridi } from './PlanSeridi.tsx';
import { json, ornekDurum, type Istek } from './test-ortak.tsx';
import type { EkranYerlesimi, RrDurumu } from './veri.ts';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const CANLI: PlanCanliOzeti = { planSurumu: 3, sonCanliyaAlma: null, planlanacak: ['UE-0001|10', 'UE-0002|10'], kuyruklar: [{ makineId: 51, isler: [{ anahtar: 'UE-0001|10', dondurulmus: false, sabit: false }] }] };
const durum = (yerlesim: EkranYerlesimi | null): RrDurumu => ({ ...ornekDurum(), planCanli: CANLI, planYerlesim: yerlesim, planMotoru: null });
const ac = (d: RrDurumu, surum = 3) => {
  const istekler: Istek[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
    istekler.push({ yontem: secenek?.method ?? 'GET', yol: adres.replace('/api', ''), govde: undefined });
    return json(200, { planSurumu: surum, sonCanliyaAlma: null });
  }));
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<MemoryRouter><QueryClientProvider client={istemci}><PlanSeridi durum={d} yerlesimOkunamadi={d.planYerlesim === null} /></QueryClientProvider></MemoryRouter>);
  return istekler;
};
const yer = (makineId: number, saat: string) => [{ makineId, baslangic: `2026-10-26T${saat}:00.000Z` }];

describe('plan şeridi (4101-3)', () => {
  it('canlıyla aynıysa "Plan güncel"; ayrıntı kapalı, Planlama bağı yok; Ayrıntı canlı planın ne olduğunu açar', () => {
    ac(durum({ 'UE-0001|10': yer(51, '08:00') }));
    const s = screen.getByRole('status', { name: 'Plan durumu' });
    expect(s.textContent).toContain('Plan güncel');
    expect(s.textContent).not.toContain('Plan güncel değil');
    expect(s.textContent).toContain('canlıya alma zamanı kayıtlı değil');
    expect(s.textContent).not.toContain('Canlı plan nedir?');
    expect(screen.queryByRole('link', { name: "Planlama'da aç" })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Ayrıntı (1)' }));
    expect(s.textContent).toContain('Canlı plan nedir?');
    expect(s.textContent).toContain('Plan henüz hiç canlıya alınmadı');
    expect(screen.getByRole('button', { name: 'Gizle' }).getAttribute('aria-expanded')).toBe('true');
  });

  it('canlı plan varken motor farkı: "Plan güncel değil", motor farkı tek satırda, Planlama bağı; sayı ayrıntıda (500 a)', () => {
    ac(durum({ 'UE-0001|10': yer(51, '08:00'), 'UE-0002|10': yer(51, '09:00') }));
    const s = screen.getByRole('status', { name: 'Plan durumu' });
    expect(s.textContent).toContain('Plan güncel değil');
    expect(screen.getByText('Motor bugün 1 işi farklı diziyor')).toBeTruthy();
    expect(screen.getByRole('link', { name: "Planlama'da aç" }).getAttribute('href')).toBe(PLANLAMA_YOLU);
    expect(screen.queryByText(/değişiklik bekliyor/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Ayrıntı (2)' }));
    expect(s.textContent).toContain('1 iş canlı planda yok');
  });

  it('hiç canlı plan yoksa "Canlı plan yok", motorun önerdiği iş sayısı ve Planlama bağı; yazma isteği gitmez (2496 b)', async () => {
    const bos = { ...durum({ 'UE-0001|10': yer(51, '08:00') }), planCanli: { ...CANLI, kuyruklar: [] } };
    const istekler = ac(bos);
    const s = screen.getByRole('status', { name: 'Plan durumu' });
    expect(s.textContent).toContain('Canlı plan yok');
    expect(s.textContent).toContain('Motor 1 iş öneriyor');
    const bag = screen.getByRole('link', { name: "Planlama'da aç" });
    expect(bag.getAttribute('href')).toBe(PLANLAMA_YOLU);
    expect(screen.queryByRole('button', { name: 'Onaya gönder' })).toBeNull();
    expect(document.querySelector('.tc-dugme-birincil')).toBeNull();
    await waitFor(() => expect(istekler.some((i) => i.yol === '/plan/surum')).toBe(true));
    expect(istekler.every((i) => i.yontem === 'GET')).toBe(true);
  });

  it('canlı plan sürümü değişince "Plan değişti" ve Yenile (yalnız okuma)', async () => {
    const istekler = ac(durum({ 'UE-0001|10': yer(51, '08:00') }), 4);
    await screen.findByText(/Plan değişti/);
    fireEvent.click(screen.getByRole('button', { name: 'Yenile' }));
    await waitFor(() => expect(istekler.filter((i) => i.yol === '/plan/surum').length).toBeGreaterThanOrEqual(2));
    expect(istekler.every((i) => i.yontem === 'GET')).toBe(true);
  });

  it('canlı plan özeti yoksa şerit çizilmez ve sürüm sorulmaz', () => {
    const istekler = ac({ ...ornekDurum(), planYerlesim: {}, planMotoru: null });
    expect(screen.queryByRole('status', { name: 'Plan durumu' })).toBeNull();
    expect(istekler).toHaveLength(0);
  });
});
