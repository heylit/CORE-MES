import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import type { LogoSeciciAramaCevabi } from '#paylasilan/sozlesme/malzemeler.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { MalzemeSecici } from './MalzemeSecici.tsx';
import { useState } from 'react';
import { malzemeLogoParcalariniKur } from '../../ortak/arayuz/index.ts';
import { MALZEME_LOGO_PARCALARI } from '../malzemeler/disari.ts';
function Alan() { const [d, dYaz] = useState(''); return <MalzemeSecici etiket="Malzeme" deger={d} degistir={dYaz} />; }

// 4463 (kart B + a): Stok malzeme seçicisi Logo'da da kendiliğinden bakar; CORE'a almak yalnız malzemeler.yaz. Veriler uydurmadır (ORN-).
const LOGO = { durum: 'tamam', ileti: null, kartlar: [{ logoKayitNo: 40, kod: 'ORN-LG-1040', ad: 'ORN rulman 40', birimSeti: 'ADET', kartTuru: '13', aktif: true, durum: 'yeni', koduUyar: true, tmi: null }] } satisfies LogoSeciciAramaCevabi;
const json = (kod: number, govde: unknown) => new Response(JSON.stringify(govde), { status: kod });

function kur(islemler: string[], ekran: ReactNode) {
  vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
    const yol = adres.replace('/api', '');
    if (yol === '/oturum') return json(200, { kullanici: { id: 3, ad: 'ORN', islemler } });
    if (yol.startsWith('/malzeme-secici-logo?')) return json(200, LOGO);
    if (yol === '/logo-gecisi/malzeme-ekle') return json(200, { eklenen: 1 });
    if (yol === '/malzeme-logo-durumu') return json(200, { kartlar: [], karsiliklar: [], kartTuruSecenekleri: [], karsilikYazabilir: false });
    if (yol === '/malzeme-birimleri') return json(200, { birimler: [{ kod: 'adet', aktif: true }] });
    if (yol.startsWith('/stok/ara')) return json(200, { sonuclar: [] });
    return json(404, { kod: 'BULUNAMADI', mesaj: 'yok' });
  }));
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><BildirimSaglayici>{ekran}</BildirimSaglayici></QueryClientProvider>);
}
beforeAll(() => { malzemeLogoParcalariniKur(MALZEME_LOGO_PARCALARI); });
afterAll(() => { malzemeLogoParcalariniKur(null); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('4463 Stok malzeme seçicisi Logo bölümü', () => {
  it('yazınca Logo bölümü gelir; malzeme yazabilen CORE\'a al ile alma penceresini açar', async () => {
    kur(['malzemeler.yaz'], <Alan />);
    fireEvent.change(screen.getByRole('combobox', { name: /^Malzeme/ }), { target: { value: 'rulman' } });
    const logo = await screen.findByRole('region', { name: "Logo'da" }, { timeout: 3000 });
    fireEvent.click(await within(logo).findByRole('button', { name: "ORN-LG-1040 CORE'a al" }, { timeout: 3000 }));
    expect(await screen.findByRole('dialog', { name: "Logo'dan al" })).toBeTruthy();
  });

  it('malzeme yazamayan görür ama alamaz', async () => {
    kur([], <Alan />);
    fireEvent.change(screen.getByRole('combobox', { name: /^Malzeme/ }), { target: { value: 'rulman' } });
    const logo = await screen.findByRole('region', { name: "Logo'da" }, { timeout: 3000 });
    expect(await within(logo).findByText('ORN rulman 40', {}, { timeout: 3000 })).toBeTruthy();
    expect(within(logo).queryByRole('button', { name: /CORE'a al/ })).toBeNull();
  });
});
