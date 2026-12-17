import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { TeklifIstekFormuCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import { SartnameFormuAyari } from './SartnameFormuAyari.tsx';

const SIPARIS_EMRI = { dokNo: 'ORN-SE', revTarihi: '', revNo: '', gizlilik: 'ORN Hizmete özel', uyari: '', teslimYeri: '', kdvOrani: '', sartname: '', genelSartlar: [] };
const FORM: TeklifIstekFormuCevabi = {
  icerik: { baslik: 'TEKLİF İSTEME FORMU', giris: '', istenenler: [], kapanis: '', imza1: '', imza2: '', alt: '', siparisEmri: SIPARIS_EMRI },
  surum: 3, kurum: { unvan: 'ORN- Atölye', adres: '', telefon: '', eposta: '', vergi: '' },
};
const KAYITLI = { baslik: '', dokNo: 'ORN-SRT', revTarihi: '', revNo: '', bolum: '', metin: '1- ORN MADDE\nORN metin.' };

function sun(form: TeklifIstekFormuCevabi, gonderilen: unknown[] = []) {
  vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => {
    const yol = String(adres);
    if (yol.includes('/satin-alma-teklif-istek-formu')) {
      if (ayar?.method === 'POST') { gonderilen.push(JSON.parse(String(ayar.body))); return new Response(JSON.stringify({ ...form, surum: 4 }), { status: 200 }); }
      return new Response(JSON.stringify(form), { status: 200 });
    }
    if (yol.includes('/satin-alma-siparis-emri-sartnamesi')) return new Response(JSON.stringify({ dosya: null, form: null }), { status: 200 });
    if (yol.includes('/kurum-logosu')) return new Response(JSON.stringify({ logo: null }), { status: 200 });
    return new Response('', { status: 404 });
  }));
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><BildirimSaglayici><SartnameFormuAyari /></BildirimSaglayici></QueryClientProvider>);
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('4581 Sistem Ayarları > Formlar > Sipariş emri: Şartname bölümü', () => {
  it('metin boşken ön izleme yerine not; alanlar kırpılıp (satır sonu boşlukları ve CRLF dahil) sürümle sartnameFormu olarak kaydedilir; öteki bölümler olduğu gibi', async () => {
    const gonderilen: unknown[] = [];
    sun(FORM, gonderilen);
    const metin = await screen.findByLabelText('Şartname metni');
    expect(screen.getByText('Şartname metni boş; ön izleme metin yazılınca görünür.')).toBeTruthy();
    const kaydet = screen.getByRole('button', { name: 'Şartnameyi kaydet' }) as HTMLButtonElement;
    expect(kaydet.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Doküman no'), { target: { value: ' ORN-SRT-001 ' } });
    fireEvent.change(screen.getByLabelText('Bölüm'), { target: { value: 'ORN Bölüm' } });
    fireEvent.change(metin, { target: { value: '\r\n1- ORN MADDE  \r\nORN paragraf.   \r\n' } });
    expect(screen.queryByText('Şartname metni boş; ön izleme metin yazılınca görünür.')).toBeNull();
    fireEvent.click(kaydet);
    await waitFor(() => expect(gonderilen).toHaveLength(1));
    expect(gonderilen[0]).toEqual({ surum: 3, icerik: { ...FORM.icerik, sartnameFormu: { baslik: '', dokNo: 'ORN-SRT-001', revTarihi: '', revNo: '', bolum: 'ORN Bölüm', metin: '1- ORN MADDE\nORN paragraf.' } } });
  });

  it('kayıtlı metin alanlara gelir; yalnız satır sonu boşluğu değişiklik sayılmaz; metin varken PDF kartı kullanılmadığını söyler', async () => {
    sun({ ...FORM, icerik: { ...FORM.icerik, sartnameFormu: KAYITLI } });
    const metin = await screen.findByLabelText('Şartname metni');
    expect((metin as HTMLTextAreaElement).value).toBe(KAYITLI.metin);
    fireEvent.change(metin, { target: { value: `${KAYITLI.metin}   ` } });
    expect((screen.getByRole('button', { name: 'Şartnameyi kaydet' }) as HTMLButtonElement).disabled).toBe(true);
    expect(await screen.findByText(/buradaki PDF\s+kullanılmaz/)).toBeTruthy();
  });
});
