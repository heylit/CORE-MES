import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import { anahtarlar } from '../../../ortak/veri/anahtarlar.ts';
import { sahteHesap } from '../../../ortak/veri/gorunum-test-ortak.ts';
import { tabloTercihleriniSifirla } from '../../../ortak/veri/tablo-tercihi.ts';
import { DisOperasyonlar } from '../dis-operasyon/DisOperasyonlar.tsx';
import { KgFiyatlari } from '../kg-fiyat/KgFiyatlari.tsx';
import { DEFAULT_SETTINGS } from '../merkez/constants.ts';
import { S, bump } from '../merkez/store.ts';
import { OnayliListe } from '../tedarikciler/OnayliListe.tsx';
import { ORNEK_LISTE } from '../tedarikciler/ornek.ts';
import { Malzemeler } from './Malzemeler.tsx';
import { Siparisler } from './Siparisler.tsx';
import { Tedarikciler } from './Tedarikciler.tsx';
import { Teklifler } from './Teklifler.tsx';

// Kişi uydurmadır; listeler kayıtsızdır, görünüm kaydetmek için kayıt gerekmez.
const KISI = { id: 9, ad: 'ORN Alıcı', islemler: ['satin-alma.oku', 'satin-alma.yaz'] };
const CEVAPLAR: Record<string, unknown> = {
  '/oturum': { kullanici: KISI }, '/satin-alma-onayli-liste': ORNEK_LISTE, '/satin-alma-dis-operasyonlar': { hazir: true, operasyonlar: [], partiOperasyonlari: [] },
  '/satin-alma-fason-sureleri': { sureler: [], terminUyumu: [] }, '/satin-alma-kg-fiyatlari': { fiyatlar: [], fiyatsizKaliteler: [], stokDegeri: null },
};
const ac = (ekran: ReactNode, oturum: typeof KISI | null = KISI) => {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  istemci.setQueryData(anahtarlar.oturum, oturum);
  render(<QueryClientProvider client={istemci}><MemoryRouter><BildirimSaglayici>{ekran}</BildirimSaglayici></MemoryRouter></QueryClientProvider>);
};
beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
    const govde = CEVAPLAR[adres.replace('/api', '').split('?')[0]!];
    return new Response(JSON.stringify(govde ?? { kod: 'YOK', mesaj: adres }), { status: govde ? 200 : 404, headers: { 'content-type': 'application/json' } });
  }));
  // Görünüm hesaba yazılır (5240).
  sahteHesap().kur(fetch);
  S.requests = {}; S.materials = {}; S.suppliers = {}; S.settings = { ...DEFAULT_SETTINGS };
  bump();
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); tabloTercihleriniSifirla(); });

const serit = () => screen.queryByRole('group', { name: 'Kayıtlı görünümler' });

describe('5288: kayıtlı görünümü olmayan kişi satın alma listesinde ilk görünümünü kaydeder', () => {
  it.each([
    ['Malzemeler', <Malzemeler />], ['Tedarikçiler', <Tedarikciler />], ['Onaylı liste', <OnayliListe />], ['Dış operasyonlar', <DisOperasyonlar />], ['Kg fiyatları', <KgFiyatlari />],
    ['Siparişler', <Siparisler />], ['Teklifler', <Teklifler />],
  ])('%s', async (_ad, ekran) => {
    ac(ekran);
    const menu = await screen.findByRole('group', { name: 'Tablo seçenekleri' });
    expect(serit(), 'kayıt yokken şerit yer tutmaz').toBeNull();
    fireEvent.click(within(menu).getByRole('button', { name: 'Görünümü kaydet' }));
    fireEvent.click(within(serit()!).getByRole('button', { name: 'Görünümü kaydet' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Görünüm adı' }), { target: { value: 'ORN görünüm' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    expect((await within(serit()!).findByRole('button', { name: 'ORN görünüm' })).getAttribute('aria-pressed')).toBe('true');
  });

  it('kaydedilen görünüm listeye yeniden girilince kendiliğinden görünür, öteki listede çıkmaz', async () => {
    ac(<Malzemeler />);
    fireEvent.click(within(await screen.findByRole('group', { name: 'Tablo seçenekleri' })).getByRole('button', { name: 'Görünümü kaydet' }));
    fireEvent.click(within(serit()!).getByRole('button', { name: 'Görünümü kaydet' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Görünüm adı' }), { target: { value: 'ORN görünüm' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    cleanup();
    ac(<Malzemeler />);
    expect(within(await screen.findByRole('group', { name: 'Kayıtlı görünümler' })).getByRole('button', { name: 'ORN görünüm' })).toBeTruthy();
    cleanup();
    ac(<Tedarikciler />);
    await screen.findByRole('group', { name: 'Tablo seçenekleri' });
    expect(serit()).toBeNull();
  });

  it('oturum bilinmezken kaydetme sunulmaz: kaydın sahibi olmaz', () => {
    ac(<Malzemeler />, null);
    expect(screen.queryByRole('button', { name: 'Görünümü kaydet' })).toBeNull();
  });
});
