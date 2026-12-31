import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { IstasyonSepetiCevabi, Teslim, TeslimKutusuCevabi } from '#paylasilan/sozlesme/stok.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { MALZEME_TESLIM_AC } from './disari.ts';
import { isleriAc, json, kartiBul, sunucuKur } from './test-ortak.tsx';
import { ustEylemler } from './ust-eylem.tsx';

// Kamera önce (809): panel kamerayla açılır, altında iki büyük kutucuk; kutucuk kendi ekranını açar, alttaki gezinmede Okut geri getirir (4562).
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const OPERATOR: Kullanici = { id: 9, ad: 'Deneme Operatör', islemler: ['stok.istek'] };
const uc = (konumId: number, kod: string, ad: string, istasyonId: number | null) => ({ konumId, kod, ad, istasyonId });
const GELEN: Teslim = {
  id: 41, no: 'TS-000041', malzemeId: 901, malzemeAd: 'Deneme mil', miktar: '3.000', partiId: 4, statuId: 7,
  kaynak: uc(20, 'IST-1', 'Torna 1', 1), hedef: uc(21, 'IST-2', 'Freze 2', 2), uretimEmriId: null, istekId: null, aciklama: null,
  durum: 'yolda', alinan: null, redNedeni: null, gonderenAd: 'Deneme Kişi', kapatanAd: null, aliciAd: null, gonderim: '2026-10-14T08:00:00+03:00', kapanis: null, surum: 1,
};
const KUTU: TeslimKutusuCevabi = {
  gelenler: [GELEN], gonderdiklerim: [], isteklerim: [],
  istasyonlar: [{ id: 2, kod: 'F2', ad: 'Freze 2' }],
  hedefIstasyonlar: [{ id: 1, kod: 'T1', ad: 'Torna 1' }, { id: 2, kod: 'F2', ad: 'Freze 2' }],
  depoKonumlari: [], araAlanlar: [], buradakiIstasyonId: 2, harita: null, zemin: null,
};
const SEPET: IstasyonSepetiCevabi = { istasyon: { id: 2, kod: 'F2', ad: 'Freze 2' }, emirler: [], satirlar: [
  { malzemeId: 902, kod: 'YM-2', ad: 'Deneme flanş', partiId: 8, partiEtiketi: 'LT-8', statuId: null, miktar: '8', yolda: '0', uretimEmriId: null, getiren: null, gelis: null, sonraki: null, sonrakiYok: 'rota-disi' },
] };

function ciz(yollar: Record<string, (govde: unknown) => Response> = {}) {
  const istekler = sunucuKur(OPERATOR, {
    'GET /stok/teslim-kutusu/sayac': () => json(200, { gelen: 1 }),
    'GET /stok/teslim-kutusu': () => json(200, KUTU),
    'GET /stok/teslim-kutusu/sepet': () => json(200, SEPET),
    ...yollar,
  });
  const Dugme = ustEylemler[0]!.dugme;
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><Dugme /></BildirimSaglayici></QueryClientProvider>);
  return istekler;
}

