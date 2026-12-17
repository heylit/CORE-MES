import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { LogoSeciciAramaCevabi } from '#paylasilan/sozlesme/malzemeler.ts';
import { BildirimSaglayici, MalzemeSecici } from '../../ortak/arayuz/index.ts';
import { malzemeLogoParcalariniKur } from '../../ortak/arayuz/index.ts';
import { MALZEME_LOGO_PARCALARI } from './disari.ts';

// 4463: proses ve kalite formlarının ortak malzeme seçicisi Logo bölümünü listenin altında gösterir; alma penceresi katmanın dışındadır.
const LOGO = { durum: 'tamam', ileti: null, kartlar: [{ logoKayitNo: 40, kod: 'ORN-LG-1040', ad: 'ORN parça 40', birimSeti: 'ADET', kartTuru: '11', aktif: true, durum: 'yeni', koduUyar: true, tmi: null }] } satisfies LogoSeciciAramaCevabi;
const json = (kod: number, govde: unknown) => new Response(JSON.stringify(govde), { status: kod });
beforeAll(() => { malzemeLogoParcalariniKur(MALZEME_LOGO_PARCALARI); });
afterAll(() => { malzemeLogoParcalariniKur(null); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('4463 ortak MalzemeSecici Logo bölümü', () => {
  it('yazınca seçicinin altında Logo bölümü gelir; CORE\'a al alma penceresini açar', async () => {
    vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
      const yol = adres.replace('/api', '');
      if (yol === '/oturum') return json(200, { kullanici: { id: 3, ad: 'ORN', islemler: ['malzemeler.yaz'] } });
      if (yol.startsWith('/malzemeler/secim-ara')) return json(200, { sonuclar: [], dahaVar: false });
      if (yol.startsWith('/malzeme-secici-logo?')) return json(200, LOGO);
      if (yol === '/logo-gecisi/malzeme-ekle') return json(200, { eklenen: 1 });
      if (yol === '/malzeme-logo-durumu') return json(200, { kartlar: [], karsiliklar: [], kartTuruSecenekleri: [], karsilikYazabilir: false });
      if (yol === '/malzeme-birimleri') return json(200, { birimler: [{ kod: 'adet', aktif: true }] });
      return json(404, { kod: 'BULUNAMADI', mesaj: 'yok' });
    }));
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><BildirimSaglayici>
      <MalzemeSecici etiket="Parça" deger={null} sec={vi.fn()} />
    </BildirimSaglayici></QueryClientProvider>);
    fireEvent.click(screen.getByRole('button', { name: 'Parça' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Parça ara' }), { target: { value: 'parça' } });
    const logo = await screen.findByRole('region', { name: "Logo'da" }, { timeout: 3000 });
    fireEvent.click(await within(logo).findByRole('button', { name: "ORN-LG-1040 CORE'a al" }, { timeout: 3000 }));
    expect(await screen.findByRole('dialog', { name: "Logo'dan al" })).toBeTruthy();
  });
});
