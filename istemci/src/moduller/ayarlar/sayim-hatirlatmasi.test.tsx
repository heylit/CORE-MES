import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { Ayar } from '#paylasilan/sozlesme/ayarlar.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { anahtarlar as ortakAnahtarlar } from '../../ortak/veri/anahtarlar.ts';
import { SistemAyarlari } from './SistemAyarlari.tsx';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const HATIRLATMA = 'stok.sayim-hatirlatma-gun';
const hatirlatma = (deger: number | null): Ayar => ({
  anahtar: HATIRLATMA, tur: 'sayi', varsayilan: null, enAz: 1, enCok: 365, ondalik: 0, deger, baslik: 'Sayım hatırlatması (gün)',
  aciklama: 'Sayımı eskiyen yer Depo işleri\'nde çıkar. Boş bırakılırsa hatırlatma kapalıdır; sayım yine yapılabilir.',
});
const YOLDA: Ayar = { anahtar: 'stok.yolda-suresi-dk', tur: 'sayi', varsayilan: null, enAz: 1, enCok: 10080, ondalik: 0, deger: null, baslik: 'Yolda süresi (dakika)', aciklama: 'Deneme.' };
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });

// 5698: Depo işleri ve sayaçlar stok sorgularından okunur; ayarı değiştiren kişi eski listeyi görmesin.
describe('sayım hatırlatması ayarı', () => {
  function kur(konu: string, ilk: Ayar) {
    let ayar = ilk;
    const yazilan: unknown[] = [];
    vi.stubGlobal('fetch', vi.fn(async (tam: string, secenek: { method?: string; body?: string } = {}) => {
      if (secenek.method === 'POST') {
        const { deger } = JSON.parse(secenek.body ?? 'null') as { deger: Ayar['deger'] };
        yazilan.push([tam.replace('/api', ''), deger]);
        ayar = { ...ayar, deger } as Ayar;
        return json(200, ayar);
      }
      return tam === '/api/ayarlar' ? json(200, { ayarlar: [ayar] }) : json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
    }));
    const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    istemci.setQueryData<Kullanici>(ortakAnahtarlar.oturum, { id: 1, ad: 'Deneme', islemler: ['ayarlar.yaz'] });
    const stok = [['stok', 'liste', 'isler', {}], ['stok', 'is-kutusu'], ['stok', 'ozet']];
    for (const k of stok) istemci.setQueryData(k, { deneme: true });
    render(<QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter initialEntries={[`/ayarlar?bolum=stok&konu=${konu}`]}><SistemAyarlari ekranlar={[]} /></MemoryRouter></BildirimSaglayici></QueryClientProvider>);
    const bayat = () => stok.map((k) => istemci.getQueryState(k)?.isInvalidated);
    return { yazilan, bayat };
  }
  const yaz = async (baslik: string, deger: string) => {
    const kutu = await screen.findByRole<HTMLInputElement>('textbox', { name: baslik });
    fireEvent.change(kutu, { target: { value: deger } });
    fireEvent.click(within(kutu.closest('li') as HTMLElement).getByRole('button', { name: 'Kaydet' }));
  };

  it('Stok ve malzeme > Sayım konusunda durur; boşken kapalı olduğunu söyler; kaydedince stok sorguları tazelenir', async () => {
    const { yazilan, bayat } = kur('sayim', hatirlatma(null));
    expect(await screen.findByText('Boş bırakılırsa hatırlatma kapalıdır; sayım yine yapılabilir.')).toBeTruthy();
    expect(bayat()).toEqual([false, false, false]);
    await yaz('Sayım hatırlatması (gün)', '30');
    await waitFor(() => { expect(bayat()).toEqual([true, true, true]); });
    expect(yazilan).toEqual([[`/ayarlar/${HATIRLATMA}/degistir`, 30]]);
  });

  it('"Varsayılana dön" hatırlatmayı kapatır ve aynı sorguları tazeler', async () => {
    const { yazilan, bayat } = kur('sayim', hatirlatma(30));
    fireEvent.click(await screen.findByRole('button', { name: 'Sayım hatırlatması (gün): varsayılana dön' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Varsayılana dön' }));
    await waitFor(() => { expect(bayat()).toEqual([true, true, true]); });
    expect(yazilan).toEqual([[`/ayarlar/${HATIRLATMA}/degistir`, null]]);
  });

  it('başka stok ayarı bu sorguları tazelemez', async () => {
    const { yazilan, bayat } = kur('lot', YOLDA);
    await yaz('Yolda süresi (dakika)', '120');
    await waitFor(() => { expect(yazilan).toHaveLength(1); });
    await screen.findByText('Ayar kaydedildi.');
    expect(bayat()).toEqual([false, false, false]);
  });
});
