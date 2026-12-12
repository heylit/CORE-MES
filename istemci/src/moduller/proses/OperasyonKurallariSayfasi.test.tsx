import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { OperasyonKurali } from '#paylasilan/sozlesme/proses-kural.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { OperasyonKurallariSayfasi } from './OperasyonKurallariSayfasi.tsx';

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const tip = (id: number, kod: string, ad: string, aktif = true) => ({ id, kod, ad, grup: 'TAL' as const, aktif });
const kural = (id: number, ek: Partial<OperasyonKurali>): OperasyonKurali => ({
  id, sira: id * 10, kosul: 'pah', esik: null, deger: null, operasyonTipi: tip(13, 'TRN', 'Torna (CNC)'), tanim: null, aktif: true, surum: 1,
  guncelleme: '2026-12-12T10:00:00.000Z', guncelleyen: 'ORN kişi', ...ek,
});

function cizdir(kurallar: OperasyonKurali[]) {
  vi.stubGlobal('fetch', vi.fn(async (adres: string) => (adres.endsWith('/proses/operasyon-kurallari') ? json(200, { kurallar }) : json(404, {}))));
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter>
      <QueryClientProvider client={istemci}>
        <BildirimSaglayici><OperasyonKurallariSayfasi /></BildirimSaglayici>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

// 4406 (CAPP K2) D1: kural listesi kabuğu. Kural cümlesi koşul türünden kurulur; pasif kural ve kullanımdan kalkan tip işaretlenir.
describe('Operasyon kuralları sayfası (4406 D1)', () => {
  it('kural yokken boş durum örnek kuralları gösterir', async () => {
    cizdir([]);
    expect(await screen.findByText(/Henüz kural yok/)).toBeTruthy();
    expect(screen.getByText('Kör delik L/D ≥ 5 → Derin delme')).toBeTruthy();
  });

  it('kural cümlesi, önerilen operasyon ve durum işaretleri', async () => {
    cizdir([
      kural(1, { kosul: 'delik-ld', esik: 5, deger: 'kor', tanim: 'Derin delme', operasyonTipi: tip(18, 'DLM', 'Delik delme') }),
      kural(2, { kosul: 'metin', deger: 'ısıl işlem', aktif: false }),
      kural(3, { kosul: 'ic-radyus-alti', esik: 0.5, operasyonTipi: tip(21, 'TEL', 'Tel erozyon', false) }),
    ]);
    const tablo = await screen.findByRole('table', { name: 'Operasyon kuralları' });
    const t = within(tablo);
    expect(t.getByText('Kör delik L/D ≥ 5')).toBeTruthy();
    expect(t.getByText('Derin delme')).toBeTruthy();
    expect(t.getByText('Ham malzeme, şartname ya da notlarda "ısıl işlem"')).toBeTruthy();
    expect(t.getByText('İç köşe radyüsü ≤ 0,5 mm')).toBeTruthy();
    expect(t.getAllByText('Pasif')).toHaveLength(1);
    expect(t.getAllByText('Tip kullanımdan kalktı')).toHaveLength(1);
  });
});
