import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { UretimLotlariCevabi, UretimLotuSatiri } from '#paylasilan/sozlesme/stok.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { DEPOCU, json, sunucuKur } from './test-ortak.tsx';
import { UretimLotlari } from './UretimLotlari.tsx';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const LOT: UretimLotuSatiri = {
  id: 7, lotNo: 'UL-2600123', kokLotNo: null, uretimEmriId: 120, emirNo: 'UE-000120', malzemeId: 901, malzemeAd: 'ORN-FLANS-001 Deneme flans',
  kaynakLotNo: 'LT-000310', mamulRevizyonu: 'C', adet: 40, durum: 'acik', kayitZamani: '2026-12-19T08:10:00+03:00',
};

function goster(cevap: UretimLotlariCevabi) {
  sunucuKur(DEPOCU, { 'GET /stok/uretim-lotlari': () => json(200, cevap) });
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter><UretimLotlari /></MemoryRouter></BildirimSaglayici></QueryClientProvider>);
}

describe('Üretim lotları (4620 D1)', () => {
  it('lotun künyesini satırda gösterir; akış açıkken kapalı uyarısı yok', async () => {
    goster({ akisAcik: true, lotlar: [LOT, { ...LOT, id: 8, lotNo: 'UL-2600124', emirNo: null, kaynakLotNo: null, mamulRevizyonu: null, adet: null, durum: 'iptal' }], sinirda: false });
    const tablo = within(await screen.findByRole('table', { name: 'Üretim lotları' }));
    const satir = (await tablo.findByText('UL-2600123')).closest('tr')!;
    for (const m of ['UE-000120', 'LT-000310', 'C', '40', 'Açık']) expect(within(satir).getByText(m)).toBeTruthy();
    const bos = tablo.getByText('UL-2600124').closest('tr')!;
    expect(within(bos).getByText('İptal')).toBeTruthy();
    expect(within(bos).queryByText('0')).toBeNull();
    expect(screen.queryByText(/Üretim lotu akışı kapalı/)).toBeNull();
  });
  it('akış kapalıyken söyler; lot yokken boş iletisi', async () => {
    goster({ akisAcik: false, lotlar: [], sinirda: false });
    expect(await screen.findByText(/Üretim lotu akışı kapalı/)).toBeTruthy();
    expect(await screen.findByText('Henüz üretim lotu yok')).toBeTruthy();
  });
});
