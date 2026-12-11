import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { BenzerParcalarCevabi } from '#paylasilan/sozlesme/proses-benzer.ts';
import { BenzerParcalarPenceresi } from './BenzerParcalarPenceresi.tsx';

// Biçim sunucunun cevabından (benzer.test.ts); örnek veri uydurmadır.
const cevap = (durum: BenzerParcalarCevabi['durum']): BenzerParcalarCevabi => ({
  durum, rotaGorunur: true, kaynak: { malzeme: { id: 7, kod: 'ORN-PRC-1001', ad: null }, olcu: null }, adaylar: [],
});
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });

function kur(durum: BenzerParcalarCevabi['durum']) {
  const istekler: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string) => { istekler.push(adres.replace('/api', '')); return json(200, cevap(durum)); }));
  const kapat = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <BenzerParcalarPenceresi malzeme={{ id: 7, kod: 'ORN-PRC-1001' }} kapat={kapat} />
    </QueryClientProvider>,
  );
  return { istekler, kapat };
}

describe('Benzer parçalar penceresi (4405 D1 iskelet)', () => {
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it('kartın numarasıyla sorar; imza bekliyorsa "hesaplanıyor" ve Yenile yeniden sorar', async () => {
    const { istekler } = kur('imza-bekliyor');
    expect(await screen.findByText(/Benzerlik hesaplanıyor/)).toBeTruthy();
    expect(istekler).toEqual(['/proses/benzer-parcalar?malzemeNo=7']);
    fireEvent.click(screen.getByRole('button', { name: 'Yenile' }));
    await vi.waitFor(() => { expect(istekler).toHaveLength(2); });
  });

  it.each([
    ['model-yok', /3B model yok/, false],
    ['analiz-bekliyor', /henüz incelenmedi/, true],
    ['analiz-hatali', /Model okunamadı/, false],
    ['tamam', /Rotası yürürlükte benzer parça bulunamadı/, false],
  ] as const)('%s: iletisi görünür, Yenile yalnız bekleyen durumda', async (durum, ileti, yenile) => {
    kur(durum);
    expect(await screen.findByText(ileti)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Yenile' }) !== null).toBe(yenile);
  });

  it('Kapat düğmesi pencereyi kapatır', async () => {
    const { kapat } = kur('model-yok');
    await screen.findByText(/3B model yok/);
    fireEvent.click(screen.getAllByRole('button', { name: 'Kapat' }).at(-1)!);
    expect(kapat).toHaveBeenCalled();
  });
});
