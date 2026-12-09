import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type { TeslimPerformansiCevabi } from '#paylasilan/sozlesme/teslim-performansi.ts';
import { SiparislerSayfasi } from '../SatinAlma.tsx';

// 4324 D2: Satın Alma > Siparişler > Teslim performansı sekmesi. Ortak parça satış tarafıyla aynıdır (ortak/arayuz testleri); burada
// sekme, uç, sütun adı ve talebe gidiş ölçülür. Cevap uydurmadır (ORN-).
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const TALEP = '00000000-0000-4000-8000-0000000000c1';
const CEVAP: TeslimPerformansiCevabi = {
  rapor: '2026-12-10',
  satirlar: [{
    anahtar: 'satir:7', belgeId: TALEP, belgeNo: 'ORN-SA-7', kalemSira: 2, takvimSira: null, firma: { id: null, ad: 'ORN-Tedarikçi A' },
    malzeme: { no: null, kod: null, ad: 'ORN-Kalem' }, miktar: '10', termin: '2026-11-20', fiiliGun: null, teslimEdilen: '0',
    sapmaGun: 20, otd: 'hayir', inFull: 'hayir', otif: 'hayir', kokNeden: null,
  }],
  ozet: { otd: { evet: 0, payda: 1, oran: 0 }, inFull: { evet: 0, payda: 1, oran: 0 }, otif: { evet: 0, payda: 1, oran: 0 }, degerlendirilen: 1, beklemede: 0 }, pareto: { nedenler: [], secilmedi: 0 },
};

function Adres() { const l = useLocation(); return <output aria-label="adres">{l.pathname + l.search}</output>; }

describe('Satın Alma > Siparişler > Teslim performansı (4324 D2)', () => {
  it('sekme satın alma ucunu okur, tedarikçi sütunuyla çizer; satır talebin sipariş bölümünü açar', async () => {
    const istekler: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (a: string) => {
      const yol = a.replace('/api', '');
      if (yol !== '/oturum') istekler.push(yol);
      return yol.startsWith('/satin-alma/teslim-performansi') ? new Response(JSON.stringify(CEVAP), { status: 200 }) : new Response('{}', { status: 404 });
    }));
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={['/satin-alma/siparisler?bolum=performans&donem=aralik&baslangic=2026-11-01&bitis=2026-11-30']}>
          <Routes>
            <Route path="/satin-alma/siparisler" element={<SiparislerSayfasi />} />
            <Route path="/satin-alma/talepler" element={<Adres />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect((await screen.findAllByText('OTIF: Hayır')).length).toBeGreaterThan(0);
    expect(istekler).toEqual(['/satin-alma/teslim-performansi?baslangic=2026-11-01&bitis=2026-11-30']);
    expect(screen.getByRole('tab', { name: /Teslim performansı/ }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getAllByText('Tedarikçi').length).toBeGreaterThan(0);
    expect(screen.getAllByText('ORN-Kalem').length).toBeGreaterThan(0);
    fireEvent.click(screen.getAllByText('ORN-SA-7 / 2')[0]!);
    expect(screen.getByLabelText('adres').textContent).toBe(`/satin-alma/talepler?talep=${TALEP}&bolum=order`);
  });
});
