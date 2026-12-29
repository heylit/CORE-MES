import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { TdAyrintiCevabi } from '#paylasilan/sozlesme/kalite-merkezi-td-uclari.ts';
import { BildirimSaglayici } from '../../../../ortak/arayuz/Bildirim.tsx';
import { acikFormSinavi, baskaYerSinavi, baskasiYazarkenKaydet, cakismaSunucusu } from '../../../../ortak/veri/cakisma-test-ortak.ts';
import { SicilKarti } from './Sicil.tsx';

// Tedarikçi değerlendirmesini iki kişi birlikte doldurur; yalnız değiştirilen cevaplar gider ama sürüm değerlendirmenindir.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

type Degerlendirme = NonNullable<TdAyrintiCevabi['degerlendirme']>;
const cevap = (soruNo: string, deger: 'evet' | 'hayir' | 'ud', gerekce: string | null = null) => ({ soruNo, cevap: deger, gerekce, belgeKimligi: null, gecerlilikBitis: null, belgeAdi: null });
const DEGERLENDIRME: Degerlendirme = {
  id: 3, tur: 'ilk', asama: 'taslak', surum: 2, cevaplar: [cevap('2.1', 'evet'), cevap('2.2', 'evet')], degerlendirenler: [], gonderen: null, gonderim: null, aciklama: null, degerlendirenMi: false,
};
const AYRINTI: TdAyrintiCevabi = {
  firma: { id: 7, kod: 'TED-ORN-7', ad: 'ORN- Talaş' }, durum: null, kaynak: null, ilkPuan: null, anlikPuan: null, sonrakiDegerlendirme: null, durumSurumu: null, muafiyetTuru: null, muafiyetler: [],
  degerlendirme: DEGERLENDIRME, durumGecmisi: [], gecmis: [],
};
const OKU = '/kalite-merkezi/tedarikci-degerlendirmeleri/firma/7';
const soru = (no: string) => within(screen.getByRole('radiogroup', { name: `${no} cevabı` }));

const kur = (yeniCevaplar: Degerlendirme['cevaplar']) => async () => {
  vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
    const yol = adres.replace('/api', '');
    const govde = yol === '/oturum' ? { kullanici: { id: 9, ad: 'Deneme', islemler: ['kalite-merkezi.tedarikci-gor', 'kalite-merkezi.tedarikci-degerlendir'] } } : yol === OKU ? AYRINTI : null;
    return new Response(JSON.stringify(govde ?? {}), { status: govde === null ? 404 : 200 });
  }));
  const d = cakismaSunucusu({
    oku: (y) => y === OKU, yeni: { ...AYRINTI, degerlendirme: { ...DEGERLENDIRME, surum: 3, cevaplar: yeniCevaplar } }, yaz: /\/3\/cevaplar$/, yeniSurum: 3, cevap: () => ({ surum: 4, puan: null }),
  });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <BildirimSaglayici><MemoryRouter><SicilKarti firmaId={7} /></MemoryRouter></BildirimSaglayici>
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByText(/^2\. /));
  await screen.findByRole('radiogroup', { name: '2.1 cevabı' });
  return d;
};
const alan = {
  yaz: () => { fireEvent.click(soru('2.1').getByRole('radio', { name: 'Hayır' })); },
  kaydet: () => { fireEvent.click(screen.getByRole('button', { name: 'Kaydet' })); },
};
acikFormSinavi('Tedarikçi değerlendirmesi', {
  ...alan, ac: kur([cevap('2.1', 'ud', 'Başkasının gerekçesi'), cevap('2.2', 'evet')]), gorur: () => { screen.getByDisplayValue('Başkasının gerekçesi'); },
});
baskaYerSinavi('Tedarikçi değerlendirmesi', { ...alan, ac: kur([cevap('2.1', 'evet'), cevap('2.2', 'hayir')]) });

it('Tedarikçi değerlendirmesinde "Kaydı yenile" yalnız başkasının cevapladığı soruyu bırakır', async () => {
  const d = await kur([cevap('2.1', 'ud', 'Başkasının gerekçesi'), cevap('2.2', 'evet')])();
  alan.yaz();
  fireEvent.click(soru('2.2').getByRole('radio', { name: 'Hayır' }));
  await baskasiYazarkenKaydet('arkada yenilendi', d, alan.kaydet);
  fireEvent.click(await screen.findByRole('button', { name: 'Kaydı yenile' }));
  screen.getByDisplayValue('Başkasının gerekçesi');
  alan.kaydet();
  await waitFor(() => { expect(d.istekler.at(-1)?.durum).toBe(200); });
  expect((d.istekler.at(-1)?.govde as { cevaplar: { soruNo: string; cevap: string }[] }).cevaplar.map((c) => [c.soruNo, c.cevap])).toEqual([['2.2', 'hayir']]);
});
