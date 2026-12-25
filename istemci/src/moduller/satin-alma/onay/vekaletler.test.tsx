import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type { AcilisCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import type { Vekalet, VekaletlerCevabi, VekaletSecenekleriCevabi } from '#paylasilan/sozlesme/kisiler.ts';
import { islemAdi } from '#paylasilan/islem-adlari.ts';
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
  id: 1, veren: { id: 7, ad: 'Deneme Onaycı' }, vekil: { id: 8, ad: 'Deneme Vekil' }, islem: 'satin-alma.onayla', baslangic: '2026-12-14', bitis: '2026-12-20', aciklama: 'Yıllık izin',
  durum: 'planli', tanimlayanAdi: 'Deneme Onaycı', olusturma: '2026-12-12T10:00:00.000Z', iptal: null, surum: 1, iptalEdebilir: true, ...ek,
});

function Adres() {
  const { pathname, search } = useLocation();
  return <output data-testid="adres">{pathname + search}</output>;
}

function ac(adres: string, vekaletler: VekaletlerCevabi, gonderilen: { yol: string; govde: unknown }[] = [], secenekler: VekaletSecenekleriCevabi = SECENEKLER) {
  vi.stubGlobal('fetch', vi.fn(async (a: string, i?: RequestInit) => {
    const yol = String(a).replace('/api', '');
    if (i?.method === 'POST') { gonderilen.push({ yol, govde: JSON.parse(String(i.body)) }); return json(vekalet({ durum: 'iptal', iptalEdebilir: false })); }
    if (yol === '/kisiler/vekaletler/secenekler') return json(secenekler);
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
const SECENEKLER: VekaletSecenekleriCevabi = {
  verenler: [{ id: 7, ad: 'Deneme Onaycı', islemler: ['satin-alma.onayla'] }, { id: 9, ad: 'Deneme Müdür', islemler: ['satin-alma.onayla'] }],
  vekiller: [
    { id: 7, ad: 'Deneme Onaycı', islemler: ['satin-alma.onayla'] }, { id: 8, ad: 'Deneme Vekil', islemler: ['satin-alma.onayla', 'belge-merkezi.yonetim-yayimla'] },
    { id: 9, ad: 'Deneme Müdür', islemler: ['satin-alma.onayla'] },
  ],
};
const BOS: VekaletlerCevabi = { vekaletler: [], yeniVerebilir: true, herkesAdina: false, benId: 7 };

describe('4421: Vekaletler sekmesi', () => {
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

  it('Yeni vekalet: vekil seçilmeden gönderilmez; vekil listesinde veren yok; onaycı yalnız kendi adına verir', async () => {
    const gonderilen: { yol: string; govde: unknown }[] = [];
    ac('/satin-alma/onaylar?bolum=vekalet', BOS, gonderilen);
    fireEvent.click(await screen.findByRole('button', { name: /Yeni vekalet/ }));
    const pencere = await screen.findByRole('dialog');
    const vekil = within(pencere).getByRole('combobox', { name: /Vekil/ });
    await waitFor(() => expect(within(vekil).getAllByRole('option').map((o) => o.textContent)).toEqual(['Kişi seçin', 'Deneme Vekil', 'Deneme Müdür']));
    expect(within(pencere).queryByRole('combobox', { name: /Vekalet veren/ })).toBeNull();
    expect((within(pencere).getByRole('textbox', { name: /Vekalet veren/ }) as HTMLInputElement).readOnly).toBe(true);
    const gonder = within(pencere).getByRole('button', { name: /Vekalet ver/ });
    expect((gonder as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(vekil, { target: { value: '8' } });
    expect((gonder as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(gonder);
    await waitFor(() => expect(gonderilen.map((g) => g.yol)).toEqual(['/kisiler/vekaletler/ekle']));
    expect(gonderilen[0]!.govde).toMatchObject({ verenKisiId: 7, vekilKisiId: 8, aciklama: '', islemler: ['satin-alma.onayla'] });
  });

  it('Yeni vekalet: satın alma yöneticisi (herkes adına) vereni seçer', async () => {
    ac('/satin-alma/onaylar?bolum=vekalet', { ...BOS, herkesAdina: true });
    fireEvent.click(await screen.findByRole('button', { name: /Yeni vekalet/ }));
    const pencere = await screen.findByRole('dialog');
    const veren = within(pencere).getByRole('combobox', { name: /Vekalet veren/ });
    await waitFor(() => expect(within(veren).getAllByRole('option').map((o) => o.textContent)).toEqual(['Deneme Onaycı', 'Deneme Müdür']));
  });

  it('Yeni vekalet (4886): birden çok onayı olan hangilerini devredeceğini seçer; hiçbiri seçili değilse gönderilmez', async () => {
    const gonderilen: { yol: string; govde: unknown }[] = [];
    ac('/satin-alma/onaylar?bolum=vekalet', BOS, gonderilen, { ...SECENEKLER, verenler: [{ id: 7, ad: 'Deneme Onaycı', islemler: ['satin-alma.onayla', 'belge-merkezi.yonetim-yayimla'] }] });
    fireEvent.click(await screen.findByRole('button', { name: /Yeni vekalet/ }));
    const pencere = await screen.findByRole('dialog');
    fireEvent.click(await within(pencere).findByRole('checkbox', { name: 'Prosedür ve talimat yayımlama' }));
    const alma = within(pencere).getByRole('checkbox', { name: islemAdi('satin-alma.onayla') }) as HTMLInputElement;
    expect(alma.checked).toBe(true);
    fireEvent.click(alma);
    // Yalnız prosedürleri okuyabilen vekil olabilir.
    expect(within(within(pencere).getByRole('combobox', { name: /Vekil/ })).getAllByRole('option').map((o) => o.textContent)).toEqual(['Kişi seçin', 'Deneme Vekil']);
    fireEvent.change(within(pencere).getByRole('combobox', { name: /Vekil/ }), { target: { value: '8' } });
    fireEvent.click(within(pencere).getByRole('button', { name: /Vekalet ver/ }));
    await waitFor(() => expect(gonderilen.map((g) => g.govde)).toMatchObject([{ islemler: ['belge-merkezi.yonetim-yayimla'] }]));
    cleanup();
    ac('/satin-alma/onaylar?bolum=vekalet', BOS, [], { ...SECENEKLER, verenler: [{ id: 7, ad: 'Deneme Onaycı', islemler: ['satin-alma.onayla', 'belge-merkezi.yonetim-yayimla'] }] });
    fireEvent.click(await screen.findByRole('button', { name: /Yeni vekalet/ }));
    const p2 = await screen.findByRole('dialog');
    fireEvent.click(await within(p2).findByRole('checkbox', { name: islemAdi('satin-alma.onayla') }));
    fireEvent.change(within(p2).getByRole('combobox', { name: /Vekil/ }), { target: { value: '8' } });
    expect((within(p2).getByRole('button', { name: /Vekalet ver/ }) as HTMLButtonElement).disabled).toBe(true);
  });
});
