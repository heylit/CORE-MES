import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { Firma } from '#paylasilan/sozlesme/musteri-tedarikci.ts';
import { FirmaTeslimPerformansi } from './FirmaTeslimPerformansi.tsx';

// 4324 D3: firma kartında son 90 günün oranları; her taraf kendi ucundan ve kendi okuma yetkisiyle. Rapor günü prop'tan (saat okunmaz).
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const oran = (evet: number, payda: number) => ({ evet, payda, oran: payda === 0 ? null : evet / payda });
const cevap = (otd: number, payda: number) => ({ rapor: '2026-12-10', satirlar: [], ozet: { otd: oran(otd, payda), inFull: oran(payda, payda), otif: oran(0, payda), degerlendirilen: payda, beklemede: 2 }, pareto: { nedenler: [], secilmedi: 0 } });

function ciz(tur: Firma['tur'], islemler: string[]) {
  const istekler: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (a: string) => {
    const yol = a.replace('/api', '');
    istekler.push(yol);
    if (yol === '/oturum') return new Response(JSON.stringify({ kullanici: { id: 2, ad: 'Deneme', islemler } }), { status: 200 });
    if (yol.startsWith('/siparisler/teslim-performansi')) return new Response(JSON.stringify(cevap(2, 3)), { status: 200 });
    if (yol.startsWith('/satin-alma/teslim-performansi')) return new Response(JSON.stringify(cevap(1, 4)), { status: 200 });
    return new Response('{}', { status: 404 });
  }));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter><FirmaTeslimPerformansi firma={{ id: 7, tur }} bugun="2026-12-10" /></MemoryRouter>
    </QueryClientProvider>,
  );
  return istekler;
}

describe('Firma kartında teslim performansı (4324 D3)', () => {
  it('iki yönlü firmada iki şerit: müşteri tarafı satıştan, tedarikçi tarafı satın almadan; son 90 gün ve firma; Ayrıntı aynı dönemle açar', async () => {
    const istekler = ciz('ikisi', ['siparisler.oku', 'satin-alma.oku']);
    const biz = await screen.findByRole('region', { name: 'Teslim performansımız (son 90 gün)' });
    const ted = screen.getByRole('region', { name: 'Tedarikçinin teslim performansı (son 90 gün)' });
    expect(await within(biz).findByText('%66,7')).toBeTruthy();
    expect(await within(ted).findByText('%25')).toBeTruthy();
    expect(within(biz).getAllByText('3 satır, 2 beklemede')).toHaveLength(3);
    expect(istekler.filter((x) => x !== '/oturum').sort()).toEqual([
      '/satin-alma/teslim-performansi?baslangic=2026-09-12&bitis=2026-12-10&firmaId=7',
      '/siparisler/teslim-performansi?baslangic=2026-09-12&bitis=2026-12-10&firmaId=7',
    ]);
    expect(within(biz).getByRole('link', { name: 'Ayrıntı' }).getAttribute('href'))
      .toBe('/siparisler/teslim-performansi?donem=aralik&baslangic=2026-09-12&bitis=2026-12-10&firmaId=7');
    expect(within(ted).getByRole('link', { name: 'Ayrıntı' }).getAttribute('href'))
      .toBe('/satin-alma/siparisler?bolum=performans&donem=aralik&baslangic=2026-09-12&bitis=2026-12-10&firmaId=7');
  });

  it('müşteri firmasında yalnız satış şeridi; okuma yetkisi olmayan taraf çizilmez ve uç çağrılmaz', async () => {
    const istekler = ciz('musteri', ['siparisler.oku', 'satin-alma.oku']);
    await screen.findByRole('region', { name: 'Teslim performansımız (son 90 gün)' });
    expect(screen.queryByRole('region', { name: /Tedarikçinin/ })).toBeNull();
    cleanup();
    const ikinci = ciz('ikisi', ['satin-alma.oku']);
    await screen.findByRole('region', { name: /Tedarikçinin/ });
    expect(screen.queryByRole('region', { name: /performansımız/ })).toBeNull();
    expect(ikinci.some((x) => x.startsWith('/siparisler'))).toBe(false);
    expect(istekler.some((x) => x.startsWith('/satin-alma'))).toBe(false);
  });
});
