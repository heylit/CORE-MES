import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { BildirimSaglayici } from '../../../../ortak/arayuz/Bildirim.tsx';
import { YAZILAN_DURUR_ILETISI, YENILE_ILETISI } from '../../../../ortak/arayuz/KayitHatasi.tsx';
import { BelgeBasi } from '../Belge.tsx';
import { cizilsin, surumluSunucu } from '../surumlu-sunucu-test-ortak.ts';
import { MUHENDIS, sunucuKur, YONETICI, type TestKullanicisi } from '../test-ortak.tsx';
import { KM_SORGU_ANAHTARI, type KmVerisi } from '../veri.ts';
import { MuayeneVeAql, OrtakFormBasligi } from './KaliteAyarlari.tsx';

// 5364: Kalite Merkezi'nin ayarları Sistem Ayarları'nda iki konudadır, ikisi aynı kaydı (settings/genel) yazar. Veri uydurmadır.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); localStorage.clear(); });

const FIRMALAR = [{ id: 7, kod: 'M-7', ad: 'ORN Musteri A' }, { id: 9, kod: null, ad: 'ORN Musteri B' }];
const VAR = { firmaId: 9, firma: 'ORN Musteri B', seviye: 'II', kritik: '%100', major: '0.65', minor: '2.5' };
const GENEL = { _id: 'genel', firma: 'ORN firma', adres: 'ORN adres', onaylayan: 'ORN eski onaylayan', bilinmeyen: 'ORN korunur', terimKapali: true, musteriAql: [VAR] };

function ac(kayit: Record<string, unknown> = GENEL, k: TestKullanicisi = YONETICI, firmalar = true) {
  const s = surumluSunucu({ settings: [{ _id: 'genel', ...kayit }] });
  sunucuKur(k, {}, { uc: (yontem, yol, govde) => (firmalar && yol === '/kalite-merkezi/musteri-firmalari' ? new Response(JSON.stringify({ firmalar: FIRMALAR })) : s.uc(yontem, yol, govde)) });
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter>
      <section aria-label="başlık"><OrtakFormBasligi /></section><section aria-label="aql"><MuayeneVeAql /></section>
    </MemoryRouter></BildirimSaglayici></QueryClientProvider>,
  );
  const yenilensin = async () => { await act(async () => { await istemci.invalidateQueries({ queryKey: KM_SORGU_ANAHTARI }); }); await cizilsin(); };
  return { s, yenilensin };
}
const konu = (ad: 'başlık' | 'aql') => within(screen.getByRole('region', { name: ad }));
const yaz = (k: 'başlık' | 'aql', alan: RegExp, deger: string) => { fireEvent.change(konu(k).getAllByLabelText(alan)[0]!, { target: { value: deger } }); };
const kaydet = (k: 'başlık' | 'aql') => { fireEvent.click(konu(k).getByRole('button', { name: 'Kaydet' })); };
const durumlar = (s: ReturnType<typeof surumluSunucu>) => s.yazmalar('settings').map((x) => x.durum);

