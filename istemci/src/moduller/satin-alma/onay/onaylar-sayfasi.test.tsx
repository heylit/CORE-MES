import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type { AcilisCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import type { Vekalet, VekaletlerCevabi } from '#paylasilan/sozlesme/kisiler.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import { anahtarlar } from '../../../ortak/veri/anahtarlar.ts';
import { rotalar } from '../rotalar.tsx';

const json = (govde: unknown, durum = 200) => new Response(JSON.stringify(govde), { status: durum, headers: { 'content-type': 'application/json' } });
// Kişiler uydurmadır.
const ACILIS: AcilisCevabi = {
  kullanici: { id: 7, ad: 'Deneme Onaycı' }, talepler: [], tedarikciler: [], firmaKartlari: [], katalog: [],
  ayarlar: {
    sirket: '', agirliklar: { maliyet: 60, termin: 20, tedarikci: 10, garanti: 10 }, gecerlilikGun: 15, enAzTeklif: 3, fiyatUyariYuzdesi: '10', kurTarihi: null,
    kurlar: [{ paraBirimi: 'TRY', kur: null, aylikFaizYuzdesi: '3' }], kategoriler: [], birimler: [], onayLimitleri: [], dortGoz: true, surum: 1,
  },
};
const vekalet = (ek: Partial<Vekalet>): Vekalet => ({
  id: 1, veren: { id: 7, ad: 'Deneme Onaycı' }, vekil: { id: 8, ad: 'Deneme Vekil' }, baslangic: '2026-12-14', bitis: '2026-12-20', aciklama: 'Yıllık izin',
  durum: 'planli', tanimlayanAdi: 'Deneme Onaycı', olusturma: '2026-12-12T10:00:00.000Z', iptal: null, surum: 1, iptalEdebilir: true, ...ek,
});

function Adres() {
  const { pathname, search } = useLocation();
  return <output data-testid="adres">{pathname + search}</output>;
}

function ac(adres: string, vekaletler: VekaletlerCevabi, gonderilen: { yol: string; govde: unknown }[] = []) {
  vi.stubGlobal('fetch', vi.fn(async (a: string, i?: RequestInit) => {
    const yol = String(a).replace('/api', '');
    if (i?.method === 'POST') { gonderilen.push({ yol, govde: JSON.parse(String(i.body)) }); return json(vekalet({ durum: 'iptal', iptalEdebilir: false })); }
    if (yol === '/oturum') return json({ kullanici: { id: 7, ad: 'Deneme Onaycı', islemler: ['satin-alma.onayla'] } });
    if (yol.startsWith('/satin-alma-acilis')) return json(ACILIS);
    if (yol === '/kisiler/vekaletler') return json(vekaletler);
    return json({ hata: 'yok' }, 404);
  }));
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  istemci.setQueryData<Kullanici>(anahtarlar.oturum, { id: 7, ad: 'Deneme Onaycı', islemler: ['satin-alma.onayla'] } as Kullanici);
  render(
    <QueryClientProvider client={istemci}>
      <BildirimSaglayici>
        <MemoryRouter initialEntries={[adres]}>
          <Adres />
          <Routes>{rotalar.map((r) => <Route key={r.yol} path={r.yol} element={<r.ekran />} />)}</Routes>
        </MemoryRouter>
      </BildirimSaglayici>
    </QueryClientProvider>,
  );
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); document.body.innerHTML = ''; });
const secili = () => screen.getAllByRole('tab').find((t) => t.getAttribute('aria-selected') === 'true')?.textContent;
const BOS: VekaletlerCevabi = { vekaletler: [], yeniVerebilir: true, herkesAdina: false, benId: 7 };

describe('4421 a: Onaylar üç sekme', () => {
  it('Bekleyenler, Tüm onaylar ve Vekaletler; Tüm onaylar sekmesinde adres korunur ve boş durum yazısı çıkar', async () => {
    ac('/satin-alma/onaylar?bolum=tum', BOS);
    await waitFor(() => expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Bekleyenler', 'Tüm onaylar', 'Vekaletler']));
    await waitFor(() => expect(secili()).toContain('Tüm onaylar'));
    await waitFor(() => expect(screen.getByText('Bu süzgeçle onay yok.')).toBeTruthy());
    expect(screen.getByTestId('adres').textContent).toBe('/satin-alma/onaylar?bolum=tum');
  });

  it('Vekaletler: onaycı "Yeni vekalet" görür; yalnız vekil görmez, iptal edemediği satırda düğme yok', async () => {
    ac('/satin-alma/onaylar?bolum=vekalet', BOS);
    await waitFor(() => expect(screen.getByRole('button', { name: /Yeni vekalet/ })).toBeTruthy());
    cleanup();
    ac('/satin-alma/onaylar?bolum=vekalet', { vekaletler: [vekalet({ durum: 'etkin', iptalEdebilir: false })], yeniVerebilir: false, herkesAdina: false, benId: 8 });
    await waitFor(() => expect(screen.getAllByText('Deneme Vekil').length).toBeGreaterThan(0));
    expect(screen.queryByRole('button', { name: /Yeni vekalet/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /İptal et/ })).toBeNull();
  });

  it('Vekaletler: varsayılan kapsam etkin ve planlı; iptal penceresi sürüm ve notla gönderir', async () => {
    const gonderilen: { yol: string; govde: unknown }[] = [];
    ac('/satin-alma/onaylar?bolum=vekalet', { ...BOS, vekaletler: [vekalet({}), vekalet({ id: 2, durum: 'bitti', iptalEdebilir: false, vekil: { id: 9, ad: 'Deneme Eski' } })] }, gonderilen);
    await waitFor(() => expect(screen.getAllByText('Deneme Vekil').length).toBeGreaterThan(0));
    expect(screen.queryByText('Deneme Eski')).toBeNull();
    fireEvent.click(screen.getAllByRole('button', { name: /İptal et/ })[0]!);
    const pencere = await screen.findByRole('dialog');
    fireEvent.change(within(pencere).getByRole('textbox'), { target: { value: 'ORN izin kısaldı' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'İptal et' }));
    await waitFor(() => expect(gonderilen).toEqual([{ yol: '/kisiler/vekaletler/1/iptal', govde: { surum: 1, not: 'ORN izin kısaldı' } }]));
  });
});
