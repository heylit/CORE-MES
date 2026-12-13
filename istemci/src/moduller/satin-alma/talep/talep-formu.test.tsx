import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { AcikEmirlerCevabi, MalzemeSecenekleriCevabi, Talebim } from '#paylasilan/sozlesme/satin-alma.ts';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import { TalepAc } from './TalepAc.tsx';

// 4088, 4439: Yeni talep formu tek çerçevede üç kısım (talep bilgisi, kalemler, çizim), zorunlu işareti, alanın altında hata ve eylem çubuğunda özet.
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const KARTLAR = { malzemeler: [{ no: 7, kod: 'ORN-MLZ-0007', ad: 'ORN rulman', birim: 'adet', kategori: null, katalogId: null }] } satisfies MalzemeSecenekleriCevabi;
const EMIRLER = { emirler: [{ id: 31, emirNo: 'ORN-UE-0031', parcaNo: 'ORN-P-31', parcaAd: 'ORN parça' }] } satisfies AcikEmirlerCevabi;

const TALEP = {
  id: '00000000-0000-4000-8000-000000000001', no: 'ORN-ST-001', baslik: 'ORN talep', durum: 'taslak', ihtiyacTarihi: null, olusturma: '2026-12-01T08:00:00Z',
  uretimEmriNo: null, kaynak: 'elle', surum: 1, duzenlenebilir: true,
  kalemler: [{ id: '00000000-0000-4000-8000-0000000000a1', ad: 'ORN rulman', miktar: '3', birim: 'adet', kartBekliyor: false, uygulanan: null, fasonAdim: null, aciklama: 'ORN 6 m boy' }],
} as unknown as Talebim;

