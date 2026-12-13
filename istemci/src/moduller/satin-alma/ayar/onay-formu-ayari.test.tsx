import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { TeklifIstekFormuCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import { OnayFormuAyari } from './OnayFormuAyari.tsx';

const SIPARIS_EMRI = { dokNo: 'ORN-SE', revTarihi: '', revNo: '', gizlilik: 'ORN Hizmete özel', uyari: '', teslimYeri: '', kdvOrani: '', sartname: '', genelSartlar: [] };
const FORM: TeklifIstekFormuCevabi = {
  icerik: { baslik: 'TEKLİF İSTEME FORMU', giris: '', istenenler: [], kapanis: '', imza1: '', imza2: '', alt: '', siparisEmri: SIPARIS_EMRI },
  surum: 3, kurum: { unvan: 'ORN- Atölye', adres: '', telefon: '', eposta: '', vergi: '' },
};
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('4454 D3 Sistem Ayarları > Formlar > Sipariş emri: Onay formu kartı', () => {
  it('doküman no ve revizyon kırpılıp sürümle kaydedilir; şablonun öteki bölümleri (Sipariş emri) olduğu gibi gider', async () => {
    const gonderilen: unknown[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_adres: string, ayar?: RequestInit) => {
      if (ayar?.method === 'POST') { gonderilen.push(JSON.parse(String(ayar.body))); return new Response(JSON.stringify({ ...FORM, surum: 4 }), { status: 200 }); }
      return new Response(JSON.stringify(FORM), { status: 200 });
    }));
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><BildirimSaglayici><OnayFormuAyari /></BildirimSaglayici></QueryClientProvider>);
    const dok = await screen.findByLabelText('Onay formu doküman no');
    const kaydet = screen.getByRole('button', { name: 'Onay formunu kaydet' }) as HTMLButtonElement;
    expect(kaydet.disabled).toBe(true);
    fireEvent.change(dok, { target: { value: '  ORN-OF-01 ' } });
    fireEvent.change(screen.getByLabelText('Onay formu revizyon no'), { target: { value: '02' } });
    fireEvent.click(kaydet);
    await waitFor(() => expect(gonderilen).toHaveLength(1));
    expect(gonderilen[0]).toEqual({ surum: 3, icerik: { ...FORM.icerik, onayFormu: { dokNo: 'ORN-OF-01', revTarihi: '', revNo: '02' } } });
  });

  it('yalnız boşluk eklemek değişiklik sayılmaz; Kaydet kapalı kalır', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ ...FORM, icerik: { ...FORM.icerik, onayFormu: { dokNo: 'ORN-OF', revTarihi: '', revNo: '' } } }), { status: 200 })));
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><BildirimSaglayici><OnayFormuAyari /></BildirimSaglayici></QueryClientProvider>);
    const dok = await screen.findByLabelText('Onay formu doküman no');
    expect((dok as HTMLInputElement).value).toBe('ORN-OF');
    fireEvent.change(dok, { target: { value: 'ORN-OF  ' } });
    expect((screen.getByRole('button', { name: 'Onay formunu kaydet' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('409 (form bu arada değişti): taslak atılır, şablon yeniden okunur ve güncel değer görünür; ileti gösterilir', async () => {
    let okuma = 0;
    vi.stubGlobal('fetch', vi.fn(async (_adres: string, ayar?: RequestInit) => {
      if (ayar?.method === 'POST') return new Response(JSON.stringify({ kod: 'CAKISMA', mesaj: 'ORN sürüm eski.' }), { status: 409 });
      okuma += 1;
      const guncel = okuma === 1 ? FORM : { ...FORM, surum: 5, icerik: { ...FORM.icerik, onayFormu: { dokNo: 'ORN-OF-09', revTarihi: '', revNo: '07' } } };
      return new Response(JSON.stringify(guncel), { status: 200 });
    }));
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><BildirimSaglayici><OnayFormuAyari /></BildirimSaglayici></QueryClientProvider>);
    const dok = await screen.findByLabelText('Onay formu doküman no');
    fireEvent.change(dok, { target: { value: 'ORN-OF-01' } });
    fireEvent.click(screen.getByRole('button', { name: 'Onay formunu kaydet' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Form bu arada değişti; güncel metin yüklendi, değişikliğinizi yeniden yapın.');
    await waitFor(() => expect((screen.getByLabelText('Onay formu doküman no') as HTMLInputElement).value).toBe('ORN-OF-09'));
    expect(okuma).toBe(2);
    expect((screen.getByLabelText('Onay formu revizyon no') as HTMLInputElement).value).toBe('07');
    expect((screen.getByRole('button', { name: 'Onay formunu kaydet' }) as HTMLButtonElement).disabled).toBe(true);
  });
});