describe('5364 Sistem Ayarları > Kalite', () => {
  it('konu yalnız kendi alanlarını değiştirir; bilinmeyen alan, eski onaylayan ve öteki konunun alanı kayıtta durur', async () => {
    const { s } = ac();
    await screen.findByDisplayValue('ORN firma');
    expect((konu('başlık').getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement).disabled).toBe(true);
    yaz('başlık', /^Adres/, 'ORN yeni adres');
    kaydet('başlık');
    await waitFor(() => { expect(durumlar(s)).toEqual([200]); });
    expect(s.govde('settings', 'genel')).toMatchObject({ firma: 'ORN firma', adres: 'ORN yeni adres', onaylayan: 'ORN eski onaylayan', bilinmeyen: 'ORN korunur', terimKapali: true, musteriAql: [VAR] });
    expect(s.yazmalar('settings')[0]?.govde).not.toHaveProperty('_surum');
  });

  it('iki konu aynı sayfada art arda kaydedilir; biri ötekini reddettirmez, yazılanı silmez', async () => {
    const { s } = ac();
    await screen.findByDisplayValue('ORN firma');
    yaz('başlık', /^Adres/, 'ORN yeni adres');
    yaz('aql', /^Majör/, '0.65');
    kaydet('başlık');
    await waitFor(() => { expect(durumlar(s)).toEqual([200]); });
    await cizilsin();
    expect((konu('aql').getAllByLabelText(/^Majör/)[0] as HTMLSelectElement).value).toBe('0.65');
    kaydet('aql');
    await waitFor(() => { expect(durumlar(s)).toEqual([200, 200]); });
    expect(s.govde('settings', 'genel')).toMatchObject({ adres: 'ORN yeni adres', major: '0.65' });
  });

  it('E14: aynı konuyu başka yönetici değiştirdiyse reddedilir; "Kaydı yenile" onun yazdığını getirir', async () => {
    const { s, yenilensin } = ac();
    yaz('başlık', /^Firma adı/, await screen.findByDisplayValue('ORN firma').then(() => 'ORN yazılan'));
    s.baskasiYazar('settings', 'genel', { adres: 'ORN başkası' });
    await yenilensin();
    kaydet('başlık');
    expect(await screen.findByText(YENILE_ILETISI)).toBeTruthy();
    expect(s.govde('settings', 'genel')).toMatchObject({ firma: 'ORN firma', adres: 'ORN başkası' });
    fireEvent.click(screen.getByRole('button', { name: 'Kaydı yenile' }));
    expect(konu('başlık').getByDisplayValue('ORN başkası')).toBeTruthy();
    yaz('başlık', /^Firma adı/, 'ORN ikinci');
    kaydet('başlık');
    await waitFor(() => { expect(durumlar(s)).toEqual([409, 200]); });
    expect(s.govde('settings', 'genel')).toMatchObject({ firma: 'ORN ikinci', adres: 'ORN başkası' });
  });

  it('E14: başka yönetici öteki konuyu az önce yazdıysa yazılan durur, yeniden Kaydet geçer', async () => {
    const { s } = ac();
    await screen.findByDisplayValue('ORN firma');
    yaz('başlık', /^Firma adı/, 'ORN yazılan');
    s.baskasiYazar('settings', 'genel', { minor: '4.0' });
    kaydet('başlık');
    expect(await screen.findByText(YAZILAN_DURUR_ILETISI)).toBeTruthy();
    kaydet('başlık');
    await waitFor(() => { expect(durumlar(s)).toEqual([409, 200]); });
    expect(s.govde('settings', 'genel')).toMatchObject({ firma: 'ORN yazılan', minor: '4.0' });
  });

  it('ayarı yazamayan kişide form açılmaz', async () => {
    ac(GENEL, MUHENDIS);
    expect(await screen.findAllByText(/yönetici değiştirir/)).toHaveLength(2);
    expect(screen.queryByRole('button', { name: 'Kaydet' })).toBeNull();
  });

  it('4367 D5: eklenen müşteri varsayılan AQL ile başlar, seçicide yinelenmez, Kaydet listeyi yazar', async () => {
    const { s } = ac({ major: '1.0' });
    const ekle = await screen.findByLabelText<HTMLSelectElement>('Müşteri ekle');
    expect([...ekle.options].map((o) => o.value)).toEqual(['', '7', '9']);
    fireEvent.change(ekle, { target: { value: '7' } });
    expect([...screen.getByLabelText<HTMLSelectElement>('Müşteri ekle').options].map((o) => o.value)).toEqual(['', '9']);
    const satir = within(screen.getByRole('group', { name: 'ORN Musteri A' }));
    expect(satir.getByLabelText<HTMLSelectElement>(/Majör/).value).toBe('1.0');
    fireEvent.change(satir.getByLabelText(/Majör/), { target: { value: '0.65' } });
    kaydet('aql');
    await waitFor(() => { expect(durumlar(s)).toEqual([200]); });
    expect(s.govde('settings', 'genel')?.['musteriAql']).toEqual([{ firmaId: 7, firma: 'ORN Musteri A', seviye: 'II', kritik: '%100', major: '0.65', minor: '2.5' }]);
  });

  it('4367 D5: firma listesi açılamazsa var olan satır yine görünür ve Kaldır ile çıkar', async () => {
    const { s } = ac(GENEL, YONETICI, false);
    await screen.findByRole('group', { name: 'ORN Musteri B' });
    expect(screen.queryByLabelText('Müşteri ekle')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Kaldır' }));
    expect(konu('aql').getByText('Kaydedilmemiş değişiklik var.')).toBeTruthy();
    kaydet('aql');
    await waitFor(() => { expect(s.govde('settings', 'genel')?.['musteriAql']).toEqual([]); });
  });
});

describe('5364 T10: belgedeki firma adı', () => {
  const belge = async (firma: string | undefined, kurum: string | null) => {
    sunucuKur(YONETICI, {}, { uc: (_y, yol) => (yol === '/kurum' ? new Response(JSON.stringify({ ad: kurum })) : null) });
    const veri = { ayarlar: firma === undefined ? {} : { firma }, tpl: [] } as unknown as KmVerisi;
    render(<QueryClientProvider client={new QueryClient()}><BelgeBasi veri={veri} kod="KF-01" ad="ORN" /></QueryClientProvider>);
    await cizilsin();
  };
  it.each([
    ['ORN kalite', 'ORN kurum', 'ORN kalite'], ['', 'ORN kurum', 'ORN kurum'], [' ', 'ORN kurum', 'ORN kurum'], [undefined, 'ORN kurum', 'ORN kurum'], ['', null, 'FİRMA ADI'],
  ])('ayar "%s", kurum "%s": %s yazar', async (firma, kurum, beklenen) => {
    await belge(firma, kurum);
    expect(screen.getByText(beklenen)).toBeTruthy();
  });
});
