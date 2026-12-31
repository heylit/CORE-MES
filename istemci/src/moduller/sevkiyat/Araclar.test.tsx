import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import type { AracGovdesi, AraclarCevabi } from '#paylasilan/sozlesme/sevkiyat.ts';
import { Araclar } from './Araclar.tsx';
import { ARACLAR } from './test-verisi.ts';

const TANIMCI: Kullanici = { id: 5, ad: 'Deneme Tanımcı', islemler: ['sayfa.sevkiyat', 'sevkiyat.oku', 'sevkiyat.tanim-yaz'] };
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const ILK = ARACLAR.araclar[0]!;

function sunucuKur(araclar: AraclarCevabi = ARACLAR, kullanici: Kullanici = TANIMCI) {
  const yazilan: { yol: string; govde: unknown }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => {
    const yol = adres.replace('/api', '');
    if (ayar?.method === 'POST') { yazilan.push({ yol, govde: ayar.body ? JSON.parse(String(ayar.body)) : undefined }); return json(200, { arac: ILK }); }
    if (yol === '/oturum') return json(200, { kullanici } satisfies OturumCevabi);
    if (yol === '/sevkiyat/araclar') return json(200, araclar);
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  return yazilan;
}
function ac(adres = '/sevkiyat/araclar') {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter initialEntries={[adres]}><Araclar /></MemoryRouter></BildirimSaglayici></QueryClientProvider>);
}
const doldur = (yer: HTMLElement, etiket: RegExp, deger: string) => fireEvent.change(within(yer).getByLabelText(etiket), { target: { value: deger } });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Araclar', () => {
  it('yeni araç pencerede girilir; boş maliyet oranı null gider, pencere kaydedince kapanır', async () => {
    const yazilan = sunucuKur();
    ac();
    fireEvent.click(await screen.findByRole('button', { name: 'Yeni araç' }));
    const pencere = screen.getByRole('dialog', { name: 'Yeni araç' });
    doldur(pencere, /^Ad/, 'Deneme Kamyonet');
    doldur(pencere, /^Kapasite \(kg\)/, '1200');
    doldur(pencere, /^Kapasite \(palet\)/, '3');
    doldur(pencere, /^TL\/km/, '14,5');
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(yazilan).toHaveLength(1));
    expect(yazilan[0]).toEqual({
      yol: '/sevkiyat/araclar/ekle',
      govde: {
        ad: 'Deneme Kamyonet', tur: 'kamyonet', plaka: null, kapasiteKilogram: 1200, kapasitePalet: 3, musaitBaslangic: '08:00', musaitBitis: '18:00',
        kilometreMaliyeti: 14.5, saatMaliyeti: null, gunlukMaliyet: null,
      } satisfies AracGovdesi,
    });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await screen.findByText('Deneme Kamyonet kaydedildi.')).toBeTruthy();
  });

  it('5047: listede aracı açan ve son düzenleyen görünür', async () => {
    sunucuKur({ ...ARACLAR, araclar: ARACLAR.araclar.map((a) => ({ ...a, iz: { acan: { ad: 'Örnek Açan', zaman: '2026-10-01T08:00:00Z' }, duzenleyen: { ad: 'Örnek Düzenleyen', zaman: '2026-10-02T08:00:00Z' } } })) });
    ac();
    const tablo = await screen.findByRole('table', { name: 'Araçlar' });
    expect(within(tablo).getAllByText(/Örnek Açan/).length).toBeGreaterThan(0);
    expect(within(tablo).getAllByText(/Örnek Düzenleyen/).length).toBeGreaterThan(0);
  });

  it('180, 200 a: maliyet yetkisi olmayana oran gelmez; maliyet sütunu ve oran alanları çizilmez, 0 TL görünmez', async () => {
    sunucuKur({ araclar: ARACLAR.araclar.map((a) => ({ ...a, kilometreMaliyeti: null, saatMaliyeti: null, gunlukMaliyet: null, varsayilanMaliyet: null })), ornekMaliyetler: null });
    ac();
    const tablo = await screen.findByRole('table', { name: 'Araçlar' });
    expect(within(tablo).queryByRole('columnheader', { name: 'Maliyet' })).toBeNull();
    expect(tablo.textContent).not.toMatch(/TL/);
    fireEvent.click(screen.getByRole('button', { name: `${ILK.ad} aracını düzenle` }));
    const pencere = screen.getByRole('dialog', { name: 'Aracı düzenle' });
    expect(within(pencere).queryByText(/Maliyet oranları/)).toBeNull();
    expect(within(pencere).queryByLabelText(/^TL\/km/)).toBeNull();
  });

  it('pasifleştirme onay penceresinden geçer: vazgeç yazmaz, onay yazar', async () => {
    const yazilan = sunucuKur();
    ac();
    fireEvent.click(await screen.findByRole('button', { name: `${ILK.ad} aracını pasifleştir` }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Vazgeç' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: `${ILK.ad} aracını pasifleştir` }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Pasifleştir' }));
    await waitFor(() => expect(yazilan).toEqual([{ yol: `/sevkiyat/araclar/${ILK.id}/pasiflestir`, govde: undefined }]));
  });
});

