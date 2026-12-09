import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type { TeslimPerformansiCevabi } from '#paylasilan/sozlesme/teslim-performansi.ts';
import { TeslimPerformansi } from './TeslimPerformansi.tsx';

// 4324 D1: Siparişler > Teslim performansı. Dönem ve firma adresten uca gider; satır siparişi açar. Cevap uydurmadır (ORN-).
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const CEVAP: TeslimPerformansiCevabi = {
  rapor: '2026-12-10',
  satirlar: [{
    anahtar: 's1', belgeId: 41, belgeNo: 'ORN-SIP-41', kalemSira: 1, takvimSira: null, firma: { id: 4, ad: 'ORN-Müşteri A' },
    malzeme: { no: 3, kod: 'ORN-GOVDE', ad: null }, miktar: '10', termin: '2026-11-20', fiiliGun: '2026-11-22', teslimEdilen: '10',
    sapmaGun: 2, otd: 'hayir', inFull: 'evet', otif: 'hayir', kokNeden: null,
  }],
  ozet: { otd: { evet: 0, payda: 1, oran: 0 }, inFull: { evet: 1, payda: 1, oran: 1 }, otif: { evet: 0, payda: 1, oran: 0 }, degerlendirilen: 1, beklemede: 0 }, pareto: { nedenler: [], secilmedi: 0 },
};

function Adres() { const l = useLocation(); return <output aria-label="adres">{l.pathname + l.search}</output>; }

function ciz(adres: string) {
  const istekler: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (a: string) => {
    const yol = a.replace('/api', '');
    istekler.push(yol);
    return yol.startsWith('/siparisler/teslim-performansi') ? new Response(JSON.stringify(CEVAP), { status: 200 }) : new Response('{}', { status: 404 });
  }));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[adres]}>
        <Routes>
          <Route path="/siparisler/teslim-performansi" element={<><TeslimPerformansi /><Adres /></>} />
          <Route path="/siparisler/:id" element={<Adres />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return istekler;
}

describe('Siparişler > Teslim performansı (4324 D1)', () => {
  it('aralık ve firma adresten uca gider; satıra basınca sipariş açılır', async () => {
    const istekler = ciz('/siparisler/teslim-performansi?donem=aralik&baslangic=2026-11-01&bitis=2026-11-30&firmaId=4');
    expect((await screen.findAllByText('OTIF: Hayır')).length).toBeGreaterThan(0);
    expect(istekler).toEqual(['/siparisler/teslim-performansi?baslangic=2026-11-01&bitis=2026-11-30&firmaId=4']);
    expect(screen.getByRole('button', { name: 'Aralık' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getAllByText('ORN-SIP-41 / 1')[0]!);
    expect(screen.getByLabelText('adres').textContent).toBe('/siparisler/41');
  });

  it('ters aralıkta uç çağrılmaz, alan uyarır; düzeltilince istek gider', async () => {
    const istekler = ciz('/siparisler/teslim-performansi?donem=aralik&baslangic=2026-11-30&bitis=2026-11-01');
    expect(await screen.findByText('Bitiş başlangıçtan önce olamaz.')).toBeTruthy();
    expect(istekler).toEqual([]);
    fireEvent.change(screen.getByLabelText('Bitiş'), { target: { value: '2026-12-15' } });
    expect((await screen.findAllByText('OTIF: Hayır')).length).toBeGreaterThan(0);
    expect(istekler).toEqual(['/siparisler/teslim-performansi?baslangic=2026-11-30&bitis=2026-12-15']);
  });

  it('aralıktan aya dönünce elle günler adresten silinir', async () => {
    ciz('/siparisler/teslim-performansi?donem=aralik&baslangic=2026-11-01&bitis=2026-11-30');
    await screen.findAllByText('OTIF: Hayır');
    fireEvent.click(screen.getByRole('button', { name: 'Geçen ay' }));
    expect(screen.getByLabelText('adres').textContent).toBe('/siparisler/teslim-performansi?donem=gecen-ay');
    expect(screen.queryByLabelText('Bitiş')).toBeNull();
  });
});
