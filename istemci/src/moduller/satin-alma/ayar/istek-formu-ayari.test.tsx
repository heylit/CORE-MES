import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { TeklifIstekFormuCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import { IstekFormuAyari } from './IstekFormuAyari.tsx';

const FORM: TeklifIstekFormuCevabi = {
  icerik: { baslik: 'TEKLİF İSTEME FORMU', giris: 'Sayın {YETKILI},', istenenler: ['Birim fiyat', 'Termin'], kapanis: 'Son tarih {SON_TARIH}.', imza1: 'Satın alma', imza2: '', alt: '' },
  surum: 3, kurum: { unvan: 'ORN- Atölye', adres: '', telefon: '', eposta: '', vergi: '' },
};
const LOGO = 'data:image/png;base64,iVBORw0KGgo=';
const logoCevabi = (logo: string | null) => new Response(JSON.stringify({ logo }), { status: 200 });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('3442-4 Sistem Ayarları > Formlar > Teklif isteme formu', () => {
  it('metin değişince ön izleme değişir; kaydet sürümle ve maddeler satır satır gider', async () => {
    const gonderilen: unknown[] = [];
    vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => {
      if (ayar?.method === 'POST') { gonderilen.push(JSON.parse(String(ayar.body))); return new Response(JSON.stringify({ ...FORM, surum: 4 }), { status: 200 }); }
      if (adres === '/api/kurum-logosu') return logoCevabi(null);
      expect(adres).toBe('/api/satin-alma-teklif-istek-formu');
      return new Response(JSON.stringify(FORM), { status: 200 });
    }));
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><BildirimSaglayici><IstekFormuAyari /></BildirimSaglayici></QueryClientProvider>);
    const baslik = await screen.findByLabelText('Başlık');
    const kagit = screen.getByLabelText('Formun ön izlemesi');
    expect(kagit.querySelectorAll('.ekf-kutu')[1]?.querySelector('.ekf-b')?.textContent).toBe('ORN- Atölye');
    expect(kagit.textContent).toContain('Sayın ORN- Yetkili,');
    expect((screen.getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(baslik, { target: { value: 'ORN- FİYAT İSTEĞİ' } });
    fireEvent.change(screen.getByLabelText(/Teklifte istenen bilgiler/), { target: { value: 'Birim fiyat\n\n  Garanti  ' } });
    await waitFor(() => expect(kagit.querySelector('.ekf-baslik')?.textContent).toBe('ORN- FİYAT İSTEĞİ'));
    expect([...kagit.querySelectorAll('.ekf-bilgi th')].map((x) => x.textContent).slice(5, 7)).toEqual(['Birim fiyat', 'Garanti']);
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(gonderilen).toHaveLength(1));
    expect(gonderilen[0]).toMatchObject({ surum: 3, icerik: { baslik: 'ORN- FİYAT İSTEĞİ', istenenler: ['Birim fiyat', 'Garanti'] } });
  });
  it('kaydet 409 dönünce ileti gösterilir, taslak bırakılır ve güncel metin yeniden okunur', async () => {
    let okuma = 0;
    vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => {
      if (ayar?.method === 'POST') return new Response(JSON.stringify({ hata: 'surum' }), { status: 409 });
      if (adres === '/api/kurum-logosu') return logoCevabi(null);
      okuma += 1;
      return new Response(JSON.stringify(okuma === 1 ? FORM : { ...FORM, surum: 5, icerik: { ...FORM.icerik, baslik: 'ORN- GÜNCEL BAŞLIK' } }), { status: 200 });
    }));
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><BildirimSaglayici><IstekFormuAyari /></BildirimSaglayici></QueryClientProvider>);
    fireEvent.change(await screen.findByLabelText('Başlık'), { target: { value: 'ORN- BENİM DEĞİŞİKLİĞİM' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Form bu arada değişti');
    await waitFor(() => expect(okuma).toBe(2));
    await waitFor(() => expect((screen.getByLabelText('Başlık') as HTMLInputElement).value).toBe('ORN- GÜNCEL BAŞLIK'));
    expect((screen.getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement).disabled).toBe(true);
  });
  it('3467: kurum logosu yüklüyse kağıdın sol üstünde basılır; yoksa ön izlemede yükleme yeri yazılır (kağıda basılmaz)', async () => {
    let logo: string | null = LOGO;
    vi.stubGlobal('fetch', vi.fn(async (adres: string) => (adres === '/api/kurum-logosu' ? logoCevabi(logo) : new Response(JSON.stringify(FORM), { status: 200 }))));
    const ciz = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><BildirimSaglayici><IstekFormuAyari /></BildirimSaglayici></QueryClientProvider>);
    ciz();
    await screen.findByLabelText('Başlık');
    const kagit = () => screen.getByLabelText('Formun ön izlemesi');
    await waitFor(() => expect(kagit().querySelector('.ekf-logo img')?.getAttribute('src')).toBe(LOGO));
    expect(screen.queryByText(/Kurum logosu yüklü değil/)).toBeNull();
    cleanup();
    logo = null;
    ciz();
    expect(await screen.findByText(/Kurum logosu yüklü değil/)).toBeTruthy();
    expect(kagit().querySelector('img')).toBeNull();
    expect(kagit().textContent).not.toContain('Kurum logosu');
  });
  it('4418 D5: bant alanları ve genel şartlar ön izlemeye basılır, teklifTalebi olarak kaydedilir; sipariş emri bölümü olduğu gibi gider', async () => {
    const gonderilen: unknown[] = [];
    const siparisEmri = { dokNo: 'ORN-SE', revTarihi: '', revNo: '', gizlilik: '', uyari: '', teslimYeri: '', kdvOrani: '', sartname: '', genelSartlar: [] };
    const form = { ...FORM, icerik: { ...FORM.icerik, siparisEmri } };
    vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => {
      if (ayar?.method === 'POST') { gonderilen.push(JSON.parse(String(ayar.body))); return new Response(JSON.stringify({ ...form, surum: 4 }), { status: 200 }); }
      if (adres === '/api/kurum-logosu') return logoCevabi(null);
      return new Response(JSON.stringify(form), { status: 200 });
    }));
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><BildirimSaglayici><IstekFormuAyari /></BildirimSaglayici></QueryClientProvider>);
    fireEvent.change(await screen.findByLabelText('Doküman no'), { target: { value: 'ORN-FR-01' } });
    fireEvent.change(screen.getByLabelText(/Genel şartlar/), { target: { value: 'ORN- şart 1\n\nORN- şart 2' } });
    const kagit = screen.getByLabelText('Formun ön izlemesi');
    await waitFor(() => expect(kagit.querySelector('.ekf-bant td.ekf-dg')?.textContent).toBe('ORN-FR-01'));
    expect([...kagit.querySelectorAll('.ekf-sart li')].map((x) => x.textContent)).toEqual(['ORN- şart 1', 'ORN- şart 2']);
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(gonderilen).toHaveLength(1));
    expect(gonderilen[0]).toMatchObject({ icerik: { teklifTalebi: { dokNo: 'ORN-FR-01', genelSartlar: ['ORN- şart 1', 'ORN- şart 2'] }, siparisEmri } });
  });
});
