import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { TdAyrintiCevabi } from '#paylasilan/sozlesme/kalite-merkezi-td-uclari.ts';
import { TD_SORULAR } from '#paylasilan/tedarikci-degerlendirme-sorulari.ts';
import { BildirimSaglayici } from '../../../../ortak/arayuz/Bildirim.tsx';
import { SicilKarti } from './Sicil.tsx';

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum, headers: { 'content-type': 'application/json' } });
type Cevap = NonNullable<TdAyrintiCevabi['degerlendirme']>['cevaplar'][number];
const olumlu = (no: string): Cevap => {
  const s = TD_SORULAR.find((x) => x.no === no)!;
  return { soruNo: no, cevap: s.ters === true || s.belge === true ? 'hayir' : 'evet', gerekce: null, belgeKimligi: null, gecerlilikBitis: null, belgeAdi: null };
};
const ayrinti = (cevaplar: Cevap[], ek: Partial<NonNullable<TdAyrintiCevabi['degerlendirme']>> = {}): TdAyrintiCevabi => ({
  firma: { id: 7, kod: 'TED-ORN-7', ad: 'ORN- Talaş' }, durum: null, kaynak: null, ilkPuan: null, anlikPuan: null, sonrakiDegerlendirme: null, durumSurumu: null, muafiyetTuru: null, muafiyetler: [],
  degerlendirme: { id: 3, tur: 'ilk', asama: 'taslak', surum: 2, cevaplar, degerlendirenler: ['Deneme Satın Alma'], gonderen: null, gonderim: null,
    aciklama: null, degerlendirenMi: false, ...ek },
  durumGecmisi: [],
  gecmis: [{ id: 3, tur: 'ilk', asama: 'taslak', puan: null, sonuc: null, olusturma: '2026-12-10T09:00:00+03:00', olusturan: 'Deneme Satın Alma', onaylayan: null, onay: null }],
});
let gonderilen: unknown[] = [];
function ac(islemler: string[], a: TdAyrintiCevabi) {
  gonderilen = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, istek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    if (yol === '/oturum') return json(200, { kullanici: { id: 9, ad: 'Deneme', islemler } });
    if (yol === '/kalite-merkezi/tedarikci-degerlendirmeleri/firma/7') return json(200, a);
    if (yol === '/kalite-merkezi/tedarikci-degerlendirmeleri/3/onayla') { gonderilen.push({ onayla: JSON.parse(String(istek?.body)) }); return json(200, { surum: 5 }); }
    if (yol === '/kalite-merkezi/tedarikci-degerlendirmeleri/3/cevaplar') { gonderilen.push(JSON.parse(String(istek?.body))); return json(200, { surum: 3, puan: null }); }
    return json(404, {});
  }));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <BildirimSaglayici><MemoryRouter><SicilKarti firmaId={7} geri={() => undefined} /></MemoryRouter></BildirimSaglayici>
    </QueryClientProvider>,
  );
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('4513 D2 ilk değerlendirme formu', () => {
  it('boş soru varken puan tire, boş sorular listelenir ve "Onaya gönder" pasif', async () => {
    ac(['kalite-merkezi.tedarikci-gor', 'kalite-merkezi.tedarikci-degerlendir'], ayrinti(TD_SORULAR.filter((s) => s.no !== '4.2').map((s) => olumlu(s.no))));
    expect(await screen.findByText('Boş: 4.2')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Onaya gönder/ })).toHaveProperty('disabled', true);
    expect(screen.getByText('1 soru boş')).toBeTruthy();
    expect(screen.queryByText('0,00')).toBeNull();
  });

  it('cevap seçilince puan anında hesaplanır; başlık oranı ve RİSKLİ başlıkta görünür', async () => {
    const cevaplar = TD_SORULAR.filter((s) => s.no !== '2.3').map((s) => olumlu(s.no)).map((c) => (c.soruNo === '2.1' || c.soruNo === '2.2' ? { ...c, cevap: 'hayir' as const } : c));
    ac(['kalite-merkezi.tedarikci-gor', 'kalite-merkezi.tedarikci-degerlendir'], ayrinti(cevaplar));
    await screen.findByText('Boş: 2.3');
    fireEvent.click(within(screen.getByRole('radiogroup', { name: '2.3 cevabı' })).getByRole('radio', { name: 'Hayır' }));
    // Teklif başlığı 1/4 = 0,25 RİSKLİ; belge soruları Hayır: Kalite 9/10, Tasarım 12/13, Tesis 3/6, Bilişim 3/4.
    expect(screen.getByText(/2\. Teklif ve sözleşme · ağırlık 8 · oran 0,25 · RİSKLİ/)).toBeTruthy();
    const puan = (10 + 8 * 0.25 + 20 * 0.9 + 7 + 20 * (12 / 13) + 10 + 8 + 7 + 5 * 0.5 + 5 * 0.75);
    expect(screen.getByText(puan.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }))).toBeTruthy();
  });

  it('U/D gerekçesiz kaydedilemez; gerekçe yazılınca yalnız değişen cevap sürümle gider', async () => {
    ac(['kalite-merkezi.tedarikci-gor', 'kalite-merkezi.tedarikci-degerlendir'], ayrinti([olumlu('1.1')]));
    fireEvent.click(within(await screen.findByRole('radiogroup', { name: '1.2 cevabı' })).getByRole('radio', { name: 'U/D' }));
    expect(screen.getByText('Tamamlanmamış: 1.2')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Kaydet/ })).toHaveProperty('disabled', true);
    fireEvent.change(screen.getByLabelText(/U\/D gerekçesi/), { target: { value: 'Deneme gerekçe' } });
    fireEvent.click(screen.getByRole('button', { name: /Kaydet/ }));
    await vi.waitFor(() => { expect(gonderilen).toHaveLength(1); });
    expect(gonderilen[0]).toEqual({ surum: 2, cevaplar: [{ soruNo: '1.2', cevap: 'ud', gerekce: 'Deneme gerekçe', belgeKimligi: null, gecerlilikBitis: null }] });
  });

  it('U/D seçilemeyen soruda U/D düğmesi yok; Kalite (yazma işlemi yok) cevapları değiştiremez', async () => {
    ac(['kalite-merkezi.tedarikci-gor'], ayrinti([olumlu('1.1')]));
    const grup = await screen.findByRole('radiogroup', { name: '3.2 cevabı' });
    expect(within(grup).queryByRole('radio', { name: 'U/D' })).toBeNull();
    expect(within(screen.getByRole('radiogroup', { name: '1.1 cevabı' })).getByRole('radio', { name: 'Evet' })).toHaveProperty('disabled', true);
    expect(screen.queryByRole('button', { name: /Kaydet/ })).toBeNull();
  });

  it('4513 D3: onay bekleyen değerlendirmede Kalite Onayla ile sürümü gönderir; değerlendiren Kalite kişisi onaylayamaz (ipucu)', async () => {
    const tam = TD_SORULAR.map((s) => olumlu(s.no));
    ac(['kalite-merkezi.tedarikci-gor', 'kalite-merkezi.tedarikci-onayla'], ayrinti(tam, { asama: 'onay_bekliyor' }));
    fireEvent.click(await screen.findByRole('button', { name: /Onayla/ }));
    await vi.waitFor(() => { expect(gonderilen).toEqual([{ onayla: { surum: 2 } }]); });
    cleanup();
    ac(['kalite-merkezi.tedarikci-gor', 'kalite-merkezi.tedarikci-onayla'], ayrinti(tam, { asama: 'onay_bekliyor', degerlendirenMi: true }));
    const dugme = await screen.findByRole('button', { name: /Onayla/ });
    expect(dugme).toHaveProperty('disabled', true);
    expect(dugme.getAttribute('title')).toMatch(/onaylayamaz/);
    expect(screen.queryByRole('button', { name: /Onaya gönder/ })).toBeNull();
  });

  it('4513 D3: form tam ve kaydedilmişse satın alma Onaya gönder düğmesini kullanabilir', async () => {
    ac(['kalite-merkezi.tedarikci-gor', 'kalite-merkezi.tedarikci-degerlendir'], ayrinti(TD_SORULAR.map((s) => olumlu(s.no))));
    expect(await screen.findByRole('button', { name: /Onaya gönder/ })).toHaveProperty('disabled', false);
  });
});
