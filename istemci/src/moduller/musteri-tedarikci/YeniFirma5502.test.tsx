import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { FirmaFormu } from './FirmaFormu.tsx';

// 5502 D3: yeni firma formunda elle yazılan adres kutusu ve art arda kayıt. Kayıtlar uydurmadır.
const FIRMA = { id: 20, kod: 'T-020', ad: 'ORN Bir', tur: 'tedarikci', fason: false, surum: 1 };
const CARI = {
  logoKayitNo: 1, kod: 'LG.001', ad: 'ORN Bir', aktif: true, vergiNo: null, il: null, telefon: null, eslesme: null, alinamaz: null,
  oneri: { kod: 'LG.001', ad: 'ORN Bir', tur: 'tedarikci', ulkeKodu: 'TR', vergiNo: null, vergiDairesi: null, adres: null, ilce: null, il: null, postaKodu: null, telefon: null, ePosta: null, logoCariKodu: 'LG.001' },
};
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const kutu = (ad: string | RegExp) => screen.getByLabelText<HTMLInputElement>(ad);
const yaz = (ad: string | RegExp, value: string) => { fireEvent.change(kutu(ad), { target: { value } }); };
function ciz(kapat = vi.fn(), cariler: readonly object[] = [], cevap: Promise<Response> | null = null) {
  const yazilan: unknown[] = [];
  vi.stubGlobal('fetch', vi.fn(async (_: string, s?: RequestInit) => {
    if (s?.method === 'POST') { yazilan.push(JSON.parse(String(s.body))); return cevap ?? json(200, { firma: FIRMA }); }
    return json(200, { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 20, durum: 'tamam', ileti: null, cariler });
  }));
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><FirmaFormu kapat={kapat} kaydedildi={vi.fn()} artArda /></BildirimSaglayici></QueryClientProvider>);
  return { kapat, yazilan };
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Yeni firma (5502)', () => {
  it('elle yazılan il, yapıştırılan adresle ezilmez ve bu söylenir', async () => {
    const { yazilan } = ciz();
    yaz(/^Firma adı/, 'ORN Bir');
    fireEvent.click(kutu('Tedarikçi'));
    yaz('İl', 'Ankara');
    yaz('Adresin tamamı', 'Örnek Mah. 12. Sok. No: 5\n16120 Nilüfer/Bursa');
    expect([kutu('İl').value, kutu('İlçe').value]).toEqual(['Ankara', 'Nilüfer']);
    expect(screen.getByText('İl elle yazıldı, metinden alınmadı.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(yazilan).toHaveLength(1); });
    expect(yazilan[0]).toMatchObject({ il: 'Ankara', ilce: 'Nilüfer', postaKodu: '16120' });
  });

  it('Logo bilgisiyle dolan form "Kaydet, yenisini aç"tan sonra boştur: Esc sormadan kapatır', async () => {
    const { kapat, yazilan } = ciz(vi.fn(), [CARI]);
    yaz(/^Firma adı/, 'ORN Bir');
    fireEvent.click(await screen.findByRole('button', { name: 'ORN Bir: Bilgileri al' }, { timeout: 3000 }));
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet, yenisini aç' }));
    await waitFor(() => { expect(yazilan).toHaveLength(1); });
    await waitFor(() => { expect(kutu(/^Firma adı/).value).toBe(''); });
    fireEvent.keyDown(kutu(/^Firma adı/), { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: /[Kk]aydedilmedi/ })).toBeNull();
    expect(kapat).toHaveBeenCalledTimes(1);
  });
  it('kayıt sürerken Vazgeç basılmaz: vazgeçilmiş sanılan firma kaydolmasın', async () => {
    const { kapat, yazilan } = ciz(vi.fn(), [], new Promise(() => undefined));
    yaz(/^Firma adı/, 'ORN Bir');
    fireEvent.click(kutu('Tedarikçi'));
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(yazilan).toHaveLength(1); });
    const vazgec = screen.getByRole<HTMLButtonElement>('button', { name: 'Vazgeç' });
    await waitFor(() => { expect(vazgec.disabled).toBe(true); });
    fireEvent.click(vazgec);
    expect(kapat).not.toHaveBeenCalled();
  });
});
