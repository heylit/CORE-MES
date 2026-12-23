import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { BelgeSatiri, KucukResim } from '#paylasilan/sozlesme/belge-merkezi.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { Belgeler } from './Belgeler.tsx';
import { BEKLEME_MS } from './SatirOnizlemesi.tsx';

const satir = (id: number, ad: string, ek: Partial<BelgeSatiri> = {}): BelgeSatiri => ({
  id, ad, tur: 'teknik-resim', aktif: true, yayindakiHarf: 'A', sonHarf: 'A', yayindakiRevKodu: '01', sonRevKodu: '01', dosyaTuru: 'pdf', bagSayisi: 1,
  yuklendi: '2026-10-05T08:00:00.000Z', yukleyenAd: 'Deneme Teknik', guncellendi: '2026-11-20T08:00:00.000Z', surum: 2, bag: null, onizleme: null, ...ek,
});
const MALZEME = { hedefModul: 'malzemeler', hedefId: 41, kod: 'ORN-MM-41', ad: 'ORN flanş', kaynaktan: false } as const;
const SATIRLAR = [
  satir(1, 'ORN çizimli', { bag: MALZEME, bagSayisi: 3, onizleme: { revizyonId: 11, taslak: false } }),
  satir(2, 'ORN resimsiz', { bag: { ...MALZEME, kaynaktan: true }, bagSayisi: 0 }),
  satir(3, 'ORN makineli', { bag: { hedefModul: 'istasyonlar', hedefId: 5, kod: null, ad: 'Deneme Tezgah', kaynaktan: false }, onizleme: { revizyonId: 13, taslak: false } }),
  satir(4, 'ORN bağsız', { bagSayisi: 0 }),
];
const RESIM: KucukResim = { hedefId: 41, belgeId: 9, revizyonId: 90, harf: 'A', kareSayisi: 8, revUyumu: null };

let cagrilar: string[];
beforeEach(() => {
  cagrilar = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
    cagrilar.push(adres);
    const yol = adres.replace('/api', '');
    const json = (g: unknown, durum = 200) => new Response(JSON.stringify(g), { status: durum });
    if (yol === '/oturum') return json({ kullanici: { id: 1, ad: 'Deneme', islemler: ['sayfa.cizimler'] } });
    if (yol.startsWith('/cizimler?')) return json({ satirlar: SATIRLAR, toplam: 4, sayfa: 1, sayfaBoyu: 50 });
    if (yol.startsWith('/cizimler/kucuk-resimler')) return json({ resimler: [RESIM] });
    return json({ kod: 'BULUNAMADI', mesaj: 'yok' }, 404);
  }));
});
afterEach(() => { vi.useRealTimers(); cleanup(); vi.unstubAllGlobals(); });

async function ac() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <BildirimSaglayici>
        <MemoryRouter initialEntries={['/cizimler']}>
          <Routes><Route path="/cizimler" element={<Belgeler />} /><Route path="/cizimler/belge/:id" element={<p>Belge sayfası</p>} /></Routes>
        </MemoryRouter>
      </BildirimSaglayici>
    </QueryClientProvider>,
  );
  await screen.findByText('ORN çizimli');
  await vi.waitFor(() => { expect(tablodaki('ORN çizimli').querySelector('img')?.getAttribute('src')).toBe('/api/cizimler/kucuk-resim/90/0'); });
}
const tablodaki = (ad: string): HTMLElement => screen.getByText(ad).closest('tr')!;
const dugme = (ad: string) => screen.getByRole('button', { name: `${ad} önizlemesi` });
// jsdom'un işaretçi olayı pointerType taşımaz; React girişi pointerover'dan, çıkışı pointerout'tan kurar.
function isaretci(tur: 'pointerover' | 'pointerout', oge: Element, pointerType: string) {
  const o = new MouseEvent(tur, { bubbles: true });
  Object.defineProperty(o, 'pointerType', { value: pointerType });
  fireEvent(oge, o);
}
const onizleme = () => screen.queryByRole('tooltip');

