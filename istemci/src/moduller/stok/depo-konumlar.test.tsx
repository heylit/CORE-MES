import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type { BakiyeSatiri, Hareket, KonumAyrintiCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { rotalar } from './rotalar.tsx';
import { DEPOCU, OKUYUCU, json, sunucuKur } from './test-ortak.tsx';

// 4470 D6 (T14): Depo ve konumlar dört sekme; konum ve harita görünümleri sekme içinde cip; eski `bolum` adresleri doğru
// sekmeyi açar. Konum içi Malzemeler, Hareketler ve Sayım; hareket ve sayım uçtan konuma süzülmüş gelir. Veriler uydurmadır.
const RAFCI: Kullanici = { id: 8, ad: 'Deneme Rafçı', islemler: ['sayfa.stok', 'stok.raf-yaz'] };
const bakiye: BakiyeSatiri = {
  id: 501, malzemeId: 921, malzemeAd: 'Deneme flanş', konumId: 41, konumKod: 'A-01-1', partiId: 77, partiEtiketi: 'LOT-DENEME-77', miktar: '10.000',
  ilkGiris: '2026-10-28T09:00:00+03:00', ambalaj: null, statuId: null, kaliteDurumu: 'serbest',
};
const KONUM: KonumAyrintiCevabi = {
  konum: { id: 41, kod: 'A-01-1', tur: 'raf_gozu', ad: null, depoId: 1, depoKod: 'ANA', rafId: null, bolmeNo: null, katNo: null, sonSayim: null, aktif: true, satirSayisi: 1, haritaGozId: null, haritaAlanId: null, surum: 3 },
  raf: null, bakiyeler: [bakiye], haritaYeri: null, zemin: null,
};
const hareket = (id: number, tur: Hareket['tur'], zaman: string, malzemeAd: string): Hareket => ({
  id, zaman, tur, malzemeId: 921, malzemeAd, partiId: null, partiEtiketi: null, kaynakKonumId: 41, kaynakKonumKod: 'A-01-1',
  hedefKonumId: null, hedefKonumKod: null, miktar: '1.000', onayliEksi: false, girisKaynagi: null, cikisNedeni: null, uretimEmriId: null, emirNo: null, geriAlinanId: null, geriAlindi: false,
  fisId: null, fisNo: null, kisiAd: 'Deneme Depocu', aciklama: null, kaynakStatuId: null, hedefStatuId: null,
} as Hareket);
const sayfa = <T,>(satirlar: T[]) => ({ satirlar, toplam: satirlar.length, sayfa: 1, sayfaBoyu: 50 });
const BOS = sayfa([]);
const DEPO_YOLLARI = {
  'GET /stok/konumlar': () => json(200, BOS), 'GET /stok/konum-malzemeleri': () => json(200, BOS),
  'GET /stok/harita-ozeti': () => json(200, { bolum: 0, goz: 0, alan: 0, eslenmemis: 0, deposuzYer: 0, bagsizKonumlar: [], bolumler: [] }),
  'GET /stok/zemin': () => json(200, { bolumler: [], istasyonlar: [] }), 'GET /stok/raflar': () => json(200, { raflar: [] }),
  'GET /stok/depolar': () => json(200, { depolar: [] }),
};

function Konum() {
  const { pathname, search } = useLocation();
  return <output data-testid="konum">{pathname + search}</output>;
}
function ac(adres: string) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={istemci}>
      <BildirimSaglayici>
        <MemoryRouter initialEntries={[adres]}>
          <Konum />
          <Routes>{rotalar.map((r) => <Route key={r.yol} path={r.yol} element={<r.ekran />} />)}</Routes>
        </MemoryRouter>
      </BildirimSaglayici>
    </QueryClientProvider>,
  );
}
const konum = () => screen.getByTestId('konum').textContent;
const sekmeAdlari = async (etiket: string) => within(await screen.findByRole('tablist', { name: etiket })).getAllByRole('tab').map((t) => t.textContent);
const seciliSekme = (etiket: string) => within(screen.getByRole('tablist', { name: etiket })).getByRole('tab', { selected: true }).textContent;
const basiliCip = (etiket: string) => within(screen.getByRole('group', { name: etiket })).getByRole('button', { pressed: true }).textContent;

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Depo ve konumlar (4470 D6, T14)', () => {
  it('şeritte Konumlar, Depo haritası, Raflar; Ayarlar yalnız tanım işlemiyle (yalnız stok.raf-yaz yeter)', async () => {
    sunucuKur(OKUYUCU, DEPO_YOLLARI);
    ac('/stok/depo');
    expect(await sekmeAdlari('Depo ve konumlar bölümleri')).toEqual(['Konumlar', 'Depo haritası', 'Raflar']);
    expect(basiliCip('Konum görünümü')).toBe('Bütün konumlar');
    cleanup(); vi.unstubAllGlobals();
    sunucuKur(RAFCI, DEPO_YOLLARI);
    ac('/stok/depo');
    await waitFor(async () => expect(await sekmeAdlari('Depo ve konumlar bölümleri')).toEqual(['Konumlar', 'Depo haritası', 'Raflar', 'Ayarlar']));
  });

  it.each([
    ['fason', 'Konumlar', 'Konum görünümü', 'Fason kutuları', '/stok/konumlar?tur=fason&sayfaBoyu=200'],
    ['malzemeler', 'Konumlar', 'Konum görünümü', 'Konumdaki malzemeler', '/stok/konum-malzemeleri'],
    ['zemin', 'Depo haritası', 'Harita görünümü', 'Fabrika zemini', '/stok/zemin'],
    ['harita', 'Depo haritası', 'Harita görünümü', 'Raflar ve gözler', '/stok/harita-ozeti'],
  ])('eski ?bolum=%s adresi %s sekmesini ve cipini açar, kendi ucunu ister', async (bolum, sekme, cipler, cip, uc) => {
    const istekler = sunucuKur(OKUYUCU, DEPO_YOLLARI);
    ac(`/stok/depo?bolum=${bolum}`);
    await sekmeAdlari('Depo ve konumlar bölümleri');
    expect(seciliSekme('Depo ve konumlar bölümleri')).toBe(sekme);
    expect(basiliCip(cipler)).toBe(cip);
    await waitFor(() => expect(istekler.some((i) => i.yol.startsWith(uc))).toBe(true));
  });

  it.each([['raflar'], ['ayarlar'], ['harita']])('?bolum=%s: konum görünümü cipleri yalnız Konumlar sekmesinde, harita cipleri yalnız Depo haritasında', async (bolum) => {
    sunucuKur({ ...RAFCI }, DEPO_YOLLARI);
    ac(`/stok/depo?bolum=${bolum}`);
    await waitFor(() => expect(seciliSekme('Depo ve konumlar bölümleri')).toBe(bolum === 'harita' ? 'Depo haritası' : bolum === 'raflar' ? 'Raflar' : 'Ayarlar'));
    expect(screen.queryByRole('group', { name: 'Konum görünümü' })).toBeNull();
    expect(screen.queryByRole('group', { name: 'Harita görünümü' }) !== null).toBe(bolum === 'harita');
  });

  it('sekme ilk görünümünü, cip kendi görünümünü adrese yazar; okuyucuya ?bolum=ayarlar adresi sekmeyi gösterir', async () => {
    sunucuKur(OKUYUCU, DEPO_YOLLARI);
    ac('/stok/depo?bolum=fason');
    await sekmeAdlari('Depo ve konumlar bölümleri');
    fireEvent.click(screen.getByRole('tab', { name: 'Depo haritası' }));
    await waitFor(() => expect(konum()).toBe('/stok/depo?bolum=harita'));
    fireEvent.click(within(screen.getByRole('group', { name: 'Harita görünümü' })).getByRole('button', { name: 'Fabrika zemini' }));
    await waitFor(() => expect(konum()).toBe('/stok/depo?bolum=zemin'));
    fireEvent.click(screen.getByRole('tab', { name: 'Konumlar' }));
    await waitFor(() => expect(konum()).toBe('/stok/depo'));
    cleanup(); vi.unstubAllGlobals();
    sunucuKur(OKUYUCU, DEPO_YOLLARI);
    ac('/stok/depo?bolum=ayarlar');
    expect(await sekmeAdlari('Depo ve konumlar bölümleri')).toContain('Ayarlar');
  });
});

