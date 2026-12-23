import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { OperasyonKurali } from '#paylasilan/sozlesme/proses-kural.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import { anahtarlar as ortakAnahtarlar } from '../../ortak/veri/anahtarlar.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { OperasyonKurallariSayfasi } from './OperasyonKurallariSayfasi.tsx';

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const tip = (id: number, kod: string, ad: string, aktif = true) => ({ id, kod, ad, grup: 'TAL' as const, aktif });
const kural = (id: number, ek: Partial<OperasyonKurali>): OperasyonKurali => ({
  id, sira: id * 10, kosul: 'pah', esik: null, deger: null, operasyonTipi: tip(13, 'TRN', 'Torna (CNC)'), tanim: null, aktif: true, surum: 1,
  guncelleme: '2026-12-12T10:00:00.000Z', guncelleyen: 'ORN kişi', ...ek,
});

const SECENEKLER = { istasyonlar: [], makineler: [], operasyonTipleri: [
  { id: 13, kod: 'TRN', ad: 'Torna (CNC)', grup: 'TAL', varsayilanIstasyonId: null }, { id: 18, kod: 'DLM', ad: 'Delik delme', grup: 'TAL', varsayilanIstasyonId: null },
] };

function cizdir(kurallar: OperasyonKurali[], islemler: Kullanici['islemler'] = ['proses.oku']) {
  const kullanici: Kullanici = { id: 4, ad: 'Deneme', islemler };
  const gonderilen: { yol: string; govde: unknown }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, istek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    if (istek?.method === 'POST') {
      gonderilen.push({ yol, govde: JSON.parse(String(istek.body)) as unknown });
      return json(200, { id: 9, surum: 2 });
    }
    if (yol === '/oturum') return json(200, { kullanici } satisfies OturumCevabi);
    if (yol === '/proses/on-rota-secenekleri') return json(200, SECENEKLER);
    return yol.endsWith('/proses/operasyon-kurallari') ? json(200, { kurallar }) : json(404, {});
  }));
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  istemci.setQueryData(ortakAnahtarlar.oturum, kullanici);
  render(
    <MemoryRouter>
      <QueryClientProvider client={istemci}>
        <BildirimSaglayici><OperasyonKurallariSayfasi /></BildirimSaglayici>
      </QueryClientProvider>
    </MemoryRouter>,
  );
  return gonderilen;
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

