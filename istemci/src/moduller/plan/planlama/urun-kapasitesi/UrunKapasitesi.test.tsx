import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router-dom';
import type { UrunKapasitesiCevabi } from '#paylasilan/sozlesme/urun-kapasitesi.ts';
import { UrunKapasitesi } from './UrunKapasitesi.tsx';
import { AYLAR, ayli, cevap, istasyon, op, urun } from './test-veri.ts';

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
function kur(cevapVer: (yol: string) => Response, adres = '/plan/urun-kapasitesi', islemler: string[] = ['sayfa.recete-rota']): string[] {
  const istekler: string[] = [];
  vi.stubGlobal('fetch', vi.fn((a: string) => {
    const yol = a.replace(/^\/api/, '');
    if (yol === '/oturum') return Promise.resolve(json(200, { kullanici: { id: 1, ad: 'ORN', islemler } }));
    istekler.push(yol);
    return Promise.resolve(cevapVer(yol));
  }));
  const Adres = () => <output data-testid="adres">{useLocation().search}</output>;
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter initialEntries={[adres]}><UrunKapasitesi /><Adres /></MemoryRouter></QueryClientProvider>);
  return istekler;
}
const goster = (c: UrunKapasitesiCevabi, adres?: string, islemler?: string[]) => kur(() => json(200, c), adres, islemler);
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

// Ayda 100 saatlik tek istasyon: ORN-1 ayda 60 + 60 saat, ORN-2 80 saat ister.
const iki = cevap([
  urun(2, ayli({ 0: 80 }), [op(10, 1, ayli({ 0: 80 }))]),
  urun(1, ayli({ 0: 1300 }), [op(10, 1, ayli({ 0: 1300 })), op(20, null, ayli({ 0: 1300 }), { fason: true, terminGun: 7, dkAdet: null, birimDk: null, yukDk: ayli({}) })]),
], [istasyon({ id: 1 })]);
const satiri = (ad: string | RegExp): HTMLElement => screen.getByRole('rowheader', { name: ad }).closest('tr')!;

