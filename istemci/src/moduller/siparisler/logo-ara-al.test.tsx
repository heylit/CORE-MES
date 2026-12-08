import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { LogodanAlmaKaydi, LogodanSiparisAlmaCevabi } from '#paylasilan/sozlesme/logo.ts';
import { anahtarlar } from '../../ortak/veri/anahtarlar.ts';
import { api } from '../../ortak/veri/api.ts';
import { LogoBelgeAramasi } from '../../ortak/arayuz/index.ts';
import { SiparisAlmaPaneli } from './LogodanAl.tsx';

// 4291 (karar a): Satış siparişlerinde tek "Logo'da ara" penceresi; alabilen pencerede durum, satırın yanında Al ve toplu alma görür.
// Sunucu cevapları sahte (ORN-).
const kayit = (ref: number, durum: LogodanAlmaKaydi['durum']): LogodanAlmaKaydi => ({
  logoKayitNo: ref, no: `ORN-SS-${String(ref)}`, tarih: '2026-11-28', cariKodu: 'ORN-ALICI-1', firma: { id: 1, ad: 'ORN Makine' }, musteriSiparisNo: null,
  paraBirimi: 'TRY', net: '100.00', projeKodu: null, durum, core: durum === 'core' ? { siparisId: 118, no: 'SS-2026-118' } : null,
  eksikler: durum === 'eksikli' ? ['Malzeme ORN-MLZ-9 CORE\'da yok.'] : [], bilgiler: [],
  satirlar: [{ logoKayitNo: ref * 10, logoKodu: 'ORN-MLZ-1', malzemeNo: 1, malzemeKodu: 'ORN-MLZ-1', malzemeAdi: 'ORN Mil', miktar: '1', birim: 'ADET', birimFiyat: '100.00', termin: null, sevkEdilen: '0', durum: 'eslesti' }],
});
const ARAMA: LogodanSiparisAlmaCevabi = { durum: 'tamam', ileti: null, onayliAcilir: true, kayitlar: [kayit(1, 'alinabilir'), kayit(2, 'alinabilir'), kayit(3, 'eksikli'), kayit(4, 'core')] };
const YAZAN = ['siparisler.oku', 'siparisler.yaz', 'siparisler.fiyat-oku'];

function ciz(ic: React.ReactNode, islemler: string[]) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  istemci.setQueryData(anahtarlar.oturum, { id: 1, ad: 'ORN Kişi', islemler });
  return render(<QueryClientProvider client={istemci}><MemoryRouter>{ic}</MemoryRouter></QueryClientProvider>);
}
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('4291 Satış siparişleri: Logo\'da ara penceresinde al', () => {
  it('pencere alma verilince alma aramasını yapar, belge aramasını yapmaz; verilmeyince yalnız okur', async () => {
    const get = vi.spyOn(api, 'get').mockImplementation(async (yol: string) => (yol === '/logo/belge-arama-durumu'
      ? { acik: true, neden: null }
      : yol.startsWith('/logo/satis-siparisi-alma') ? ARAMA : { durum: 'tamam', ileti: null, fiyatGorunur: true, belgeler: [] }) as never);
    const ara = async () => {
      fireEvent.click(await screen.findByRole('button', { name: "Logo'da ara" }));
      const p = await screen.findByRole('dialog');
      fireEvent.change(within(p).getByLabelText('Aranan'), { target: { value: 'ORN-SS' } });
      fireEvent.click(within(p).getByRole('button', { name: 'Ara' }));
      return p;
    };
    ciz(<LogoBelgeAramasi tur="satis-siparisi" alma={(q) => <SiparisAlmaPaneli aranan={q} />} />, YAZAN);
    const p = await ara();
    expect(await within(p).findByRole('tab', { name: /Alınabilir/ })).toBeTruthy();
    expect(get).toHaveBeenCalledWith('/logo/satis-siparisi-alma?q=ORN-SS');
    expect(get).not.toHaveBeenCalledWith(expect.stringMatching(/^\/logo\/belge-ara\?/));
    expect(within(p).getByText(/Almak CORE'da kayıt açar/)).toBeTruthy();
    cleanup();
    get.mockClear();
    ciz(<LogoBelgeAramasi tur="satis-siparisi" />, ['siparisler.oku']);
    const p2 = await ara();
    await waitFor(() => expect(get).toHaveBeenCalledWith(expect.stringMatching(/^\/logo\/belge-ara\?tur=satis-siparisi&q=ORN-SS/)));
    expect(within(p2).queryByRole('button', { name: 'Al' })).toBeNull();
    expect(within(p2).getByText(/Yalnız okur/)).toBeTruthy();
  });

  it('satırdaki Al yalnız o kaydı alır; satır "Alındı" olur, öteki seçim kalır, sayaç düşer; eksiklide Al yok', async () => {
    vi.spyOn(api, 'get').mockImplementation(async () => ARAMA as never);
    const post = vi.spyOn(api, 'post').mockImplementation(async () => ({ siparisId: 501, siparisNo: 'SS-2026-501', onayli: true }) as never);
    ciz(<SiparisAlmaPaneli aranan="ORN-SS" />, YAZAN);
    await screen.findByRole('tab', { name: /Alınabilir/ });
    expect(screen.getByRole('button', { name: /Seçilenleri al \(2\)/ })).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: 'Al' })[0]!);
    await screen.findByText('Alma sonucu');
    expect(post.mock.calls.map((c) => [c[0], c[1]])).toEqual([['/logo/satis-siparisi-alma/al', { no: 'ORN-SS-1' }]]);
    expect(await screen.findByText('Alındı')).toBeTruthy();
    expect((screen.getByRole('checkbox', { name: 'ORN-SS-2 seç' }) as HTMLInputElement).checked).toBe(true);
    expect(screen.getByRole('button', { name: /Seçilenleri al \(1\)/ })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'SS-2026-501 siparişini aç' }).getAttribute('href')).toBe('/siparisler/501');
    fireEvent.click(screen.getByRole('tab', { name: /Eksikli/ }));
    expect(screen.queryByRole('button', { name: 'Al' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Seçilenleri al/ })).toBeNull();
  });

  it('yetkisi olmayan aramaz, nedeni görür', () => {
    const get = vi.spyOn(api, 'get');
    ciz(<SiparisAlmaPaneli aranan="ORN-SS" />, ['siparisler.oku', 'siparisler.yaz']);
    expect(screen.getByText(/fiyatını görme yetkisi gerekir/)).toBeTruthy();
    expect(get).not.toHaveBeenCalled();
  });
});