// 4406 (CAPP K2): kural listesi (D1) ve kural yazma (D2). Kural cümlesi koşul türünden kurulur; pasif kural ve kullanımdan kalkan tip işaretlenir.
describe('Operasyon kuralları sayfası (4406)', () => {
  it('kural yokken boş durum örnek kuralları gösterir', async () => {
    cizdir([]);
    expect(await screen.findByText(/Henüz kural yok/)).toBeTruthy();
    expect(screen.getByText('Kör delik L/D ≥ 5 → Derin delme')).toBeTruthy();
  });

  it('kural cümlesi, önerilen operasyon ve durum işaretleri', async () => {
    cizdir([
      kural(1, { kosul: 'delik-ld', esik: 5, deger: 'kor', tanim: 'Derin delme', operasyonTipi: tip(18, 'DLM', 'Delik delme') }),
      kural(2, { kosul: 'metin', deger: 'ısıl işlem', aktif: false }),
      kural(3, { kosul: 'ic-radyus-alti', esik: 0.5, operasyonTipi: tip(21, 'TEL', 'Tel erozyon', false) }),
    ]);
    const tablo = await screen.findByRole('table', { name: 'Operasyon kuralları' });
    const t = within(tablo);
    expect(t.getByText('Kör delik L/D ≥ 5')).toBeTruthy();
    expect(t.getByText('Derin delme')).toBeTruthy();
    expect(t.getByText('Ham malzeme, şartname ya da notlarda "ısıl işlem"')).toBeTruthy();
    expect(t.getByText('İç köşe radyüsü ≤ 0,5 mm')).toBeTruthy();
    expect(t.getAllByText('Pasif')).toHaveLength(1);
    expect(t.getAllByText('Tip kullanımdan kalktı')).toHaveLength(1);
  });

  it('ön rota yazma yetkisi yoksa Kural ekle ve Düzenle görünmez', async () => {
    cizdir([kural(1, {})]);
    await screen.findByRole('table', { name: 'Operasyon kuralları' });
    expect(screen.queryByRole('button', { name: 'Kural ekle' })).toBeNull();
    expect(screen.queryByRole('button', { name: /düzenle/ })).toBeNull();
  });

  it('koşul türüne göre eşik ve değer alanı değişir, cümle önizlemesi canlıdır; eklemede eşik ve değer koşula göre gider', async () => {
    const gonderilen = cizdir([kural(1, {})], ['proses.oku', 'proses.on-rota-yaz']);
    fireEvent.click(await screen.findByRole('button', { name: 'Kural ekle' }));
    const p = within(await screen.findByRole('dialog', { name: 'Yeni operasyon kuralı' }));
    expect(p.getByLabelText('Parça tipi')).toBeTruthy();
    expect(p.queryByLabelText('L/D eşiği')).toBeNull();
    expect(p.queryByLabelText(/Aktif/)).toBeNull();
    expect((p.getByLabelText('Sıra') as HTMLInputElement).value).toBe('20');
    fireEvent.change(p.getByLabelText('Koşul'), { target: { value: 'delik-ld' } });
    expect(p.queryByLabelText('Parça tipi')).toBeNull();
    expect(p.getByLabelText('Delik türü')).toBeTruthy();
    fireEvent.change(p.getByLabelText('L/D eşiği'), { target: { value: '6,5' } });
    expect(p.getByText('Kör delik L/D ≥ 6,5')).toBeTruthy();
    fireEvent.change(p.getByLabelText('Koşul'), { target: { value: 'pah' } });
    expect(p.queryByLabelText('L/D eşiği')).toBeNull();
    expect(p.queryByLabelText('Delik türü')).toBeNull();
    fireEvent.change(p.getByLabelText('Koşul'), { target: { value: 'delik-ld' } });
    fireEvent.change(p.getByLabelText('L/D eşiği'), { target: { value: '5' } });
    await waitFor(() => { expect(p.getAllByRole('option', { name: 'DLM · Delik delme' })).toHaveLength(1); });
    fireEvent.change(p.getByLabelText('Önerilen operasyon tipi'), { target: { value: '18' } });
    fireEvent.click(p.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(gonderilen).toHaveLength(1); });
    expect(gonderilen[0]).toEqual({
      yol: '/proses/operasyon-kurallari/ekle', govde: { sira: 20, kosul: 'delik-ld', esik: 5, deger: 'kor', operasyonTipiId: 18, tanim: '' },
    });
  });

  it('4408: yön, serbest yüzey ve cep oranı eşiği kendi adı ve sınırıyla; başka birimdeki eşik taşınmaz', async () => {
    const gonderilen = cizdir([kural(1, {})], ['proses.oku', 'proses.on-rota-yaz']);
    fireEvent.click(await screen.findByRole('button', { name: 'Kural ekle' }));
    const p = within(await screen.findByRole('dialog', { name: 'Yeni operasyon kuralı' }));
    const kosul = (k: string) => { fireEvent.change(p.getByLabelText('Koşul'), { target: { value: k } }); };
    const yaz = (alan: RegExp, x: string) => { fireEvent.change(p.getByLabelText(alan), { target: { value: x } }); };
    await waitFor(() => { expect(p.getAllByRole('option', { name: 'DLM · Delik delme' })).toHaveLength(1); });
    fireEvent.change(p.getByLabelText('Önerilen operasyon tipi'), { target: { value: '18' } });
    kosul('serbest-yuzey');
    yaz(/^Alan payı/, '101');
    expect(p.getByText('Serbest yüzey ≥ %101')).toBeTruthy();
    fireEvent.click(p.getByRole('button', { name: 'Kaydet' }));
    expect(await p.findByText('Yüzde en çok 100 olabilir.')).toBeTruthy();
    kosul('isleme-yonu');
    expect((p.getByLabelText(/^Yön sayısı/) as HTMLInputElement).value).toBe('');
    yaz(/^Yön sayısı/, '2,5');
    fireEvent.click(p.getByRole('button', { name: 'Kaydet' }));
    expect(await p.findByText('2 ile 12 arasında tam sayı girin.')).toBeTruthy();
    expect(gonderilen).toHaveLength(0);
    yaz(/^Yön sayısı/, '3');
    expect(p.getByText('İşleme yönü ≥ 3')).toBeTruthy();
    fireEvent.click(p.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(gonderilen).toHaveLength(1); });
    expect(gonderilen[0]).toMatchObject({ govde: { kosul: 'isleme-yonu', esik: 3, deger: null } });
  });

  it('düzenleme sürümle kaydeder ve pasif yapabilir; kullanımdan kalkan tip seçili kalır', async () => {
    const gonderilen = cizdir([kural(3, { kosul: 'ic-radyus-alti', esik: 0.5, surum: 4, operasyonTipi: tip(21, 'TEL', 'Tel erozyon', false) })], ['proses.oku', 'proses.on-rota-yaz']);
    fireEvent.click(await screen.findByRole('button', { name: 'İç köşe radyüsü ≤ 0,5 mm: düzenle' }));
    const p = within(await screen.findByRole('dialog', { name: 'Operasyon kuralı' }));
    expect((p.getByLabelText('Eşik (mm)') as HTMLInputElement).value).toBe('0,5');
    await waitFor(() => { expect(p.getByRole('option', { name: 'TEL · Tel erozyon (kullanımdan kalktı)' })).toBeTruthy(); });
    fireEvent.click(p.getByLabelText(/Aktif/));
    fireEvent.click(p.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(gonderilen).toHaveLength(1); });
    expect(gonderilen[0]).toEqual({
      yol: '/proses/operasyon-kurallari/3/kaydet',
      govde: { sira: 30, kosul: 'ic-radyus-alti', esik: 0.5, deger: null, operasyonTipiId: 21, tanim: '', surum: 4, aktif: false },
    });
  });
});