describe('Ürün kapasite planı ekranı (5548)', () => {
  it('yetişmeyen ürün önce açılır; başlık, darboğaz ve paylaşım cümlesi; fason satırı sayı uydurmaz', async () => {
    goster(iki);
    const s = await screen.findByRole('region', { name: 'Sonuç' });
    expect(within(s).getByText('ORN-1')).toBeTruthy();
    expect(within(s).getByRole('heading').textContent).toBe('Yetişmiyor: Aralık 2027 sonunda 170 adet eksik kalır');
    expect(s.textContent).toContain('Darboğaz ORN İstasyon 1');
    expect(screen.getByText('Dönüş 7 gün; firmanın adet sınırı bilinmiyor')).toBeTruthy();
    expect(within(satiri(/Plan adedi/)).getAllByRole('cell')[0]!.textContent).toBe('1.300');
  });

  it('operasyon açılınca adedin nereden çıktığı görünür; öteki ürünler sayılmayınca saat tek ürünündür', async () => {
    goster(iki);
    fireEvent.click(await screen.findByRole('button', { name: /OP 10/ }));
    expect(within(satiri('Tezgâhın toplam saati')).getAllByRole('cell')[0]!.textContent).toBe('100');
    expect(within(satiri('Etkinlik')).getAllByRole('cell')[0]!.textContent).toBe('%80');
    expect(within(satiri('Bu ürüne düşen saat')).getAllByRole('cell')[0]!.textContent).toBe('94bölündü');
    // 480 dk x 20 gün x 2 tezgâh x %80 / 60 dk.
    expect(within(satiri(/günde 1 vardiyayla/)).getAllByRole('cell')[0]!.textContent).toBe('256');
    fireEvent.click(screen.getByRole('checkbox', { name: /Öteki ürünlerin işini de say/ }));
    expect(within(satiri('Bu ürüne düşen saat')).getAllByRole('cell')[0]!.textContent).toBe('100');
    expect(within(satiri('Öteki ürünlere giden saat')).getAllByRole('cell')[0]!.textContent).toBe('—');
  });

  it('ürün, dönem ve etkinlik adrestedir; dönem ve etkinlik sunucudan yeniden okunur', async () => {
    const istekler = goster(iki, '/plan/urun-kapasitesi?urun=2');
    expect(within(await screen.findByRole('region', { name: 'Sonuç' })).getByText('ORN-2')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '3 ay ileri' }));
    await waitFor(() => { expect(istekler.at(-1)).toBe('/plan/urun-kapasitesi?ilkAy=2027-04'); });
    fireEvent.click(screen.getByRole('button', { name: 'Gerçekleşen, son 3 ay' }));
    await waitFor(() => { expect(istekler.at(-1)).toBe('/plan/urun-kapasitesi?ilkAy=2027-04&etkinlik=gerceklesen'); });
    expect(screen.getByTestId('adres').textContent).toBe('?urun=2&ilkAy=2027-04&etkinlik=gerceklesen');
    fireEvent.click(within(screen.getByRole('group', { name: 'Yetişmeyen ürünler' })).getByRole('button', { name: /ORN-1/ }));
    expect(within(screen.getByRole('region', { name: 'Sonuç' })).getByText('ORN-1')).toBeTruthy();
  });

  it('geri kaldığı kesin ürün sonucu eksik olsa da listededir; kesin olan yoksa sonucu eksik ürün sayısı yazar', async () => {
    const adet = ayli({ 0: 220 });
    goster(cevap([urun(1, adet, [op(10, 1, adet)], { terminsiz: 5 })], [istasyon({ id: 1 })]));
    expect(within(await screen.findByRole('group', { name: 'Yetişmeyen ürünler' })).getByRole('button', { name: /ORN-1.*Geriden gelir, sonuç eksik/ })).toBeTruthy();
    cleanup(); vi.unstubAllGlobals();
    goster(cevap([urun(1, ayli({ 0: 10 }), [op(10, 1, ayli({ 0: 10 }))], { terminsiz: 5 })], [istasyon({ id: 1 })]));
    expect(await screen.findByText('1 ürünün sonucu eksik; geri kaldığı kesin olan yok.')).toBeTruthy();
  });

  it('önceki boş ayda yapılan iş kendi satırında yazar; öne üretme kapanınca satır kalkar', async () => {
    const adet = ayli({ 1: 250 });
    goster(cevap([urun(1, adet, [op(10, 1, adet)])], [istasyon({ id: 1 })]));
    await screen.findByRole('region', { name: 'Rota ve aylar' });
    const sut = (ad: RegExp) => within(satiri(ad)).getAllByRole('cell')[1]!.textContent;
    expect([sut(/OP 10/), sut(/^Önceden yapılan/), sut(/^Çıkabilecek adet/), sut(/Birikmiş açık/)]).toEqual(['100−50', '100', '200', '−50']);
    fireEvent.click(screen.getByRole('checkbox', { name: /Boş ayda öne üret/ }));
    expect(screen.queryByRole('rowheader', { name: /^Önceden yapılan/ })).toBeNull();
  });

  it('yarı yoldaki işte fark ve renk operasyonun kalanına göredir: başlık yetişir derken hücre kırmızı olmaz', async () => {
    const t = ayli({ 0: 130 }), kalan = ayli({ 0: 10 });
    goster(cevap([urun(1, ayli({}), [op(10, 1, kalan), op(20, 2, t, { dkAdet: 6, birimDk: 6, yukDk: t.map((x) => x * 6) })], { emirli: t })], [istasyon({ id: 1 }), istasyon({ id: 2 })]));
    expect(within(await screen.findByRole('region', { name: 'Sonuç' })).getByRole('heading').textContent).toBe('Her ay yetişir');
    const h = within(satiri(/OP 10/)).getAllByRole('cell')[0]!;
    expect([h.textContent, h.getAttribute('data-ton')]).toEqual(['100+90', null]);
  });

  it('K18: geçmiş ayda plan ve sonuç yazılmaz, "geçti" yazar', async () => {
    goster({ ...iki, ilkAy: '2026-11' });
    await screen.findByRole('region', { name: 'Rota ve aylar' });
    expect(screen.getAllByText('geçti')).toHaveLength(2);
    expect(within(satiri(/Plan adedi/)).getAllByRole('cell').slice(0, 3).map((x) => x.textContent)).toEqual(['—', '—', '1.300']);
    expect(within(satiri(/Birikmiş açık/)).getAllByRole('cell')[0]!.textContent).toBe('—');
  });

  it('süresi olmayan operasyonda neden ve rotanın bağlantısı; rotayı göremeyende bağlantı yok; "yetişir" yazmaz', async () => {
    const c = cevap([urun(5, ayli({ 0: 10 }), [op(30, 1, ayli({}), { suresizAdet: 10, dkAdet: null, birimDk: null })])], [istasyon({ id: 1 })]);
    goster(c);
    expect((await screen.findByRole('region', { name: 'Sonuç' })).textContent).toContain('Sonuç eksik');
    expect((await screen.findByRole('link', { name: 'Rotayı aç' })).getAttribute('href')).toBe('/recete-rota/schema?urun=5');
    expect(document.body.textContent).not.toMatch(/Her ay yetişir/);
    cleanup(); vi.unstubAllGlobals();
    goster(c, undefined, []);
    await screen.findByText(/OP 30 İş 30: süresi yok/);
    expect(screen.queryByRole('link', { name: 'Rotayı aç' })).toBeNull();
  });

  it('bugünkü rotada olmayan iş ayrı başlıktadır; stok okuyamayana stok yazılmaz; Gerçekleşen yetkisizde nedenini söyler', async () => {
    goster(cevap([urun(1, ayli({ 0: 10 }), [op(10, 1, ayli({ 0: 10 })), op(15, 1, ayli({ 0: 5 }), { tur: 'eski' })], { serbestStok: null })], [istasyon({ id: 1 })], { gerceklesenAcik: false, stokGorunur: false }));
    expect(await screen.findByText('Bugünkü rotada olmayan işler')).toBeTruthy();
    expect(screen.queryByText('Serbest stok')).toBeNull();
    expect(screen.queryByRole('button', { name: /Gerçekleşen/ })).toBeNull();
    expect(screen.getByText(/Gerçekleşen için tezgâh verimliliğini/)).toBeTruthy();
  });

  it('boş veride tablo çizilmez; hata iletisi yeniden denenir; dokuz geri kalan üründe ilk üçü görünür', async () => {
    goster(cevap([], []));
    expect(await screen.findByText('Açık sipariş ve üretim emri yok')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
    cleanup(); vi.unstubAllGlobals();
    let n = 0;
    kur(() => { n += 1; return n === 1 ? json(500, {}) : json(200, iki); });
    fireEvent.click(await screen.findByRole('button', { name: 'Yeniden dene' }));
    expect(await screen.findByRole('region', { name: 'Sonuç' })).toBeTruthy();
    cleanup(); vi.unstubAllGlobals();
    goster(cevap(Array.from({ length: 9 }, (_, i) => urun(i + 1, ayli({ 0: 2000 + i }), [op(10, 1, ayli({ 0: 2000 + i }))])), [istasyon({ id: 1 })], { aylar: AYLAR }));
    const g = await screen.findByRole('group', { name: 'Yetişmeyen ürünler' });
    expect(within(g).getAllByRole('button')).toHaveLength(4);
    fireEvent.click(within(g).getByRole('button', { name: 'Tümünü göster (9)' }));
    expect(within(g).getAllByRole('button')).toHaveLength(10);
  });
});
