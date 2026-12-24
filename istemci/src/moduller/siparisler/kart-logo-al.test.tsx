import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { LogoSeciciAramaCevabi } from '#paylasilan/sozlesme/malzemeler.ts';
import type { MalzemeSecenegi } from '#paylasilan/sozlesme/siparisler.ts';
import { BildirimSaglayici, malzemeLogoParcalariniKur } from '../../ortak/arayuz/index.ts';
import { MALZEME_LOGO_PARCALARI } from '../malzemeler/disari.ts';
import { KartArama } from './KartArama.tsx';
import { KART_ONAY_IPUCU, type SecilenKart } from './MalzemeSecici.tsx';

// 4515 D5b (madde 7, 2 a): sipariş kaleminin kart araması Logo'ya da bakar; Al kartı taslak açar ve onay bekleyen kart kaleme seçilir
// ("Kart onay bekliyor"). Veriler uydurmadır (ORN-).
const LOGO = { durum: 'tamam', ileti: null, kartlar: [{ logoKayitNo: 40, kod: 'ORN-LG-1040', ad: 'ORN mil 40', birimSeti: 'ADET', kartTuru: '13', aktif: true, durum: 'yeni', koduUyar: true, tmi: null }] } satisfies LogoSeciciAramaCevabi;
const secenek = (no: number, kod: string, onayBekliyor: boolean): MalzemeSecenegi => ({
  no, kod, ad: `ORN ${kod}`, tur: 'mamul', birim: 'adet', aciklamalar: [], yerlilikOrani: null, revizyon: null, onayBekliyor,
});
const json = (kod: number, govde: unknown) => new Response(JSON.stringify(govde), { status: kod });