describe('4854 Çizim Merkezi listesi', () => {
  it('bağlı malzeme, yüklenme tarihi ve yükleyen yazılır; malzeme olmayan bağ türüyle, bağsız belge açıkça', async () => {
    await ac();
    const a = within(tablodaki('ORN çizimli'));
    expect(a.getByText('ORN-MM-41')).toBeTruthy();
    expect(a.getByText('ORN flanş')).toBeTruthy();
    expect(a.getByText('ve 2 kayıt daha')).toBeTruthy();
    expect(a.getByText('05.10.2026')).toBeTruthy();
    expect(a.getByText('Deneme Teknik')).toBeTruthy();
    expect(within(tablodaki('ORN resimsiz')).getByText('Kaynak çizimden')).toBeTruthy();
    expect(within(tablodaki('ORN resimsiz')).queryByText(/kayıt daha/)).toBeNull();
    expect(within(tablodaki('ORN makineli')).getByText('Makine')).toBeTruthy();
    expect(within(tablodaki('ORN makineli')).getByText('Deneme Tezgah')).toBeTruthy();
    expect(within(tablodaki('ORN bağsız')).getByText('Bağlı değil')).toBeTruthy();
  });

  it('parça resmi tek istekle okunur; malzemesi olmayan belgede kendi önizlemesi, o da yoksa simge', async () => {
    await ac();
    expect(cagrilar.filter((c) => c.includes('kucuk-resimler'))).toEqual(['/api/cizimler/kucuk-resimler?hedefModul=malzemeler&idler=41']);
    expect(dugme('ORN makineli').querySelector('img')?.getAttribute('src')).toBe('/api/cizimler/3/revizyonlar/13/onizleme/0');
    expect(dugme('ORN bağsız').querySelector('img')).toBeNull();
  });

  it('fare belge adında durunca çizimin önizlemesi açılır, çekilince kapanır; geçerken açılmaz', async () => {
    await ac();
    vi.useFakeTimers();
    const ad = screen.getByText('ORN çizimli');
    isaretci('pointerover', ad, 'mouse');
    act(() => { vi.advanceTimersByTime(BEKLEME_MS - 1); });
    expect(onizleme()).toBeNull();
    act(() => { vi.advanceTimersByTime(1); });
    expect(within(onizleme()!).getByRole('img').getAttribute('src')).toBe('/api/cizimler/1/revizyonlar/11/onizleme/0');
    isaretci('pointerout', ad, 'mouse');
    expect(onizleme()).toBeNull();
  });

  it('dokunmatikte üzerine gelme açmaz; resme dokununca açılır, belge sayfasına gitmez, yeniden dokununca ve dışarı basınca kapanır', async () => {
    await ac();
    const d = dugme('ORN çizimli');
    vi.useFakeTimers();
    isaretci('pointerover', d, 'touch');
    act(() => { vi.advanceTimersByTime(BEKLEME_MS * 2); });
    expect(onizleme()).toBeNull();
    vi.useRealTimers();
    fireEvent.click(d);
    expect(onizleme()).toBeTruthy();
    expect(screen.queryByText('Belge sayfası')).toBeNull();
    fireEvent.click(d);
    expect(onizleme()).toBeNull();
    fireEvent.click(d);
    fireEvent.pointerDown(document.body);
    expect(onizleme()).toBeNull();
    fireEvent.click(d);
    const resim = within(onizleme()!).getByRole('img');
    fireEvent.pointerDown(resim);
    expect(onizleme()!.hasAttribute('data-sabit')).toBe(true);
    fireEvent.click(resim);
    expect(onizleme()).toBeNull();
    expect(screen.queryByText('Belge sayfası')).toBeNull();
    fireEvent.click(d);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onizleme()).toBeNull();
    fireEvent.click(screen.getByText('ORN çizimli'));
    expect(screen.getByText('Belge sayfası')).toBeTruthy();
  });

  it('belgenin önizlemesi yoksa parça resmi olduğu yazılarak gösterilir; hiçbiri yoksa söylenir', async () => {
    await ac();
    fireEvent.click(dugme('ORN resimsiz'));
    expect(within(onizleme()!).getByRole('img').getAttribute('src')).toBe('/api/cizimler/kucuk-resim/90/0');
    expect(within(onizleme()!).getByText(/bağlı parçanın resmi gösteriliyor/)).toBeTruthy();
    fireEvent.error(within(onizleme()!).getByRole('img'));
    expect(within(onizleme()!).getByText('Önizleme okunamadı')).toBeTruthy();
    isaretci('pointerout', dugme('ORN resimsiz'), 'mouse');
    expect(onizleme()).toBeTruthy();
    fireEvent.click(dugme('ORN resimsiz'));
    fireEvent.click(dugme('ORN bağsız'));
    expect(within(onizleme()!).getByText('Bu belgenin önizlemesi yok')).toBeTruthy();
  });
});