describe('Araclar adresten açılan form (1239)', () => {
  it('izinli: ?yeni=1 tanım yazana boş araç penceresini açar', async () => {
    sunucuKur();
    ac('/sevkiyat/araclar?yeni=1');
    expect(await screen.findByRole('dialog', { name: 'Yeni araç' })).toBeTruthy();
  });

  it('reddedilen: yalnız okuyana pencere açılmaz', async () => {
    sunucuKur(ARACLAR, { id: 4, ad: 'Deneme Okuyucu', islemler: ['sayfa.sevkiyat', 'sevkiyat.oku'] });
    ac('/sevkiyat/araclar?yeni=1');
    await screen.findByRole('table', { name: 'Araçlar' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  const idari = (id: number, plaka: string, ek: { pasif?: boolean; markaModel?: string } = {}) => ({ id, plaka, markaModel: null, pasif: false, ...ek });
  const bagli = (ek: Partial<AraclarCevabi> = {}): AraclarCevabi => ({
    ...ARACLAR, araclar: ARACLAR.araclar.map((a, i) => ({ ...a, plaka: i === 0 ? '00 orn-01' : null, idariAracId: i === 1 ? 42 : null })),
    idariAraclar: [idari(41, '00 ORN 01', { markaModel: 'ORN marka' }), idari(42, '00 ORN 02'), idari(43, '00 ORN 03', { pasif: true })], ...ek,
  });
  it('K22: plakası aynı idari araç önerilir ve bağlanır; başka araca bağlı olan listede çıkmaz', async () => {
    const yazilan = sunucuKur(bagli()); ac();
    fireEvent.click(await screen.findByRole('button', { name: `${ILK.ad} aracını düzenle` }));
    const pencere = within(screen.getByRole('dialog', { name: 'Aracı düzenle' })), secim = pencere.getByLabelText<HTMLSelectElement>(/^İdari İşler/);
    expect([...secim.options].map((x) => x.textContent)).toEqual(['Bağlı değil', '00 ORN 01 · ORN marka', '00 ORN 03 (pasif)']);
    fireEvent.click(pencere.getByRole('button', { name: 'Plakası aynı: 00 ORN 01 ile bağla' }));
    expect(secim.value).toBe('41');
    expect(pencere.queryByRole('button', { name: /^Plakası aynı/ })).toBeNull();
    fireEvent.click(pencere.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(yazilan).toHaveLength(1); });
    expect(yazilan[0]!.govde).toMatchObject({ idariAracId: 41 });
  });
  it('K22: bağsız araç sayısı söylenir; İdari İşler listesi yoksa alan çıkmaz ve bağ gönderilmez', async () => {
    const bagsiz = ARACLAR.araclar.filter((a) => a.aktif).length - 1;
    sunucuKur(bagli()); ac();
    expect(await screen.findByText(new RegExp(`^${String(bagsiz)} araç İdari İşler’deki kaydına bağlı değil`))).toBeTruthy();
    cleanup();
    const yazilan = sunucuKur(bagli({ idariAraclar: null })); ac();
    fireEvent.click(await screen.findByRole('button', { name: `${ILK.ad} aracını düzenle` }));
    expect(screen.queryByText(/kaydına bağlı değil/)).toBeNull();
    const pencere = within(screen.getByRole('dialog', { name: 'Aracı düzenle' }));
    expect(pencere.queryByLabelText(/^İdari İşler/)).toBeNull();
    fireEvent.click(pencere.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(yazilan).toHaveLength(1); });
    expect(yazilan[0]!.govde).not.toHaveProperty('idariAracId');
  });
});
