import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { GitmeyenBelgelerCevabi } from '#paylasilan/sozlesme/logo.ts';
import { GitmeyenBelgeler } from './GitmeyenBelgeler.tsx';
import { neYapmali, type GitmeyenBelge } from './gitmeyen.ts';

const belge = (ek: Partial<GitmeyenBelge> = {}): GitmeyenBelge => ({
  belge: 'siparis', belgeAdi: 'Satın alma siparişi', no: 41, islem: 'gonder', durum: 'durdu', neden: 'cari', eksikKartlar: [],
  kayit: { no: 'ORN-SP-41', tarih: '2026-12-03', firma: 'ORN Tedarik', yol: '/satin-alma/siparisler?siparis=41' }, ...ek,
});
const json = (kod: number, govde: unknown) => new Response(JSON.stringify(govde), { status: kod });
function ac(cevap: () => Response, islemler = ['logo.giden-oku']) {
  const istekler: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => { istekler.push(`${secenek?.method ?? 'GET'} ${adres}`); return cevap(); }));
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  istemci.setQueryData(['oturum'], { id: 7, ad: 'Deneme Kişi', islemler });
  const s = render(<QueryClientProvider client={istemci}><MemoryRouter><GitmeyenBelgeler /></MemoryRouter></QueryClientProvider>);
  return { ...s, istekler };
}
const liste = (...belgeler: GitmeyenBelge[]) => () => json(200, { belgeler, kesildi: false } satisfies GitmeyenBelgelerCevabi);
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Logo\'ya gitmeyen kendi belgeleri (4947 madde 23 a)', () => {
  it('ne yapmalı: düzeltilecek neden adımını ve göndereni söyler; yazılıp yazılmadığı bilinmeyen belgede düzeltme istemez; kendiliğinden gidecek olan bunu söyler', () => {
    for (const neden of ['cari', 'birim', 'kart', 'hizmet-yonu', 'belirsiz', 'diger'] as const) {
      const m = neYapmali({ durum: 'durdu', neden });
      expect(m.includes('yeniden gönderir'), neden).toBe(neden !== 'diger' && neden !== 'belirsiz');
      expect(m, neden).toMatch(/sistem yöneticisi/);
    }
    expect(neYapmali({ durum: 'durdu', neden: null })).toBe(neYapmali({ durum: 'durdu', neden: 'diger' }));
    expect(neYapmali({ durum: 'yeniden-denenecek', neden: 'belirsiz' })).toMatch(/elle girmeyin/);
    expect(neYapmali({ durum: 'yeniden-denenecek', neden: null })).toMatch(/Kendiliğinden yeniden denenir/);
    expect(neYapmali({ durum: 'kart-bekliyor', neden: null })).toMatch(/Eksik kart.*kendiliğinden/);
    expect(neYapmali({ durum: 'proje-bekliyor', neden: null })).toMatch(/Proje.*kendiliğinden/);
    expect(neYapmali({ durum: 'sirada', neden: null })).toMatch(/bir şey yapmanız gerekmez/);
  });

  it('duran belge üstte; no kayda, eksik kart kartına götürür; gönder düğmesi yoktur', async () => {
    const { istekler } = ac(liste(
      belge({ no: 1, durum: 'sirada', neden: null, kayit: { no: 'ORN-SP-1', tarih: null, firma: null, yol: null } }),
      belge({ no: 2, durum: 'kart-bekliyor', neden: null, eksikKartlar: [{ kod: 'HM-ORN-1', yol: '/malzemeler?kart=orn-1' }, { kod: 'HM-ORN-2', yol: null }], kayit: null }),
      belge(),
    ));
    const satirlar = within(await screen.findByRole('table', { name: 'Logo\'ya gitmeyen belgeler' })).getAllByRole('row').slice(1);
    expect(satirlar.map((s) => s.querySelector('strong')?.textContent)).toEqual(['ORN-SP-41', 'Satın alma siparişi', 'ORN-SP-1']);
    const [durdu, kart, sirada] = satirlar.map((s) => within(s));
    expect(durdu!.getByRole('link', { name: 'ORN-SP-41' }).getAttribute('href')).toBe('/satin-alma/siparisler?siparis=41');
    expect(durdu!.getByText('Satın alma siparişi · ORN Tedarik · 03.12.2026')).toBeTruthy();
    expect(durdu!.getByText(/cari kodunu denetleyin/)).toBeTruthy();
    expect(kart!.getByText('CORE no 2')).toBeTruthy();
    expect(kart!.getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')])).toEqual([['HM-ORN-1', '/malzemeler?kart=orn-1']]);
    expect(kart!.getByText(/HM-ORN-2/)).toBeTruthy();
    expect(sirada!.queryByRole('link')).toBeNull();
    expect(screen.queryByRole('button', { name: /gönder/i })).toBeNull();
    expect(istekler).toEqual(['GET /api/logo/gitmeyen-belgeler']);
  });

  it('aynı kaydın iki belgesini CORE no ayırır; başlıktaki sayı sırada olanı katmaz', async () => {
    ac(liste(belge(), belge({ no: 42 }), belge({ no: 43, durum: 'sirada', neden: null, kayit: { no: 'ORN-SP-43', tarih: null, firma: null, yol: null } })));
    const tablo = within(await screen.findByRole('table', { name: 'Logo\'ya gitmeyen belgeler' }));
    expect(tablo.getAllByText(/CORE no/).map((e) => e.textContent)).toEqual(['41', '42'].map((no) => `Satın alma siparişi · ORN Tedarik · 03.12.2026 · CORE no ${no}`));
    expect(screen.getByRole('heading', { name: /gitmeyen belgeler/ }).parentElement?.textContent).toMatch(/belgeler2$/);
  });

  it('boş, kesilmiş ve okunamayan liste; hata yeniden denenir', async () => {
    ac(liste());
    expect(await screen.findByText('Gitmeyen belge yok')).toBeTruthy();
    cleanup();
    ac(() => json(200, { belgeler: [belge()], kesildi: true }));
    expect(await screen.findByText(/en eski 500 belge/)).toBeTruthy();
    cleanup();
    let bozuk = true;
    ac(() => (bozuk ? json(500, { kod: 'SUNUCU', mesaj: 'Olmadı.' }) : liste(belge())()));
    const dugme = await screen.findByRole('button', { name: /yeniden dene|yenile/i });
    bozuk = false;
    fireEvent.click(dugme);
    expect(await screen.findByRole('link', { name: 'ORN-SP-41' })).toBeTruthy();
  });

  it('izni olmayana istek gitmez, nedeni yazar', () => {
    const { istekler } = ac(liste(belge()), ['sayfa.logo', 'satin-alma.yaz']);
    expect(screen.getByText('Bu listeyi görme yetkiniz yok.')).toBeTruthy();
    expect(istekler).toEqual([]);
  });
});
