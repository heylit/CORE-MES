import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { TdListeCevabi } from '#paylasilan/sozlesme/kalite-merkezi-td-uclari.ts';
import { TedarikcilerSayfasi } from '../../SatinAlma.tsx';

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum, headers: { 'content-type': 'application/json' } });
const LISTE: TdListeCevabi = {
  firmalar: [
    { id: 1, kod: 'TED-ORN-1', ad: 'ORN- Kaplama', durum: 'onayli', kaynak: 'kalite_kaydi', ilkPuan: null, anlikPuan: null, sonrakiDegerlendirme: '2027-01-05', dfBitis: null, belgeBitis: null, uyarilar: ['degerlendirme_yakin'] },
    { id: 2, kod: null, ad: 'ORN- Eski', durum: null, kaynak: null, ilkPuan: null, anlikPuan: null, sonrakiDegerlendirme: null, dfBitis: null, belgeBitis: null, uyarilar: [] },
  ],
};
function ac(islemler: string[], adres = '/satin-alma/tedarikciler') {
  vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
    const yol = adres.replace('/api', '');
    if (yol === '/oturum') return json(200, { kullanici: { id: 9, ad: 'Deneme', islemler } });
    if (yol === '/kalite-merkezi/tedarikci-degerlendirmeleri') return json(200, LISTE);
    return json(404, {});
  }));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[adres]}><TedarikcilerSayfasi /></MemoryRouter>
    </QueryClientProvider>,
  );
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('4513 Tedarikçiler > Değerlendirme', () => {
  it('Kalite (satin-alma.oku yok) yalnız Değerlendirme sekmesini görür ve listeye düşer; puan yoksa tire, durum yoksa "Değerlendirme yok"', async () => {
    ac(['kalite-merkezi.tedarikci-gor', 'sayfa.tedarikci-degerlendirme']);
    const tablo = await screen.findByRole('table', { name: 'Tedarikçi değerlendirme' });
    const sekmeler = screen.getAllByRole('tab').map((s) => s.textContent);
    expect(sekmeler).toEqual(['Değerlendirme']);
    expect(within(tablo).getByText('Değerlendirme yok')).toBeTruthy();
    expect(within(tablo).getByText('Onaylı')).toBeTruthy();
    expect(within(tablo).queryByText('0,00')).toBeNull();
  });

  it('satın alma üç sekmeyi görür; görme işlemi olmayan Değerlendirme sekmesini görmez', async () => {
    ac(['satin-alma.oku', 'kalite-merkezi.tedarikci-gor'], '/satin-alma/tedarikciler?sekme=degerlendirme');
    await screen.findAllByRole('tab');
    expect(screen.getAllByRole('tab').map((s) => s.textContent)).toEqual(['Tedarikçiler', 'Onaylı liste', 'Değerlendirme']);
    cleanup();
    ac(['satin-alma.oku'], '/satin-alma/tedarikciler?sekme=onayli');
    await screen.findAllByRole('tab');
    expect(screen.getAllByRole('tab').map((s) => s.textContent)).toEqual(['Tedarikçiler', 'Onaylı liste']);
  });

  it('D5 uyarı süzgeci: "30 gün içinde değerlendirme" yalnız o uyarılı firmayı bırakır; rozet tarihiyle görünür', async () => {
    ac(['kalite-merkezi.tedarikci-gor', 'sayfa.tedarikci-degerlendirme']);
    const tablo = await screen.findByRole('table', { name: 'Tedarikçi değerlendirme' });
    expect(within(tablo).getByText('30 gün içinde değerlendirme · 05.01.2027')).toBeTruthy();
    fireEvent.click(within(screen.getByRole('group', { name: 'Uyarı' })).getByRole('button', { name: '30 gün içinde değerlendirme' }));
    expect(within(tablo).queryByText('ORN- Eski')).toBeNull();
    expect(within(tablo).getByText('ORN- Kaplama')).toBeTruthy();
  });
});
