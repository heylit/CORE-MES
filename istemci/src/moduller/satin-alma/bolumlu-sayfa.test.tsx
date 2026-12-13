import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type { AcilisCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { anahtarlar } from '../../ortak/veri/anahtarlar.ts';
import { rotalar } from './rotalar.tsx';

const json = (govde: unknown, durum = 200) => new Response(JSON.stringify(govde), { status: durum, headers: { 'content-type': 'application/json' } });
// Kişi uydurmadır.
const ACILIS: AcilisCevabi = {
  kullanici: { id: 7, ad: 'Deneme Alıcı' }, talepler: [], tedarikciler: [], firmaKartlari: [], katalog: [],
  ayarlar: {
    sirket: '', agirliklar: { maliyet: 60, termin: 20, tedarikci: 10, garanti: 10 }, gecerlilikGun: 15, enAzTeklif: 3, fiyatUyariYuzdesi: '10', kurTarihi: null,
    kurlar: [{ paraBirimi: 'TRY', kur: null, aylikFaizYuzdesi: '3' }], kategoriler: [], birimler: [], onayLimitleri: [], dortGoz: true, surum: 1,
  },
};

function Adres() {
  const { pathname, search } = useLocation();
  return <output data-testid="adres">{pathname + search}</output>;
}

function ac(adres: string, islemler: string[]) {
  vi.stubGlobal('fetch', vi.fn(async (a: string) => {
    const yol = String(a).replace('/api', '');
    if (yol === '/oturum') return json({ kullanici: { id: 7, ad: 'Deneme Alıcı', islemler } });
    if (yol.startsWith('/satin-alma-acilis')) return json(ACILIS);
    // Testler yalnız sekmeyi ve adresi denetler; öteki uçlar (analiz, kg fiyatı) yanlış biçimde veri alıp çökmesin, hata durumunu çizsin.
    return json({ hata: 'yok' }, 404);
  }));
  // Uygulamada sayfa, kabuk oturumu yükledikten sonra açılır. Oturum ağdan gelirken önce fiyatsız sekme (merkez) çizilirse merkez
  // adresi kendi yoluna çevirir ve ?bolum= düşer; bu yalnız merkez dosyada daha önce bağlandıysa (eşzamanlı çizim) olur, test sırasına bağlanırdı.
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  istemci.setQueryData<Kullanici>(anahtarlar.oturum, { id: 7, ad: 'Deneme Alıcı', islemler } as Kullanici);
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
const FIYAT = ['satin-alma.oku', 'satin-alma.yaz', 'satin-alma.fiyat-oku'];

describe('3906 b: menüden kalkan sayfalar sekme olur, eski adres yeni sekmeye gider', () => {
  // 4435: Siparişler tek liste; Termin takibi ve Teslim performansı sekmeleri yok. Eski adresler listeyi açar.
  it.each([
    ['/satin-alma/tedarik-terminleri'],
    ['/satin-alma/siparisler?bolum=termin'],
    ['/satin-alma/siparisler?bolum=performans'],
  ])('%s sekmesiz Siparişler listesini açar', async (adres) => {
    ac(adres, FIYAT);
    await waitFor(() => expect(document.querySelector('.sa-kok')).not.toBeNull());
    expect(screen.getByTestId('adres').textContent).toMatch(/^\/satin-alma\/siparisler/);
    expect(screen.queryAllByRole('tab')).toHaveLength(0);
    expect(screen.queryByText('Termin takibi')).toBeNull();
    expect(screen.queryByText('Teslim performansı')).toBeNull();
  });

  it('Analiz eski adresi alt sekmesini korur', async () => {
    ac('/satin-alma/analiz?sekme=fiyat', FIYAT);
    await waitFor(() => expect(screen.getByTestId('adres').textContent).toBe('/satin-alma/raporlar?sekme=fiyat&bolum=analiz'));
    await waitFor(() => expect(secili()).toContain('Analiz'));
  });

  it('fiyat yetkisi olan Kg fiyatları sekmesini görür; eski adres onu açar', async () => {
    ac('/satin-alma/kg-fiyatlari', FIYAT);
    await waitFor(() => expect(screen.getByTestId('adres').textContent).toBe('/satin-alma/malzemeler?bolum=kg'));
    await waitFor(() => expect(secili()).toContain('Kg fiyatları'));
    expect(document.querySelector('.sa-kok')).toBeNull();
  });

  it('fiyat görmeyen (3401-1 a) Kg fiyatları sekmesini görmez, adresle de açamaz: Malzemeler açılır', async () => {
    ac('/satin-alma/kg-fiyatlari', ['satin-alma.oku']);
    await waitFor(() => expect(document.querySelector('.sa-kok')).not.toBeNull());
    expect(screen.queryByRole('tab', { name: /Kg fiyatları/ })).toBeNull();
  });
});
