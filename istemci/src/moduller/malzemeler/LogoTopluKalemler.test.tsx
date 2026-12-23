import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { LogoTopluKalemler, TOPLU_KALEM_SINIRI } from './LogoTopluKalemler.tsx';

// 4763 S5: Logo belgelerinde CORE'da olmayan malzemeleri birlikte ekleme. Sunucu cevapları sahtedir (ORN-).
const NO: Readonly<Record<string, number>> = { 'ORN-K-1': 1, 'ORN-K-2': 2, 'ORN-K-3': 3 };
const gecisSatiri = (kod: string) => ({
  logoKayitNo: NO[kod]!, kod, ad: `ORN ad ${kod}`, birimSeti: 'ADET', kartTuru: '12', aktif: true, stok: null, sonHareket: null, kullanimNedenleri: null,
  durum: kod === 'ORN-K-3' ? 'bagli' : 'yeni', koduUyar: true, topluBaglanir: false, topluAlinir: kod !== 'ORN-K-3', kararNedeni: null, tmi: null, farklar: [],
  logoyaGonder: { gonderilebilir: false, durum: null, hata: null },
});
const yanit = (g: unknown, durum = 200) => new Response(JSON.stringify(g), { status: durum });

function ac(kodlar: string[], bitti = vi.fn()) {
  const istekler: { yontem: string; yol: string; govde: unknown }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (a: string, o?: RequestInit) => {
    const u = new URL(a.replace('/api', ''), 'http://ornek.gecersiz');
    istekler.push({ yontem: o?.method ?? 'GET', yol: u.pathname, govde: o?.body === undefined ? null : JSON.parse(String(o.body)) });
    if (u.pathname === '/malzeme-secici-logo') {
      const kod = u.searchParams.get('q')!;
      return yanit({ durum: 'tamam', ileti: null, kartlar: kod in NO ? [{ logoKayitNo: NO[kod], kod, ad: 'ORN', birimSeti: 'ADET', kartTuru: '12', aktif: true, durum: 'yeni', koduUyar: true, tmi: null }] : [] });
    }
    if (u.pathname === '/logo-gecisi/malzeme-ekle') return yanit({ eklenen: 1 });
    if (u.pathname === '/malzeme-logo-gecisi') {
      const nolar = u.searchParams.get('kayitlar')!.split(',').map(Number);
      return yanit({ kartlar: Object.keys(NO).filter((k) => nolar.includes(NO[k]!)).map(gecisSatiri) });
    }
    if (u.pathname === '/malzeme-logo-durumu') return yanit({ karsiliklar: [{ cesit: 'tur', logoDegeri: '12', tmiDegeri: 'mamul' }, { cesit: 'birim', logoDegeri: 'ADET', tmiDegeri: 'adet' }], kartTuruSecenekleri: [] });
    if (u.pathname === '/malzeme-birimleri') return yanit({ birimler: [{ kod: 'adet', aktif: true }] });
    if (u.pathname === '/malzeme-logo-gecisi/toplu-al') {
      return yanit({
        islem: '7c9e6679-7425-40de-944b-e07fc1f90ae7', tur: 'al', basarili: [{ logoKayitNo: 1, kod: 'ORN-K-1', stokKodu: 'ORN-S-1', erp: 'yazildi', mevcutErpKodu: null }],
        atlanan: [{ logoKayitNo: 2, kod: 'ORN-K-2', neden: 'ORN birim yok' }],
      });
    }
    return yanit({ kod: 'BULUNAMADI', mesaj: 'Yok' }, 404);
  }));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      <BildirimSaglayici><MemoryRouter><LogoTopluKalemler kodlar={kodlar} kapat={() => undefined} bitti={bitti} /></MemoryRouter></BildirimSaglayici>
    </QueryClientProvider>);
  return { istekler, bitti };
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Logo belgelerinin malzemelerini birlikte ekle (4763 S5)', () => {
  it('önce önizler: eklenecekler, Logo\'da bulunamayan ve atlanacak kart ayrı yazılır; onaylanmadan kart açılmaz', async () => {
    const { istekler } = ac(['ORN-K-1', 'ORN-K-2', 'ORN-K-3', 'ORN-YOK-1']);
    expect(await screen.findByText(/malzeme Logo'da aranıyor/)).toBeTruthy();
    const p = within(await screen.findByRole('dialog', { name: "Toplu al: CORE'da taslak aç" }));
    expect(within(p.getByRole('list', { name: 'Eklenecek malzemeler' })).getAllByRole('listitem').map((l) => l.textContent)).toEqual(['ORN-K-1 ORN ad ORN-K-1 · ADET', 'ORN-K-2 ORN ad ORN-K-2 · ADET']);
    expect(within(p.getByRole('list', { name: 'Eklenemeyecek malzemeler' })).getAllByRole('listitem').map((l) => l.textContent)).toEqual(['ORN-YOK-1 Logo\'da ORN-YOK-1 kodlu kart bulunamadı.', 'ORN-K-3 Zaten bağlı']);
    expect(await p.findByRole('button', { name: '2 taslak aç' })).toBeTruthy();
    expect(istekler.some((i) => i.yol.endsWith('/toplu-al'))).toBe(false);
  });

  it('onaylanınca yalnız bulunan ve uygun kartlar gider; biri düşerse öteki açılır, düşen nedeniyle listelenir ve belgeler tazelenir', async () => {
    const { istekler, bitti } = ac(['ORN-K-1', 'ORN-K-2', 'ORN-K-3']);
    fireEvent.click(await screen.findByRole('button', { name: '2 taslak aç' }));
    const p = within(await screen.findByRole('dialog', { name: 'Toplu alma sonucu' }));
    expect(p.getByText('1 taslak açıldı, 1 atlandı.')).toBeTruthy();
    expect(p.getByText('ORN birim yok', { exact: false })).toBeTruthy();
    expect(istekler.find((i) => i.yol.endsWith('/toplu-al'))?.govde).toEqual({ kartlar: [{ logoKayitNo: 1, surum: null }, { logoKayitNo: 2, surum: null }], tur: null, birim: null });
    await waitFor(() => expect(bitti).toHaveBeenCalledTimes(1));
  });

  it('sınırdan fazla malzeme sonraya kalır', async () => {
    const { istekler } = ac(Array.from({ length: TOPLU_KALEM_SINIRI + 3 }, (_, i) => `ORN-Y-${String(i)}`));
    expect(await screen.findByText(/en çok 50 malzeme; kalan 3 malzemeyi sonra ekleyin/)).toBeTruthy();
    expect(istekler.filter((i) => i.yol === '/malzeme-secici-logo')).toHaveLength(TOPLU_KALEM_SINIRI);
  });
});