describe('Konum içi sekmeler (4470 D6, T14)', () => {
  it('okuyucuda Malzemeler ve Hareketler; Sayım yok, ?bolum=sayim Malzemeler açar ve sayım uçlarını istemez', async () => {
    const istekler = sunucuKur(OKUYUCU, { 'GET /stok/konumlar/41': () => json(200, KONUM) });
    ac('/stok/konumlar/41?bolum=sayim');
    expect((await sekmeAdlari('A-01-1 bölümleri')).map((a) => a?.replace(/\d.*$/, ''))).toEqual(['Malzemeler', 'Hareketler']);
    expect(seciliSekme('A-01-1 bölümleri')).toMatch(/^Malzemeler/);
    expect(screen.getByRole('table', { name: 'Gözdeki stok' })).toBeTruthy();
    expect(istekler.some((i) => i.yol.includes('tur=sayim'))).toBe(false);
  });

  it('Hareketler sekmesi konumun hareketlerini konumla ister; boşsa söyler', async () => {
    const istekler = sunucuKur(OKUYUCU, { 'GET /stok/konumlar/41': () => json(200, KONUM), 'GET /stok/hareketler': () => json(200, BOS) });
    ac('/stok/konumlar/41');
    fireEvent.click(await screen.findByRole('tab', { name: 'Hareketler' }));
    expect(await screen.findByText('Hareket yok.')).toBeTruthy();
    expect(konum()).toBe('/stok/depo/konumlar/41?bolum=hareketler');
    expect(istekler.map((i) => i.yol)).toContain('/stok/hareketler?konumId=41&sayfaBoyu=50');
    expect(screen.getByRole('link', { name: 'CSV ve süzgeç' }).getAttribute('href')).toBe('/stok?bolum=yapilanlar&konumId=41');
  });

  it('Sayım sekmesi fazla ve eksik sayımları birlikte, yeniden eskiye gösterir; Kör sayım Malzemeler\'de sayımı açar', async () => {
    const istekler = sunucuKur(DEPOCU, {
      'GET /stok/konumlar/41': () => json(200, KONUM),
      'GET /stok/hareketler?konumId=41&tur=sayim_fazla&sayfaBoyu=50': () => json(200, sayfa([hareket(1, 'sayim_fazla', '2026-11-01T09:00:00+03:00', 'Deneme eski')])),
      'GET /stok/hareketler?konumId=41&tur=sayim_eksik&sayfaBoyu=50': () => json(200, sayfa([hareket(2, 'sayim_eksik', '2026-11-05T09:00:00+03:00', 'Deneme yeni')])),
    });
    ac('/stok/konumlar/41?bolum=sayim');
    const tablo = await screen.findByRole('table', { name: 'Hareketler' });
    const adlar = within(tablo).getAllByText(/^Deneme (eski|yeni)$/).map((x) => x.textContent);
    expect(adlar).toEqual(['Deneme yeni', 'Deneme eski']);
    expect(istekler.some((i) => i.yol === '/stok/hareketler?konumId=41&tur=sayim_fazla&sayfaBoyu=50')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: /Kör sayım/ }));
    const sayim = await screen.findByRole('table', { name: 'Gözdeki stok' });
    expect(within(sayim).getByLabelText('Sayılan Deneme flanş')).toBeTruthy();
    expect(within(sayim).queryByText('Sistemde')).toBeNull();
    expect(konum()).toBe('/stok/depo/konumlar/41');
  });

  it('boş gözde Sayım sekmesinde Kör sayım düğmesi yok', async () => {
    sunucuKur(DEPOCU, { 'GET /stok/konumlar/41': () => json(200, { ...KONUM, bakiyeler: [] }), 'GET /stok/hareketler': () => json(200, BOS) });
    ac('/stok/konumlar/41?bolum=sayim');
    expect(await screen.findByText('Bu konumda sayım farkı kaydı yok.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Kör sayım/ })).toBeNull();
  });

  it('Malzemeler sekme sayısı malzeme çeşididir: iki partili tek malzeme 1', async () => {
    const ikinci: BakiyeSatiri = { ...bakiye, id: 502, partiId: 78, partiEtiketi: 'LOT-DENEME-78', miktar: '3.000' };
    sunucuKur(OKUYUCU, { 'GET /stok/konumlar/41': () => json(200, { ...KONUM, bakiyeler: [bakiye, ikinci] }) });
    ac('/stok/konumlar/41');
    const tablo = await screen.findByRole('table', { name: 'Gözdeki stok' });
    expect(within(tablo).getAllByText('Deneme flanş')).toHaveLength(2);
    expect(screen.getByRole('tab', { name: /^Malzemeler/ }).textContent).toMatch(/^Malzemeler1(\D|$)/);
  });

  it('sayım kaydı yoksa boş metin, sıfır satır uydurulmaz', async () => {
    sunucuKur(DEPOCU, { 'GET /stok/konumlar/41': () => json(200, KONUM), 'GET /stok/hareketler': () => json(200, BOS) });
    ac('/stok/konumlar/41?bolum=sayim');
    expect(await screen.findByText('Bu konumda sayım farkı kaydı yok.')).toBeTruthy();
  });
});
