import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { maddeGorunurMu, type IkinciMenuTanimi } from '#paylasilan/sayfa-tanimi.ts';
import { TUM_IKINCI_MENULER } from '#paylasilan/sayfalar.ts';
import type { HaftalikRaporCevabi } from '#paylasilan/sozlesme/uretim-emirleri-haftalik.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { HaftalikRapor } from './HaftalikRapor.tsx';

// 4318: haftalık rapor sayfası. Veriler uydurmadır.
const json = (govde: unknown) => new Response(JSON.stringify(govde), { status: 200 });
const BOS: HaftalikRaporCevabi = {
  hafta: '2026-W49', baslangic: '2026-11-30', bitis: '2026-12-06', suruyor: false, hedef: null, oncekiOzet: null, onceki: '2026-W48', sonraki: null,
  ozet: { tamamlanan: 0, zamaninda: null, terminiYok: 0, saglam: null, hurda: null, bitenAdim: 0, geciken: null, nedensiz: null },
  tamamlananlar: [], gecikenGruplari: [], gecikenler: [], gelecek: [], istasyonlar: [],
};
function kur(cevap: (yol: string) => HaftalikRaporCevabi, adres = '/uretim-emirleri/haftalik-rapor') {
  const yollar: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (a: string) => { const yol = a.replace('/api', ''); yollar.push(yol); return json(cevap(yol)); }));
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter initialEntries={[adres]}><HaftalikRapor /></MemoryRouter></BildirimSaglayici></QueryClientProvider>);
  return yollar;
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('haftalık rapor (4318)', () => {
  it('boş hafta: bölümler boş metinle, sonraki hafta kapalı; önceki hafta adresle istenir', async () => {
    const yollar = kur((yol) => (yol.includes('W48') ? { ...BOS, hafta: '2026-W48', baslangic: '2026-11-23', bitis: '2026-11-29', onceki: '2026-W47', sonraki: '2026-W49' } : BOS));
    expect(await screen.findByText('Bu hafta tamamlanan emir yok.')).toBeTruthy();
    expect(screen.getByText('Gecikme verisi yok.'), 'gecikme sayısı null iken "yok" denmez').toBeTruthy();
    expect(screen.getByText('Gelecek hafta termini olan açık emir yok.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Sonraki hafta' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Önceki hafta' }));
    expect(await screen.findByText('2026-W48')).toBeTruthy();
    expect(yollar).toContain('/uretim-emirleri/haftalik-rapor?hafta=2026-W48');
  });

  it('dolu hafta: zamanında yüzdesi, geç biten emir sapma rozeti, termin sonrası plan uyarısı', async () => {
    kur(() => ({
      ...BOS,
      ozet: { ...BOS.ozet, tamamlanan: 2, zamaninda: 0.5, saglam: 90, hurda: 10, bitenAdim: 7, geciken: 3, nedensiz: 1 },
      tamamlananlar: [{ emirId: 1, emirNo: 'ORN-UE-1', parca: 'ORN-Parça', adet: 100, saglam: 90, hurda: 10, termin: '2026-12-01', bitis: '2026-12-03', sapma: 2 }],
      gelecek: [{ emirId: 2, emirNo: 'ORN-UE-2', parca: 'ORN-Parça 2', termin: '2026-12-10', kalanAdim: 3, planBitis: '2026-12-12', risk: true }],
    }));
    expect(await screen.findByText('%50')).toBeTruthy();
    expect(screen.getAllByText('+2 gün').length).toBeGreaterThan(0);
    expect(screen.getAllByText(/termin sonrası/).length).toBeGreaterThan(0);
    expect(screen.getByText(/1 işin nedeni girilmedi/)).toBeTruthy();
  });

  it('gecikenler: grup rozeti, kayda bağlantı, bugünkü gecikme günü, nedeni girilmemiş iş; sıfır gecikmede "yok" metni', async () => {
    kur((yol) => (yol.includes('W48')
      ? { ...BOS, hafta: '2026-W48', ozet: { ...BOS.ozet, geciken: 0, nedensiz: 0 } }
      : {
        ...BOS,
        ozet: { ...BOS.ozet, geciken: 2, nedensiz: 1 },
        gecikenGruplari: [{ ad: 'Kalibrasyon', sayi: 2 }],
        gecikenler: [
          { kaynakAdi: 'Kalibrasyon vadesi', no: 'ORN-K1', baslik: 'ORN-Cihaz', yol: '/kalibrasyon', gecikmeGun: 4, neden: 'Kalite' },
          { kaynakAdi: 'Kalibrasyon vadesi', no: 'ORN-K2', baslik: 'ORN-Cihaz 2', yol: '/bildirim-merkezi/acik-takipler', gecikmeGun: null, neden: null },
        ],
      }));
    expect(await screen.findByText('Kalibrasyon 2')).toBeTruthy();
    expect(screen.getByText('Gecikme (bugün)')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'ORN-K1' }).getAttribute('href')).toBe('/kalibrasyon');
    expect(screen.getByText('4 iş günü')).toBeTruthy();
    expect(screen.getByText('Girilmedi')).toBeTruthy();
    expect(screen.getByText(/gecikme günü bugünkü değerdir/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Önceki hafta' }));
    expect(await screen.findByText('Gecikmede iş yok.')).toBeTruthy();
    expect(screen.queryByText(/gecikme günü bugünkü değerdir/), 'gün yokken açıklama yok').toBeNull();
  });

  it('ikinci menü maddesi yalnız yönetici ya da planlamaya görünür', () => {
    const madde = (TUM_IKINCI_MENULER as readonly IkinciMenuTanimi[]).flatMap((m) => m.gruplar.flatMap((g) => g.maddeler)).find((m) => m.yol === '/uretim-emirleri/haftalik-rapor');
    expect(madde).toBeTruthy();
    expect(maddeGorunurMu(madde!, ['arkon.yonetici'])).toBe(true);
    expect(maddeGorunurMu(madde!, ['uretim-emirleri.plana-al'])).toBe(true);
    expect(maddeGorunurMu(madde!, ['sayfa.uretim-emirleri'])).toBe(false);
  });
});
