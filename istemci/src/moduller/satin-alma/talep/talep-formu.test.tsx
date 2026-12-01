import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { AcikEmirlerCevabi, MalzemeSecenekleriCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import { TalepAc } from './TalepAc.tsx';

// 4088: Yeni talep formu ortak form düzeninde: üç bölüm, zorunlu işareti, alanın altında hata ve eylem çubuğunda özet.
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const KARTLAR = { malzemeler: [{ no: 7, kod: 'ORN-MLZ-0007', ad: 'ORN rulman', birim: 'adet', kategori: null, katalogId: null }] } satisfies MalzemeSecenekleriCevabi;
const EMIRLER = { emirler: [{ id: 31, emirNo: 'ORN-UE-0031', parcaNo: 'ORN-P-31', parcaAd: 'ORN parça' }] } satisfies AcikEmirlerCevabi;

function kur() {
  const gonderilen: unknown[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, istek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    if (yol.startsWith('/satin-alma-malzeme-secenekleri?')) return json(200, KARTLAR);
    if (yol === '/satin-alma-acik-emirler') return json(200, EMIRLER);
    if (yol === '/satin-alma-talepleri/hizli-ac') { gonderilen.push(JSON.parse(String(istek?.body))); return json(409, { kod: 'CAKISMA', mesaj: 'ORN sunucu reddetti.' }); }
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  render(
    <MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <BildirimSaglayici><TalepAc /></BildirimSaglayici>
    </QueryClientProvider></MemoryRouter>,
  );
  return gonderilen;
}
const bolum = (ad: string) => screen.getAllByRole('region', { name: ad }).find((b) => b.tagName === 'SECTION')!;
const miktar = () => screen.getByLabelText(/^Miktar/) as HTMLInputElement;

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('4088 Yeni talep formu düzeni', () => {
  it('üç bölüm sırayla gelir; talep açıklaması Talep bilgisi bölümünde, kalemlerin üstündedir', () => {
    kur();
    const bolumler = screen.getAllByRole('region').filter((b) => b.tagName === 'SECTION').map((b) => b.getAttribute('aria-label'));
    expect(bolumler).toEqual(['Talep bilgisi', 'Kalemler', 'Çizim']);
    expect(within(bolum('Talep bilgisi')).getByLabelText('Açıklama')).toBeTruthy();
    expect(within(bolum('Talep bilgisi')).getByLabelText('İstenen tarih')).toBeTruthy();
    expect(within(bolum('Talep bilgisi')).getByLabelText('Üretim emri')).toBeTruthy();
    expect(within(bolum('Kalemler')).getByRole('button', { name: 'Tümüne uygula' })).toBeTruthy();
  });

  it('zorunlu alanlar işaretlidir: talep türü, malzeme ve miktar sütunu; formun başında tek not', () => {
    kur();
    expect(screen.getAllByText('zorunlu alan')).toHaveLength(1);
    const basliklar = within(bolum('Kalemler')).getAllByRole('columnheader').filter((h) => h.querySelector('.tc-alan-zorunlu') !== null).map((h) => h.textContent?.replace('*', '').trim());
    expect(basliklar).toEqual(['Malzeme', 'Miktar']);
    expect(within(bolum('Talep bilgisi')).getByText(/Talep türü/).querySelector('.tc-alan-zorunlu')).not.toBeNull();
  });

  it('kalemin üretim emri ana satırdadır; açıklaması Ayrıntı açılınca etiketiyle görünür', () => {
    kur();
    const satir = miktar().closest('tr')!;
    expect(within(satir).getByLabelText('Kalemin üretim emri')).toBeTruthy();
    expect(screen.queryByLabelText('Kalem açıklaması')).toBeNull();
    fireEvent.click(within(satir).getByRole('button', { name: 'Ayrıntı' }));
    expect(screen.getByLabelText('Kalem açıklaması')).toBeTruthy();
  });

  it('eksik kalem: hata alanın altında yazar, kutu hatalı işaretlenir, özet alana götürür; gönderilmez', async () => {
    const gonderilen = kur();
    expect(miktar().getAttribute('aria-invalid')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Talebi gönder' }));
    const ozet = await screen.findByRole('alert');
    expect(ozet.textContent).toContain('Gönderilmedi: 2 alanı düzeltin.');
    expect(miktar().getAttribute('aria-invalid')).toBe('true');
    expect(within(miktar().closest('td')!).getByText('Miktarı girin.')).toBeTruthy();
    fireEvent.click(within(ozet).getByRole('link', { name: 'Kalem 1: miktarı girin.' }));
    expect(document.activeElement).toBe(miktar());
    expect(gonderilen).toHaveLength(0);
  });

  it('eksik düzelince özetteki madde düşer', async () => {
    kur();
    fireEvent.click(screen.getByRole('button', { name: 'Talebi gönder' }));
    await screen.findByRole('alert');
    fireEvent.change(miktar(), { target: { value: '3' } });
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Gönderilmedi: bir alanı düzeltin.'));
    expect(miktar().getAttribute('aria-invalid')).toBeNull();
  });

  it('sunucu hatası eylem çubuğunda yazar', async () => {
    const gonderilen = kur();
    fireEvent.click(screen.getByRole('button', { name: 'Adıyla yazın' }));
    fireEvent.change(screen.getByLabelText(/Kalem adı/), { target: { value: 'ORN serbest' } });
    fireEvent.change(screen.getByLabelText(/Birim/), { target: { value: 'adet' } });
    fireEvent.change(miktar(), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Talebi gönder' }));
    await waitFor(() => expect(gonderilen).toHaveLength(1));
    const ozet = await screen.findByRole('alert');
    expect(ozet.textContent).toContain('ORN sunucu reddetti.');
    expect(ozet.closest('.tc-feylem')).not.toBeNull();
  });
});