describe('Okut paneli açılışı (809, 5768)', () => {
  it('kamera kendiliğinden açılmaz, "Kamerayı aç" ile istenir; sekme şeridi yok, kutucuklar sayıyla, konum kutucukların üstünde', async () => {
    const getUserMedia = vi.fn(() => Promise.reject(new Error('izin yok')));
    vi.stubGlobal('navigator', { ...navigator, mediaDevices: { getUserMedia } });
    ciz({ 'GET /stok/teslim-kutusu/sepet/gelecek': () => json(200, { satirlar: [] }) });
    fireEvent.click(await screen.findByRole('button', { name: /^Okut(,|$)/ }));
    const panel = await screen.findByRole('dialog', { name: 'Okut' });
    const ac = within(panel).getByRole('button', { name: 'Kamerayı aç' });
    expect(getUserMedia).not.toHaveBeenCalled();
    fireEvent.click(ac);
    await waitFor(() => expect(getUserMedia).toHaveBeenCalledTimes(1));
    expect(within(panel).queryByRole('tablist')).toBeNull();
    expect(await within(panel).findByRole('button', { name: 'Bana gelen, 1' })).toBeTruthy();
    expect(await within(panel).findByRole('button', { name: 'Elimdekiler · Freze 2, 1' })).toBeTruthy();
    // 3085 (B7): konum kutucukların üstünde tek satır.
    expect(panel.querySelector('.tc-stok-konum-satiri')?.textContent).toContain('Konum: Freze 2');
    expect(within(panel).getByRole('button', { name: 'Malzeme iste' })).toBeTruthy();
    expect(within(panel).queryByRole('button', { name: /^Benden istenenler/ })).toBeNull();
  });

  it('4562: terminal düzeni; konum ve okutma ayarı başlıkta, okuyucu tek satır ve ipucu yazısız, altta beş düğme, Son yaptıklarım kapalı', async () => {
    ciz({ 'GET /stok/teslim-kutusu/sepet/gelecek': () => json(200, { satirlar: [] }) });
    fireEvent.click(await screen.findByRole('button', { name: /^Okut(,|$)/ }));
    const panel = await screen.findByRole('dialog', { name: 'Okut' });
    await within(panel).findByRole('button', { name: 'Bana gelen, 1' });
    const ust = panel.querySelector('.tc-okb-ust');
    expect(ust?.querySelector('.tc-stok-konum-satiri')).not.toBeNull();
    expect(within(ust as HTMLElement).getByRole('button', { name: /^Mod: / })).toBeTruthy();
    expect(panel.querySelector('.tc-kod-okuyucu-sik')).not.toBeNull();
    expect(within(panel).queryByText(/kameraya tut ya da el okuyucuyla okut/)).toBeNull();
    const cubuk = within(panel).getByRole('navigation', { name: 'Okut görünümleri' });
    expect(within(cubuk).getAllByRole('button').map((b) => b.textContent!.replace(/^\d+/, ''))).toEqual(['Okut', 'Gelen', 'Elimde', 'İste', 'Takip']);
    const son = within(panel).getByRole('region', { name: 'Son yaptıklarım' });
    expect(son.querySelector('details')?.open).toBe(false);
  });

  it('sayı okunamazsa kutucuk sayısız kalır (sıfır yazılmaz)', async () => {
    ciz({ 'GET /stok/teslim-kutusu/sepet/gelecek': () => json(500, { kod: 'HATA', mesaj: 'Olmadı.' }) });
    fireEvent.click(await screen.findByRole('button', { name: /^Okut(,|$)/ }));
    expect(await screen.findByRole('button', { name: 'Elimdekiler · Freze 2, 1' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Bana gelen' })).toBeTruthy();
  });

  it('kutucuk kendi ekranını açar, gezinmedeki Okut kameraya getirir', async () => {
    ciz({ 'GET /stok/teslim-kutusu/sepet/gelecek': () => json(200, { satirlar: [] }) });
    fireEvent.click(await screen.findByRole('button', { name: /^Okut(,|$)/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Bana gelen, 1' }));
    const ekran = await screen.findByRole('dialog', { name: 'Bana gelen' });
    expect(kartiBul(await isleriAc('Bana gelenler'), 'Deneme mil')).toBeTruthy();
    expect(within(ekran).queryByRole('textbox', { name: /Kod/ })).toBeNull();
    fireEvent.click(within(within(ekran).getByRole('navigation', { name: 'Okut görünümleri' })).getByRole('button', { name: 'Okut' }));
    expect(await screen.findByRole('dialog', { name: 'Okut' })).toBeTruthy();
    expect(screen.getByRole('textbox', { name: /Kod/ })).toBeTruthy();
  });

  it('terminalden açılınca Bana gelen ekranı açılır, kamera başlamaz', async () => {
    const getUserMedia = vi.fn(() => Promise.reject(new Error('izin yok')));
    vi.stubGlobal('navigator', { ...navigator, mediaDevices: { getUserMedia } });
    ciz({ 'GET /stok/teslim-kutusu/is-malzemeleri': () => json(200, { isler: [] }), 'GET /stok/teslim-kutusu/sepet/gelecek': () => json(200, { satirlar: [] }) });
    window.dispatchEvent(new CustomEvent(MALZEME_TESLIM_AC, { detail: { istasyonId: 2, uretimEmriId: 70, malzemeId: null } }));
    expect(await screen.findByRole('dialog', { name: 'Bana gelen' })).toBeTruthy();
    expect(getUserMedia).not.toHaveBeenCalled();
  });
});