function kur({ basarili = false, duzenlenen = null as Talebim | null } = {}) {
  const gonderilen: unknown[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, istek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    if (yol.startsWith('/satin-alma-malzeme-secenekleri?')) return json(200, KARTLAR);
    if (yol === '/satin-alma-acik-emirler') return json(200, EMIRLER);
    if (yol.startsWith('/satin-alma-cizim') || yol.startsWith('/cizim')) return json(200, { cizimler: [] });
    if (yol === '/satin-alma-talepleri/hizli-ac' && basarili) { gonderilen.push(JSON.parse(String(istek?.body))); return json(200, TALEP); }
    if (yol === '/satin-alma-talepleri/hizli-ac') { gonderilen.push(JSON.parse(String(istek?.body))); return json(409, { kod: 'CAKISMA', mesaj: 'ORN sunucu reddetti.' }); }
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  render(
    <MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <BildirimSaglayici><TalepAc duzenlenen={duzenlenen} /></BildirimSaglayici>
    </QueryClientProvider></MemoryRouter>,
  );
  return gonderilen;
}
const bolum = (ad: string) => screen.getAllByRole('region', { name: ad }).find((b) => b.tagName === 'SECTION')!;
const miktar = () => screen.getByLabelText(/^Miktar/) as HTMLInputElement;

// 4439: "Adıyla yazın" kart arama listesinin altındadır; liste kalemin arama kutusuna odaklanınca açılır.
const adiylaYaz = () => {
  fireEvent.focus(screen.getAllByRole('combobox', { name: /^(Malzeme|Hizmet)$/ }).at(-1)!);
  fireEvent.click(screen.getByRole('button', { name: 'Adıyla yazın' }));
};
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
    const basliklar = [...bolum('Kalemler').querySelectorAll('.tc-kt-baslik > .tc-kt-hucre')].filter((h) => h.querySelector('.tc-alan-zorunlu') !== null).map((h) => h.textContent?.replace('*', '').trim());
    expect(basliklar).toEqual(['Malzeme', 'Miktar']);
    expect(within(bolum('Talep bilgisi')).getByText(/Talep türü/).querySelector('.tc-alan-zorunlu')).not.toBeNull();
  });

  it('kalemin üretim emri ana satırdadır; açıklaması Ayrıntı açılınca etiketiyle görünür', () => {
    kur();
    const satir = miktar().closest('li')!;
    expect(within(satir).getByLabelText('Kalemin üretim emri')).toBeTruthy();
    expect(screen.queryByLabelText('Kalem açıklaması')).toBeNull();
    fireEvent.click(within(satir).getByRole('button', { name: /^Kalem 1 ayrıntı/ }));
    expect(screen.getByLabelText('Kalem açıklaması')).toBeTruthy();
  });

  it('eksik kalem: hata alanın altında yazar, kutu hatalı işaretlenir, özet alana götürür; gönderilmez', async () => {
    const gonderilen = kur();
    expect(miktar().getAttribute('aria-invalid')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Talebi gönder' }));
    const ozet = await screen.findByRole('alert');
    expect(ozet.textContent).toContain('Gönderilmedi: 2 alanı düzeltin.');
    expect(miktar().getAttribute('aria-invalid')).toBe('true');
    expect(within(miktar().closest('.tc-kt-hucre')!).getByText('Miktarı girin.')).toBeTruthy();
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
    adiylaYaz();
    fireEvent.change(screen.getByLabelText(/Kalem adı/), { target: { value: 'ORN serbest' } });
    fireEvent.change(screen.getByLabelText(/Birim/), { target: { value: 'adet' } });
    fireEvent.change(miktar(), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Talebi gönder' }));
    await waitFor(() => expect(gonderilen).toHaveLength(1));
    const ozet = await screen.findByRole('alert');
    expect(ozet.textContent).toContain('ORN sunucu reddetti.');
    expect(ozet.closest('.tc-feylem')).toBeNull();
    expect(ozet.nextElementSibling?.classList.contains('tc-feylem')).toBe(true);
  });

  const serbestDoldur = (miktarDegeri: string) => {
    adiylaYaz();
    fireEvent.change(screen.getByLabelText(/Kalem adı/), { target: { value: 'ORN serbest' } });
    fireEvent.change(screen.getByLabelText(/Birim/), { target: { value: 'adet' } });
    fireEvent.change(miktar(), { target: { value: miktarDegeri } });
  };

  it('başarılı gönderimden sonra boş formda hata ve özet görünmez', async () => {
    const gonderilen = kur({ basarili: true });
    fireEvent.click(screen.getByRole('button', { name: 'Talebi gönder' }));
    await screen.findByRole('alert');
    serbestDoldur('2');
    fireEvent.click(screen.getByRole('button', { name: 'Talebi gönder' }));
    await waitFor(() => expect(gonderilen).toHaveLength(1));
    await waitFor(() => expect(miktar().value).toBe(''));
    expect(screen.queryByText(/Gönderilmedi/)).toBeNull();
    expect(miktar().getAttribute('aria-invalid')).toBeNull();
  });

  it('4439: ayrıntı kapalı gelir; açıklaması dolu kalemde düğme bunu söyler, açılınca açıklama görünür', () => {
    kur({ duzenlenen: TALEP });
    expect(screen.queryByLabelText('Kalem açıklaması')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^Kalem 1 ayrıntı: Açıklama yazılı/ }));
    expect((screen.getByLabelText('Kalem açıklaması') as HTMLInputElement).value).toBe('ORN 6 m boy');
  });

  it('kalem iletileri: serbest kalemde ad ve birim, hizmette hizmet, malzemede malzeme', async () => {
    kur();
    adiylaYaz();
    fireEvent.click(screen.getByRole('button', { name: 'Talebi gönder' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Kalem 1: adını ve birimini yazın.');
    cleanup();
    kur();
    fireEvent.click(screen.getByRole('button', { name: 'Hizmet' }));
    fireEvent.click(screen.getByRole('button', { name: 'Talebi gönder' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Kalem 1: hizmeti seçin ya da adıyla yazın.');
    cleanup();
    kur();
    fireEvent.click(screen.getByRole('button', { name: 'Talebi gönder' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Kalem 1: malzemeyi seçin ya da adıyla yazın.');
  });
});
