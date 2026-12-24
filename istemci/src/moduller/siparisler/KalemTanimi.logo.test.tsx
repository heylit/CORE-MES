import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import type { LogoSeciciAramaCevabi } from '#paylasilan/sozlesme/malzemeler.ts';
import type { MalzemeSecenegi } from '#paylasilan/sozlesme/siparisler.ts';
import { BildirimSaglayici, malzemeLogoParcalariniKur } from '../../ortak/arayuz/index.ts';
import { MALZEME_LOGO_PARCALARI } from '../malzemeler/disari.ts';
import { KalemTanimi } from './KalemTanimi.tsx';
import type { SecilenKart } from './MalzemeSecici.tsx';

// 4555 (kullanıcı 17.12 05:40Z): teklif kaleminin tanımında yalnız CORE'da aranıyordu; sipariş kalemindeki gibi Logo'da da bakılır,
// malzemeler.yaz olan "CORE'a al" ile kartı alır ve alınan kart kaleme seçilir. Veriler uydurmadır (ORN-).
const LOGO = { durum: 'tamam', ileti: null, kartlar: [{ logoKayitNo: 40, kod: 'ORN-LG-1040', ad: 'ORN rulman 40', birimSeti: 'ADET', kartTuru: '13', aktif: true, durum: 'yeni', koduUyar: true, tmi: null }] } satisfies LogoSeciciAramaCevabi;
const secenek = (no: number, kod: string, onayBekliyor: boolean): MalzemeSecenegi => ({
  no, kod, ad: `ORN ${kod}`, tur: 'mamul', birim: 'adet', aciklamalar: [], yerlilikOrani: null, revizyon: null, onayBekliyor,
});
const json = (kod: number, govde: unknown) => new Response(JSON.stringify(govde), { status: kod });

// alinca: Logo koduyla aranınca (alındıktan sonra) dönen CORE kartları.
function kur(islemler: string[], alinca: MalzemeSecenegi[] = []) {
  let alindi = false;
  vi.stubGlobal('fetch', vi.fn(async (adres: string, s?: RequestInit) => {
    const yol = adres.replace('/api', '');
    if (yol === '/oturum') return json(200, { kullanici: { id: 3, ad: 'ORN', islemler } });
    if (yol.startsWith('/malzeme-secici-logo?')) return json(200, LOGO);
    if (yol === '/logo-gecisi/malzeme-ekle') return json(200, { eklenen: 1 });
    if (yol === '/malzeme-logo-durumu') return json(200, { kartlar: [], karsiliklar: [], kartTuruSecenekleri: [], karsilikYazabilir: false });
    if (yol === '/malzeme-birimleri') return json(200, { birimler: [{ kod: 'adet', aktif: true }] });
    if (s?.method === 'POST' && yol.endsWith('/al')) { alindi = true; return json(200, { id: 'k40', stok_kodu: 'MM-ORN-00040', eslendi: false }); }
    if (yol.startsWith('/siparisler/malzeme-secenekleri')) {
      return json(200, { satirlar: alindi && yol.includes('ORN-LG-1040') ? alinca : [], toplam: 0, sayfa: 1, sayfaBoyu: 50 });
    }
    return json(404, { kod: 'BULUNAMADI', mesaj: 'yok' });
  }));
}
function Kutu({ secildi }: { secildi: (k: SecilenKart) => void }) {
  const [tanim, tanimYaz] = useState('');
  return <KalemTanimi etiket="Kalem tanımı" tanim={tanim} tanimYaz={tanimYaz} sec={secildi} kart={null} ilerle={() => undefined} />;
}
function ciz(secildi: (k: SecilenKart) => void = () => undefined) {
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><BildirimSaglayici><Kutu secildi={secildi} /></BildirimSaglayici></QueryClientProvider>);
}
async function al() {
  fireEvent.change(screen.getByLabelText(/Kalem tanımı/), { target: { value: 'rulman' } });
  const logo = await screen.findByRole('region', { name: "Logo'da" }, { timeout: 3000 });
  fireEvent.click(await within(logo).findByRole('button', { name: "ORN-LG-1040 CORE'a al" }, { timeout: 3000 }));
  const pencere = await screen.findByRole('dialog', { name: "Logo'dan al" });
  fireEvent.change(within(pencere).getByLabelText(/^CORE türü/), { target: { value: 'mamul' } });
  await within(pencere).findByRole('option', { name: /adet/ });
  fireEvent.change(within(pencere).getByLabelText(/^Birim/), { target: { value: 'adet' } });
  fireEvent.click(within(pencere).getByRole('button', { name: 'Taslak aç' }));
  await waitFor(() => { expect(screen.queryByRole('dialog', { name: "Logo'dan al" })).toBeNull(); });
}
beforeAll(() => { malzemeLogoParcalariniKur(MALZEME_LOGO_PARCALARI); });
afterAll(() => { malzemeLogoParcalariniKur(null); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('4555 teklif kalem tanımında Logo bölümü', () => {
  it('alınan kart aynı kodla CORE\'da bulunursa kaleme seçilir', async () => {
    kur(['malzemeler.yaz'], [secenek(40, 'ORN-LG-1040', true), secenek(41, 'MM-ORN-00041', true)]);
    const secildi = vi.fn();
    ciz(secildi);
    await al();
    await waitFor(() => { expect(secildi).toHaveBeenLastCalledWith(expect.objectContaining({ no: 40, kod: 'ORN-LG-1040' })); });
  });

  it('CORE kodu Logo kodundan farklıysa tek onay bekleyen kart seçilir', async () => {
    kur(['malzemeler.yaz'], [secenek(77, 'MM-ORN-00040', true), secenek(5, 'MM-ORN-00005', false)]);
    const secildi = vi.fn();
    ciz(secildi);
    await al();
    await waitFor(() => { expect(secildi).toHaveBeenLastCalledWith(expect.objectContaining({ no: 77, kod: 'MM-ORN-00040', onayBekliyor: true })); });
  });

  it('aynı kod yok ve iki onay bekleyen kart varsa seçim kullanıcıya kalır', async () => {
    kur(['malzemeler.yaz'], [secenek(77, 'MM-ORN-00040', true), secenek(78, 'MM-ORN-00041', true)]);
    const secildi = vi.fn();
    ciz(secildi);
    await al();
    await new Promise((r) => { setTimeout(r, 300); });
    expect(secildi).not.toHaveBeenCalled();
  });

  it('malzeme yazamayan Logo kartını görür ama alamaz; "seçmezseniz" notu kutunun altında', async () => {
    kur([]);
    ciz();
    fireEvent.change(screen.getByLabelText(/Kalem tanımı/), { target: { value: 'rulman' } });
    const logo = await screen.findByRole('region', { name: "Logo'da" }, { timeout: 3000 });
    expect(await within(logo).findByText('ORN rulman 40', {}, { timeout: 3000 })).toBeTruthy();
    expect(within(logo).queryByRole('button', { name: /CORE'a al/ })).toBeNull();
    expect(await screen.findByText(/Seçmezseniz yazdığınız tanımla kartsız kalem olur/)).toBeTruthy();
    expect(screen.queryByRole('listbox')?.textContent ?? '').not.toContain('Seçmezseniz');
  });
});
