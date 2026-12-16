import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { TdAyrintiCevabi } from '#paylasilan/sozlesme/kalite-merkezi-td-uclari.ts';
import { BildirimSaglayici } from '../../../../ortak/arayuz/Bildirim.tsx';
import { SicilKarti } from './Sicil.tsx';

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum, headers: { 'content-type': 'application/json' } });
type Muaf = TdAyrintiCevabi['muafiyetler'][number];
const muaf = (ek: Partial<Muaf> = {}): Muaf => ({
  id: 4, tur: 'eydep', kanit: { ozet: 'a'.repeat(64), ad: 'ORN-EYDEP.pdf' }, bitis: '2099-06-30', asama: 'oneri', oneren: 'Deneme Satın Alma',
  oneri: '2026-12-10T09:00:00+03:00', kararVeren: null, karar: null, surum: 1, onerenMi: false, ...ek,
});
const ayrinti = (ek: Partial<TdAyrintiCevabi> = {}): TdAyrintiCevabi => ({
  firma: { id: 7, kod: 'TED-ORN-7', ad: 'ORN- Talaş' }, durum: 'aday', kaynak: 'degerlendirme', ilkPuan: null, anlikPuan: null, sonrakiDegerlendirme: null,
  durumSurumu: 3, muafiyetTuru: null, muafiyetler: [], degerlendirme: null, durumGecmisi: [], gecmis: [], ...ek,
});
let gonderilen: { yol: string; govde: unknown }[] = [];
function ac(islemler: string[], a: TdAyrintiCevabi) {
  gonderilen = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, istek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    if (yol === '/oturum') return json(200, { kullanici: { id: 9, ad: 'Deneme', islemler } });
    if (yol === '/kalite-merkezi/tedarikci-degerlendirmeleri/firma/7') return json(200, a);
    if (istek?.method === 'POST') { gonderilen.push({ yol, govde: JSON.parse(String(istek.body)) }); return json(200, { surum: 4 }); }
    return json(404, {});
  }));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <BildirimSaglayici><MemoryRouter><SicilKarti firmaId={7} geri={() => undefined} /></MemoryRouter></BildirimSaglayici>
    </QueryClientProvider>,
  );
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const GOR = 'kalite-merkezi.tedarikci-gor';

describe('4513 D4 muafiyet ve elle durum', () => {
  it('Kalite öneriyi onaylar (sürümle); öneren kişide Onayla ve Reddet pasif', async () => {
    ac([GOR, 'kalite-merkezi.tedarikci-onayla'], ayrinti({ muafiyetler: [muaf(), muaf({ id: 5, tur: 'kurum', bitis: null, onerenMi: true })] }));
    fireEvent.click(await screen.findByRole('tab', { name: /Muafiyet/ }));
    const satirlar = screen.getAllByRole('row').slice(1);
    expect(within(satirlar[1]!).getByRole('button', { name: /Onayla/ })).toHaveProperty('disabled', true);
    expect(within(satirlar[1]!).getByRole('button', { name: /Reddet/ })).toHaveProperty('disabled', true);
    fireEvent.click(within(satirlar[0]!).getByRole('button', { name: /Onayla/ }));
    await vi.waitFor(() => { expect(gonderilen).toEqual([{ yol: '/kalite-merkezi/tedarikci-degerlendirmeleri/muafiyetler/4/karar', govde: { surum: 1, karar: 'onayla' } }]); });
  });

  it('askıya alma gerekçesiz gönderilmez; gerekçeyle durum sürümüyle gider. Satın almada Kalite düğmeleri yok', async () => {
    ac([GOR, 'kalite-merkezi.tedarikci-onayla'], ayrinti());
    fireEvent.click(await screen.findByRole('button', { name: /Askıya al/ }));
    const pencere = screen.getByRole('dialog');
    const gonder = within(pencere).getByRole('button', { name: /Askıya al/ });
    expect(gonder).toHaveProperty('disabled', true);
    fireEvent.change(within(pencere).getByLabelText(/Gerekçe/), { target: { value: 'Deneme teslim sorunu' } });
    fireEvent.click(gonder);
    await vi.waitFor(() => {
      expect(gonderilen).toEqual([{ yol: '/kalite-merkezi/tedarikci-degerlendirmeleri/firma/7/askiya-al', govde: { surum: 3, gerekce: 'Deneme teslim sorunu' } }]);
    });
    cleanup();
    ac([GOR, 'kalite-merkezi.tedarikci-degerlendir'], ayrinti());
    expect(await screen.findByRole('button', { name: /Muafiyet öner/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Askıya al/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Yeniden aç/ })).toBeNull();
  });

  it('listeden çıkarılan firmada yalnız yönetici "Yeniden aç" görür; muafiyet ve askı düğmesi yok', async () => {
    const islemler = [GOR, 'kalite-merkezi.tedarikci-degerlendir', 'kalite-merkezi.tedarikci-onayla', 'kalite-merkezi.tedarikci-yeniden-ac'];
    ac(islemler, ayrinti({ durum: 'listeden_cikarildi' }));
    expect(await screen.findByRole('button', { name: /Yeniden aç/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Muafiyet öner/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Askıya al/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Listeden çıkar/ })).toBeNull();
  });
});
