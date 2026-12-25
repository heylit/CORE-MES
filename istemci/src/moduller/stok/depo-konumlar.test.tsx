import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { GOZ_DEGISTI_NEDENI } from '#paylasilan/sayim-yigini.ts';
import type { BakiyeSatiri, Hareket, KonumAyrintiCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { rotalar } from './rotalar.tsx';
import { DEPOCU, OKUYUCU, json, sunucuKur } from './test-ortak.tsx';

// 4604: Depo ve konumlar iki sekme (Konumlar tek tablo; Depo haritası içinde Raflar ve gözler, Fabrika zemini cipi); eski `bolum`
// adresleri doğru sekmeyi açar. Konum içi Malzemeler, Hareketler ve Sayım; hareket ve sayım uçtan konuma süzülmüş gelir. Veriler uydurmadır.
const RAFCI: Kullanici = { id: 8, ad: 'Deneme Rafçı', islemler: ['sayfa.stok', 'stok.raf-yaz'] };
const bakiye: BakiyeSatiri = {
  id: 501, malzemeId: 921, malzemeAd: 'Deneme flanş', konumId: 41, konumKod: 'A-01-1', partiId: 77, partiEtiketi: 'LOT-DENEME-77', miktar: '10.000',
  ilkGiris: '2026-10-28T09:00:00+03:00', ambalaj: null, statuId: null, kaliteDurumu: 'serbest',
};
const KONUM: KonumAyrintiCevabi = {
  konum: { id: 41, kod: 'A-01-1', tur: 'raf_gozu', ad: null, depoId: 1, depoKod: 'ANA', rafId: null, bolmeNo: null, katNo: null, sonSayim: null, aktif: true, satirSayisi: 1, haritaGozId: null, haritaAlanId: null, surum: 3 },
  raf: null, bakiyeler: [bakiye], haritaYeri: null, zemin: null, pasif: null, sonHareketId: 90,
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

describe('Depo ve konumlar (4604: iki sekme)', () => {
  it('telefonda konum karttır: kod başlık, ad, yer ve malzeme görünür (4867)', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('max-width'), media: q, addEventListener: () => undefined, removeEventListener: () => undefined }));
    const satir = { ...KONUM.konum, ad: 'Deneme göz', yer: 'ORN-DEPO A1', malzemeSayisi: 2, ilkMalzemeAd: 'Deneme flanş' };
    sunucuKur(OKUYUCU, { ...DEPO_YOLLARI, 'GET /stok/konumlar': () => json(200, sayfa([satir])) });
    ac('/stok/depo');
    const kart = (await screen.findByText('A-01-1')).closest('tr')!;
    expect(kart.closest('.tc-tablo-kap')?.getAttribute('data-kip')).toBe('kart');
    const gorunur = (b: string) => kart.querySelector(`td[data-baslik="${b}"]:not([data-kart-gizli])`)?.textContent;
    expect([gorunur('Kod'), gorunur('Ad'), gorunur('Yer'), gorunur('Malzeme')]).toEqual(['A-01-1', 'Deneme göz', 'ORN-DEPO A1', 'Deneme flanş +1']);
    expect(gorunur('Son sayım')).toBeUndefined();
  });

  it('şeritte yalnız Konumlar ve Depo haritası; tanım yetkilisinde de Raflar ve Ayarlar yok, Konumlar tek tablo (cip yok)', async () => {
    sunucuKur(OKUYUCU, DEPO_YOLLARI);
    ac('/stok/depo');
    expect(await sekmeAdlari('Depo ve konumlar bölümleri')).toEqual(['Konumlar', 'Depo haritası']);
    expect(screen.queryByRole('group', { name: 'Konum görünümü' })).toBeNull();
    expect(await screen.findByLabelText('Konum ara')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Haritadan eşle' })).toBeNull();
    cleanup(); vi.unstubAllGlobals();
    sunucuKur(RAFCI, DEPO_YOLLARI);
    ac('/stok/depo');
    expect(await sekmeAdlari('Depo ve konumlar bölümleri')).toEqual(['Konumlar', 'Depo haritası']);
  });

  it('5047: Konumlar tablosu konumu açanı ve son düzenleyeni yazar', async () => {
    const satir = { ...KONUM.konum, yer: null, ilkMalzemeAd: null, malzemeSayisi: 0, iz: { acan: { ad: 'Deneme Açan', zaman: '2026-12-01T09:00:00+03:00' }, duzenleyen: { ad: 'Deneme Düzenleyen', zaman: '2026-12-02T10:30:00+03:00' } } };
    sunucuKur(OKUYUCU, { ...DEPO_YOLLARI, 'GET /stok/konumlar': () => json(200, sayfa([satir])) });
    ac('/stok/depo');
    expect(await screen.findByTitle('Açan: Deneme Açan, 01.12.2026 09:00')).toBeTruthy();
    expect(screen.getByTitle('Düzenleyen: Deneme Düzenleyen, 02.12.2026 10:30')).toBeTruthy();
  });

  it.each([
    ['fason', 'Konumlar', '/stok/konumlar?tur=fason'],
    ['malzemeler', 'Konumlar', '/stok/konumlar'],
    ['ayarlar', 'Konumlar', '/stok/konumlar'],
    ['zemin', 'Depo haritası', '/stok/zemin'],
    ['harita', 'Depo haritası', '/stok/harita-ozeti'],
    ['raflar', 'Depo haritası', '/stok/harita-ozeti'],
  ])('eski ?bolum=%s adresi %s sekmesini açar, kendi ucunu ister', async (bolum, sekme, uc) => {
    const istekler = sunucuKur(OKUYUCU, DEPO_YOLLARI);
    ac(`/stok/depo?bolum=${bolum}`);
    await sekmeAdlari('Depo ve konumlar bölümleri');
    expect(seciliSekme('Depo ve konumlar bölümleri')).toBe(sekme);
    await waitFor(() => expect(istekler.some((i) => i.yol.startsWith(uc))).toBe(true));
  });

  it('eski ?bolum=fason adresi tablonun tür süzgecine iner', async () => {
    sunucuKur(OKUYUCU, DEPO_YOLLARI);
    ac('/stok/depo?bolum=fason');
    await waitFor(() => expect(konum()).toBe('/stok/depo?tur=fason'));
  });

  it('Depo haritası sekmesinde Raflar ve gözler ile Fabrika zemini cipi; sekme ve cip adrese yazılır', async () => {
    sunucuKur(OKUYUCU, DEPO_YOLLARI);
    ac('/stok/depo');
    await sekmeAdlari('Depo ve konumlar bölümleri');
    fireEvent.click(screen.getByRole('tab', { name: 'Depo haritası' }));
    await waitFor(() => expect(konum()).toBe('/stok/depo?bolum=harita'));
    expect(basiliCip('Harita görünümü')).toBe('Raflar ve gözler');
    fireEvent.click(within(screen.getByRole('group', { name: 'Harita görünümü' })).getByRole('button', { name: 'Fabrika zemini' }));
    await waitFor(() => expect(konum()).toBe('/stok/depo?bolum=zemin'));
    fireEvent.click(screen.getByRole('tab', { name: 'Konumlar' }));
    await waitFor(() => expect(konum()).toBe('/stok/depo'));
    expect(screen.queryByRole('group', { name: 'Harita görünümü' })).toBeNull();
  });

  it('Konumlar satırında yer (bölüm ve kare aralığı) ve malzeme sunucudan gelir; haritada olmayan konum işaretlenir', async () => {
    const satir = (id: number, kod: string, ek: Record<string, unknown>) => ({ id, kod, tur: 'raf_gozu', ad: null, depoId: 1, depoKod: 'ANA', rafId: null, bolmeNo: null, katNo: null,
      sonSayim: null, aktif: true, satirSayisi: 1, haritaGozId: null, haritaAlanId: null, surum: 1, yer: null, ilkMalzemeAd: null, malzemeSayisi: 0, ...ek });
    sunucuKur(OKUYUCU, { ...DEPO_YOLLARI, 'GET /stok/konumlar': () => json(200, sayfa([
      satir(1, 'A1', { yer: 'ORN-DEP B1-C1', ilkMalzemeAd: 'Deneme flanş', malzemeSayisi: 3 }),
      satir(2, 'ESKI-1', { tur: 'depo_zemini' }),
    ])) });
    ac('/stok/depo');
    const tablo = await screen.findByRole('table', { name: 'Konumlar' });
    const ilk = within(tablo).getByText('A1').closest('tr')!;
    expect(within(ilk).getByText('ORN-DEP B1-C1')).toBeTruthy();
    expect(within(ilk).getByText('Deneme flanş +2')).toBeTruthy();
    expect(within(within(tablo).getByText('ESKI-1').closest('tr')!).getByText('Haritada yok')).toBeTruthy();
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

  it('Sayım sekmesi fazla ve eksik sayımları birlikte, yeniden eskiye gösterir; Kör sayım aynı bölümde açılır', async () => {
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
    const sayim = await screen.findByRole('table', { name: 'Sayılacak satırlar' });
    expect(within(sayim).getByLabelText('Sayılan Deneme flanş LOT-DENEME-77')).toBeTruthy();
    expect(within(sayim).queryByText('Sistemde')).toBeNull();
    // Dar ekranda sayı kutusu malzemenin yanında kalsın: yalnız iki sütun, lot malzeme adının altında.
    expect(within(sayim).getAllByRole('columnheader').map((x) => x.textContent)).toEqual(['Malzeme / lot', 'Sayılan']);
    expect(within(sayim).getByText('Deneme flanş').closest('td')?.textContent).toContain(KONUM.bakiyeler[0]!.partiEtiketi ?? 'Parti bilinmiyor');
    expect(konum()).toBe('/stok/depo/konumlar/41?bolum=sayim');
    // 4927: sayım sürerken Malzemeler miktarı göstermez, yazılan sayı bölüm değişince kaybolmaz.
    fireEvent.change(within(sayim).getByLabelText('Sayılan Deneme flanş LOT-DENEME-77'), { target: { value: '7' } });
    fireEvent.click(screen.getByRole('tab', { name: /^Malzemeler/ }));
    const malzemeler = screen.getByRole('table', { name: 'Gözdeki stok' });
    expect(within(malzemeler).queryByText('Sistemde')).toBeNull();
    expect(within(malzemeler).queryByLabelText(/^Sayılan/)).toBeNull();
    expect(screen.getByText('Sayım sürüyor; sistem miktarı sayım bitince görünür.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Sayıma dön' }));
    expect((screen.getByLabelText('Sayılan Deneme flanş LOT-DENEME-77') as HTMLInputElement).value).toBe('7');
    fireEvent.click(screen.getByRole('button', { name: 'Vazgeç' }));
    expect(await screen.findByRole('table', { name: 'Hareketler' })).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: /^Malzemeler/ }));
    expect(within(screen.getByRole('table', { name: 'Gözdeki stok' })).getByText('Sistemde')).toBeTruthy();
  });

  it('4927: kayıt hata verirse yazılan sayı yerinde kalır', async () => {
    sunucuKur(DEPOCU, { 'GET /stok/konumlar/41': () => json(200, KONUM), 'GET /stok/hareketler': () => json(200, BOS), 'POST /stok/sayim': () => json(409, { kod: 'CAKISMA', mesaj: 'Deneme çakışması' }) });
    ac('/stok/konumlar/41?bolum=sayim');
    fireEvent.click(await screen.findByRole('button', { name: /Kör sayım/ }));
    fireEvent.change(await screen.findByLabelText('Sayılan Deneme flanş LOT-DENEME-77'), { target: { value: '7' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sayımı kaydet' }));
    expect((await screen.findAllByText(/Deneme çakışması/)).length).toBeGreaterThan(0);
    expect((screen.getByLabelText('Sayılan Deneme flanş LOT-DENEME-77') as HTMLInputElement).value).toBe('7');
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

  it('4690: gözdeki stokta arama satırları daraltır, Rafa yerleştir bulunan satırın penceresini açar; tek satırda arama yok', async () => {
    const kabul = { ...KONUM, konum: { ...KONUM.konum, kod: 'KABUL', tur: 'kabul' as const } };
    const ikinci: BakiyeSatiri = { ...bakiye, id: 502, malzemeId: 922, malzemeAd: 'Deneme çubuk', partiId: 78, partiEtiketi: 'LOT-DENEME-78' };
    const istekler = sunucuKur(DEPOCU, { 'GET /stok/konumlar/41': () => json(200, { ...kabul, bakiyeler: [bakiye, ikinci] }) });
    ac('/stok/konumlar/41');
    const kutu = await screen.findByRole('searchbox', { name: 'Gözdeki stokta ara' });
    const tablo = () => screen.getByRole('table', { name: 'Gözdeki stok' });
    expect(within(tablo()).getAllByRole('button', { name: 'Rafa yerleştir' })).toHaveLength(2);
    fireEvent.change(kutu, { target: { value: 'cubuk' } });
    expect(within(tablo()).queryByText('Deneme flanş')).toBeNull();
    fireEvent.click(within(tablo()).getByRole('button', { name: 'Rafa yerleştir' }));
    await waitFor(() => expect(istekler.some((i) => i.yol === '/stok/rafa-yerlestir/502')).toBe(true));
    fireEvent.change(kutu, { target: { value: 'olmayan' } });
    expect(screen.getByText('Aramaya uyan stok yok.')).toBeTruthy();
    cleanup();
    sunucuKur(DEPOCU, { 'GET /stok/konumlar/41': () => json(200, kabul) });
    ac('/stok/konumlar/41');
    await screen.findByRole('table', { name: 'Gözdeki stok' });
    expect(screen.queryByRole('searchbox', { name: 'Gözdeki stokta ara' })).toBeNull();
  });

  it('4690: kör sayımda aramayla gizlenen satıra yazılan miktar da kaydedilir', async () => {
    const ikinci: BakiyeSatiri = { ...bakiye, id: 502, malzemeId: 922, malzemeAd: 'Deneme çubuk', partiId: 78, partiEtiketi: 'LOT-DENEME-78' };
    const istekler = sunucuKur(DEPOCU, { 'GET /stok/konumlar/41': () => json(200, { ...KONUM, bakiyeler: [bakiye, ikinci] }), 'GET /stok/hareketler': () => json(200, BOS), 'POST /stok/sayim': () => json(200, { hareketIdler: [1], onayaGiden: 0 }) });
    ac('/stok/konumlar/41?bolum=sayim');
    fireEvent.click(await screen.findByRole('button', { name: /Kör sayım/ }));
    fireEvent.change(await screen.findByLabelText('Sayılan Deneme flanş LOT-DENEME-77'), { target: { value: '9' } });
    fireEvent.change(screen.getByRole('searchbox', { name: 'Gözdeki stokta ara' }), { target: { value: 'çubuk' } });
    fireEvent.change(screen.getByLabelText('Sayılan Deneme çubuk LOT-DENEME-78'), { target: { value: '4' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sayımı kaydet' }));
    await waitFor(() => expect((istekler.find((i) => i.yontem === 'POST')?.govde as { satirlar: unknown[] } | undefined)?.satirlar).toEqual([
      { malzemeId: 921, partiId: 77, sayilanMiktar: '9' }, { malzemeId: 922, partiId: 78, sayilanMiktar: '4' }]));
  });

  it('4997: lotun iki durumu birlikte sayılır; biri boşken kayıt kapalıdır ve eksik satır söylenir; gövde durumu ve okunan miktarı taşır', async () => {
    const islenmis: BakiyeSatiri = { ...bakiye, id: 502, statuId: 3, miktar: '5.000', yolda: '2.000' };
    const karantina: BakiyeSatiri = { ...bakiye, id: 503, malzemeId: 922, malzemeAd: 'Deneme çubuk', partiId: 78, partiEtiketi: 'LOT-DENEME-78', kaliteDurumu: 'karar_bekliyor' };
    const istekler = sunucuKur(DEPOCU, { 'GET /stok/hareketler': () => json(200, BOS), 'GET /stok/konumlar/41': () => json(200, { ...KONUM, bakiyeler: [bakiye, karantina, islenmis] }), 'POST /stok/sayim': () => json(200, { hareketIdler: [1], onayaGiden: 1 }) });
    ac('/stok/konumlar/41?bolum=sayim');
    fireEvent.click(await screen.findByRole('button', { name: /Kör sayım/ }));
    const kutular = await screen.findAllByLabelText(/^Sayılan /);
    // Aynı lotun durumları alt alta: flanş serbest, flanş işlem görmüş, çubuk.
    expect(kutular.map((x) => x.getAttribute('aria-label')?.includes('flanş'))).toEqual([true, true, false]);
    expect(screen.getByText('2 gönderildi, alınmadı; buradaysa saymayın.')).toBeTruthy();
    const kaydet = screen.getByRole<HTMLButtonElement>('button', { name: 'Sayımı kaydet' });
    fireEvent.change(kutular[0]!, { target: { value: '9' } });
    expect(kaydet.disabled).toBe(true);
    expect(screen.getByText(/Aynı lotun bütün durumları birlikte sayılır\. Boş kalan: Deneme flanş \(.+\)\. Hiç yoksa 0 yazın\./)).toBeTruthy();
    expect(kutular[1]!.getAttribute('aria-invalid')).toBe('true');
    fireEvent.change(kutular[1]!, { target: { value: '3' } });
    expect(kaydet.disabled).toBe(false);
    fireEvent.click(kaydet);
    await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST')?.govde).toEqual({
      konumId: 41, okunanHareketId: 90,
      satirlar: [
        { malzemeId: 921, partiId: 77, sayilanMiktar: '9', beklenenMiktar: '10.000' },
        { malzemeId: 921, partiId: 77, sayilanMiktar: '3', statuId: 3, kaliteDurumu: 'serbest', beklenenMiktar: '5.000', beklenenYolda: '2.000' },
      ],
    }));
  });

  it('5013: sayılabilen eksi satır kutusuyla ve açıklamasıyla gelir; sayılmayan nedeniyle altta yazar', async () => {
    const eksi: BakiyeSatiri = { ...bakiye, id: 502, statuId: 3, miktar: '-5.000', sayilmazNedeni: null };
    const bekleyen: BakiyeSatiri = { ...bakiye, id: 503, malzemeId: 922, malzemeAd: 'Deneme çubuk', partiId: null, partiEtiketi: null, statuId: 3, miktar: '-1.000', sayilmazNedeni: 'UE-7 açık; OP 10 sayımı bu satırı kapatır.' };
    sunucuKur(DEPOCU, { 'GET /stok/hareketler': () => json(200, BOS), 'GET /stok/konumlar/41': () => json(200, { ...KONUM, bakiyeler: [eksi, bekleyen] }) });
    ac('/stok/konumlar/41?bolum=sayim');
    fireEvent.click(await screen.findByRole('button', { name: /Kör sayım/ }));
    expect((await screen.findAllByLabelText(/^Sayılan /)).map((x) => x.getAttribute('aria-label')?.includes('flanş'))).toEqual([true]);
    expect(screen.getByText('Sayılabilir. Kaydı eksi kalmış; gözdeki miktar yazılır, hiç yoksa 0.')).toBeTruthy();
    expect(screen.getByText(/^Sayılmaz: Deneme çubuk \(.+\): UE-7 açık; OP 10 sayımı bu satırı kapatır\.$/)).toBeTruthy();
  });

  it('4997: stok sayılırken değiştiyse göz yeniden açılır, yazılanlar ve düğme silinir; başka engelde düğme çıkmaz', async () => {
    let okuma = 0;
    let neden: string | undefined;
    sunucuKur(DEPOCU, {
      'GET /stok/hareketler': () => json(200, BOS), 'POST /stok/sayim': () => json(409, { kod: 'CAKISMA', mesaj: 'Deneme engeli', ayrinti: { malzemeId: 921, neden } }),
      'GET /stok/konumlar/41': () => { okuma += 1; return json(200, KONUM); },
    });
    ac('/stok/konumlar/41?bolum=sayim');
    fireEvent.click(await screen.findByRole('button', { name: /Kör sayım/ }));
    const kutu = () => screen.findByLabelText<HTMLInputElement>('Sayılan Deneme flanş LOT-DENEME-77');
    fireEvent.change(await kutu(), { target: { value: '9' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sayımı kaydet' }));
    expect((await screen.findAllByText(/Deneme engeli/)).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Gözü yeniden aç' })).toBeNull();
    neden = GOZ_DEGISTI_NEDENI;
    fireEvent.click(screen.getByRole('button', { name: 'Sayımı kaydet' }));
    const yeniden = await screen.findByRole('button', { name: 'Gözü yeniden aç' });
    const once = okuma;
    fireEvent.click(yeniden);
    await waitFor(() => expect(okuma).toBeGreaterThan(once));
    expect((await kutu()).value).toBe('');
    expect(screen.queryByRole('button', { name: 'Gözü yeniden aç' })).toBeNull();
    // Vazgeçilip yeniden sayılırken eski engelin düğmesi durmaz.
    fireEvent.change(await kutu(), { target: { value: '9' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sayımı kaydet' }));
    await screen.findByRole('button', { name: 'Gözü yeniden aç' });
    fireEvent.click(screen.getByRole('button', { name: 'Vazgeç' }));
    fireEvent.click(await screen.findByRole('button', { name: /Kör sayım/ }));
    expect((await kutu()).value).toBe('');
    expect(screen.queryByRole('button', { name: 'Gözü yeniden aç' })).toBeNull();
  });

  it('sayım kaydı yoksa boş metin, sıfır satır uydurulmaz', async () => {
    sunucuKur(DEPOCU, { 'GET /stok/konumlar/41': () => json(200, KONUM), 'GET /stok/hareketler': () => json(200, BOS) });
    ac('/stok/konumlar/41?bolum=sayim');
    expect(await screen.findByText('Bu konumda sayım farkı kaydı yok.')).toBeTruthy();
  });
});
