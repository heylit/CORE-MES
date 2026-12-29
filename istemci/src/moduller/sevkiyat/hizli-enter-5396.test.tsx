import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { AramaCevabi, FirmaAramaCevabi, FirmaSecenegi } from '#paylasilan/sozlesme/sevkiyat.ts';
import { AdresArama } from './AdresArama.tsx';
import { FirmaSecimi } from './FirmaSecimi.tsx';

// 5396: sonuç listesi yazılanın gerisinden gelir; hızlı yazıp Enter'a basan önceki listenin ilk satırını seçmez.
const FIRMALAR = ['ORN Alfa', 'ORN Beta', 'ORN Gama'].map((ad, i): FirmaSecenegi => (
  { id: i + 1, ad, kod: null, tur: 'musteri', fason: false, adres: null, ilce: null, il: null, noktaId: null, konumlar: [] }));
const YERLER = ['ORN Birinci Cadde', 'ORN Ikinci Cadde'].map((ad): AramaCevabi['sonuclar'][number] => (
  { ad, boylam: 32, enlem: 39, kategori: 'Cadde', baglam: null, tur: 'yer', noktaId: null }));

function ac(ekran: ReactElement) {
  vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
    const metin = (new URL(adres, 'http://ornek').searchParams.get('metin') ?? '').toLowerCase();
    const uyan = <T extends { ad: string }>(l: readonly T[]) => l.filter((x) => x.ad.toLowerCase().includes(metin));
    return new Response(JSON.stringify(adres.includes('/firmalar')
      ? { firmalar: uyan(FIRMALAR) } satisfies FirmaAramaCevabi
      : { sonuclar: uyan(YERLER), dizinVar: true, kisaBaglanti: false } satisfies AramaCevabi));
  }));

  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <form>{ekran}</form>
    </QueryClientProvider>,
  );

}
const secilenler = (sec: ReturnType<typeof vi.fn>) => sec.mock.calls.map(([x]) => (x as { ad: string }).ad);
// true: tarayıcı Enter'ı işler, yani form gönderilir.
const enter = (kutu: HTMLElement) => fireEvent.keyDown(kutu, { key: 'Enter' });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('hızlı yazıp Enter (5396)', () => {
  it('firma: Enter önceki listeden seçmez, formu da göndermez; liste yetişince yazılan firmayı seçer', async () => {
    const sec = vi.fn();
    ac(<FirmaSecimi noktaId={null} sec={sec} />);
    const kutu = screen.getByLabelText('Firmadan al');
    fireEvent.focus(kutu);
    await screen.findByText('ORN Alfa');
    expect(enter(kutu)).toBe(false);
    fireEvent.change(kutu, { target: { value: 'gama' } });
    expect(enter(kutu)).toBe(false);
    expect(secilenler(sec)).toEqual([]);
    await waitFor(() => { enter(kutu); expect(secilenler(sec)).toEqual(['ORN Gama']); });
  });

  it('yer: Enter önceki aramanın yerini seçmez, formu da göndermez; liste yetişince yazılan yeri seçer', async () => {
    const sec = vi.fn();
    ac(<AdresArama etiket="Konum ara" baslangic="birinci" sec={sec} />);
    const kutu = screen.getByLabelText('Konum ara');
    await screen.findByText('ORN Birinci Cadde');
    fireEvent.change(kutu, { target: { value: 'ikinci' } });
    expect(enter(kutu)).toBe(false);
    expect(secilenler(sec)).toEqual([]);
    await waitFor(() => { enter(kutu); expect(secilenler(sec)).toEqual(['ORN Ikinci Cadde']); });
  });
});