function kur(islemler: string[]) {
  let alindi = false;
  const istekler: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, s?: RequestInit) => {
    const yol = adres.replace('/api', '');
    istekler.push(`${s?.method ?? 'GET'} ${yol}`);
    if (yol === '/oturum') return json(200, { kullanici: { id: 3, ad: 'ORN', islemler } });
    if (yol.startsWith('/malzeme-secici-logo?')) return json(200, LOGO);
    if (yol === '/logo-gecisi/malzeme-ekle') return json(200, { eklenen: 1 });
    if (yol === '/malzeme-logo-durumu') return json(200, { kartlar: [], karsiliklar: [], kartTuruSecenekleri: [], karsilikYazabilir: false });
    if (yol === '/malzeme-birimleri') return json(200, { birimler: [{ kod: 'adet', aktif: true }] });
    if (s?.method === 'POST' && yol.endsWith('/al')) { alindi = true; return json(200, { id: 'k40', stok_kodu: 'MM-ORN-00040', eslendi: false }); }
    // Alınan kartın CORE kodu Logo kodundan farklı; Logo kodu eski kod olarak aranır ve kart onay bekler.
    if (yol.startsWith('/siparisler/malzeme-secenekleri')) {
      return json(200, { satirlar: alindi && yol.includes('ORN-LG-1040') ? [secenek(77, 'MM-ORN-00040', true)] : [secenek(5, 'MM-ORN-00005', false)], toplam: 1, sayfa: 1, sayfaBoyu: 50 });
    }
    return json(404, { kod: 'BULUNAMADI', mesaj: 'yok' });
  }));
  return istekler;
}
function Deneme({ secildi }: { secildi: (k: SecilenKart | null) => void }) {
  const [deger, degerYaz] = useState<SecilenKart | null>(null);
  return <KartArama etiket="Kart" deger={deger} degistir={(k) => { degerYaz(k); secildi(k); }} ilerle={() => undefined} />;
}
function ciz(secildi: (k: SecilenKart | null) => void = () => undefined) {
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><BildirimSaglayici><Deneme secildi={secildi} /></BildirimSaglayici></QueryClientProvider>);
}
beforeAll(() => { malzemeLogoParcalariniKur(MALZEME_LOGO_PARCALARI); });
afterAll(() => { malzemeLogoParcalariniKur(null); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('4515 D5b sipariş kart araması Logo + Al', () => {
  it('yazınca Logo bölümü gelir; Al taslak açar ve onay bekleyen kart kaleme seçilir, ipucu uyarır', async () => {
    const istekler = kur(['siparisler.yaz', 'malzemeler.yaz']);
    const secildi = vi.fn();
    ciz(secildi);
    fireEvent.change(screen.getByRole('combobox', { name: /Kart/ }), { target: { value: 'mil' } });
    const logo = await screen.findByRole('region', { name: "Logo'da" }, { timeout: 3000 });
    fireEvent.click(await within(logo).findByRole('button', { name: "ORN-LG-1040 CORE'a al" }, { timeout: 3000 }));
    expect(await screen.findByRole('dialog', { name: "Logo'dan al" })).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/^CORE türü/), { target: { value: 'mamul' } });
    const pencere = screen.getByRole('dialog');
    await within(pencere).findByRole('option', { name: /adet/ });
    fireEvent.change(within(pencere).getByLabelText(/^Birim/), { target: { value: 'adet' } });
    fireEvent.click(screen.getByRole('button', { name: 'Taslak aç' }));
    await waitFor(() => { expect(secildi).toHaveBeenLastCalledWith(expect.objectContaining({ no: 77, kod: 'MM-ORN-00040', onayBekliyor: true })); });
    expect(istekler.some((i) => i.startsWith('POST') && i.endsWith('/al'))).toBe(true);
    expect(await screen.findByText(KART_ONAY_IPUCU)).toBeTruthy();
  });

  it('5044 T18: ok tuşu listenin sonunda "CORE\'a al"a geçer ve liste açık kalır; Escape kutuya döner', async () => {
    kur(['siparisler.yaz', 'malzemeler.yaz']);
    ciz();
    const kutu = screen.getByRole('combobox', { name: /Kart/ });
    act(() => { kutu.focus(); });
    fireEvent.change(kutu, { target: { value: 'mil' } });
    const al = await screen.findByRole('button', { name: "ORN-LG-1040 CORE'a al" }, { timeout: 3000 });
    await screen.findByRole('option', { name: /MM-ORN-00005/ });
    fireEvent.keyDown(kutu, { key: 'ArrowDown' });
    fireEvent.keyDown(kutu, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(al);
    expect(al.isConnected).toBe(true);
    fireEvent.keyDown(al, { key: 'Escape' });
    expect(document.activeElement).toBe(kutu);
    expect(screen.queryByRole('region', { name: "Logo'da" })).toBeNull();
  });

  it('malzeme yazamayan Logo kartını görür ama alamaz; CORE kartı seçilir', async () => {
    kur(['siparisler.yaz']);
    ciz();
    fireEvent.change(screen.getByRole('combobox', { name: /Kart/ }), { target: { value: 'mil' } });
    const logo = await screen.findByRole('region', { name: "Logo'da" }, { timeout: 3000 });
    expect(await within(logo).findByText('ORN mil 40', {}, { timeout: 3000 })).toBeTruthy();
    expect(within(logo).queryByRole('button', { name: /CORE'a al/ })).toBeNull();
    expect(await screen.findByRole('option', { name: /MM-ORN-00005/ })).toBeTruthy();
  });

  it('onay bekleyen kart aramada "Kart onay bekliyor" ekiyle görünür', async () => {
    vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
      const yol = adres.replace('/api', '');
      if (yol === '/oturum') return json(200, { kullanici: { id: 3, ad: 'ORN', islemler: ['siparisler.yaz'] } });
      if (yol.startsWith('/malzeme-secici-logo?')) return json(200, { durum: 'tamam', ileti: null, kartlar: [] });
      if (yol.startsWith('/siparisler/malzeme-secenekleri')) return json(200, { satirlar: [secenek(77, 'MM-ORN-00040', true)], toplam: 0, sayfa: 1, sayfaBoyu: 50 });
      return json(404, { kod: 'BULUNAMADI', mesaj: 'yok' });
    }));
    ciz();
    fireEvent.change(screen.getByRole('combobox', { name: /Kart/ }), { target: { value: 'mil' } });
    expect((await screen.findByRole('option', { name: /MM-ORN-00040/ })).textContent).toMatch(/Kart onay bekliyor/);
  });
});
