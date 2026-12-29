import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type { DefterFarklariCevabi, MalzemelerCevabi, MalzemeStokSatiri, SahipsizStatuluCevabi, TurListesiCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { rotalar } from './rotalar.tsx';
import { gorunumAdresi } from './Malzemeler.tsx';
import { OKUYUCU, json, sunucuKur } from './test-ortak.tsx';

// 4470 D5 (T13): tür cipi aynı sayfada eski tür listesini açar; durum görünümleri ve eski Sahipsiz statülü, Defter
// farkları sayfaları Malzemeler'in görünümüdür. Veriler uydurmadır.
const DENETCI: Kullanici = { id: 7, ad: 'Deneme Müdür', islemler: ['sayfa.stok', 'stok.eksi-onayla'] };
const SATIR: MalzemeStokSatiri = { malzemeId: 901, ad: 'Deneme sac', stokKodu: 'HM-001', tur: 'hammadde', birim: 'kg', toplam: '3', serbest: '3', statude: '0', rezerve: '0', kritikSeviye: null, durum: 'tanimsiz', konumSayisi: 1, konumlar: [{ kod: 'A-01-02', katNo: 2, miktar: '3' }], kategoriAdi: null, kartDurumu: null, varsayilanKonum: null, sonHareket: null };
const MALZEMELER: MalzemelerCevabi = { satirlar: [SATIR], toplam: 1, sayfa: 1, sayfaBoyu: 50 };
const PANEL = { malzemeCesidi: 1, kritik: 2, eksi: 3, kabulde: 4 };
const KIMYASAL: TurListesiCevabi = { bugun: '2026-11-04', satirlar: [{ ...SATIR, malzemeId: 1, ad: 'Deneme bor yağı', stokKodu: 'KIM-1', tur: 'sarf', birim: 'lt', alanlar: { marka: 'Deneme marka' }, sktTakipli: true, enYakinSkt: '2026-10-01', sktGecmisMiktar: '4' }] };
const SAHIPSIZ: SahipsizStatuluCevabi = { satirlar: [{ malzemeId: 902, malzemeKod: 'HM-002', malzemeAd: 'Deneme statülü çubuk', statuId: 7, kaliteDurumu: 'serbest', miktar: '10.000', ayrilan: '6.000', sahipsiz: '4.000', konumlar: ['IST-01'] }] };
const DEFTER: DefterFarklariCevabi = {
  kararIzleri: [], isler: null, parcaSahibi: null,
  karsilastirma: { id: 3, zaman: '2026-11-01T02:05:00+03:00', farkSayisi: 1 },
  farklar: [{ malzemeId: 921, malzemeAd: 'Deneme flanş', konumId: 41, konumKod: 'A-01-1', partiId: null, lotNo: null, statuId: null, kaliteDurumu: 'serbest', bakiye: '4.000', defter: '1.500' }],
  stokSatiri: 12,
};
const YOLLAR = {
  'GET /stok/malzemeler': () => json(200, MALZEMELER), 'GET /stok/panel': () => json(200, PANEL),
  'GET /stok/tur-listeleri/kimyasal': () => json(200, KIMYASAL),
  'GET /stok/tur-listeleri/takim': () => json(200, { bugun: '2026-11-04', satirlar: [] }), 'GET /stok/tur-listeleri/aparat': () => json(200, { bugun: '2026-11-04', satirlar: [] }), 'GET /stok/sahipsiz-statulu': () => json(200, SAHIPSIZ),
  'GET /stok/defter-farklari': () => json(200, DEFTER), 'GET /stok/statuler': () => json(200, { statuler: [] }),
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
const gorunum = (ad: RegExp) => screen.findByRole('button', { name: ad });

describe('Malzemeler tablosu: tür cipi ve görünümler (4470 D5, T13)', () => {
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it('telefonda malzeme karttır; Sütunlar ve sayfa boyu tablonun "..." menüsündedir, Rahat yoktur (4867)', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('max-width'), media: q, addEventListener: () => undefined, removeEventListener: () => undefined }));
    const istekler = sunucuKur(OKUYUCU, YOLLAR);
    ac('/stok/malzemeler');
    const kart = (await screen.findByText('Deneme sac')).closest('tr')!;
    expect(kart.closest('.tc-tablo-kap')?.getAttribute('data-kip')).toBe('kart');
    expect(kart.querySelector('td[data-baslik="Serbest"]:not([data-kart-gizli])')?.textContent).toContain('3');
    for (const ad of ['Sütunlar', 'Rahat']) expect(screen.queryByRole('button', { name: ad })).toBeNull();
    expect(screen.queryByRole('combobox', { name: 'Sayfa boyu' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Sayfada 100 kayıt göster', hidden: true }));
    await waitFor(() => expect(istekler.some((i) => i.yol.startsWith('/stok/malzemeler') && i.yol.includes('sayfaBoyu=100'))).toBe(true));
    fireEvent.click(screen.getByRole('button', { name: 'Kartta görünenler', hidden: true }));
    const pencere = await screen.findByRole('dialog', { name: 'Kartta görünenler' });
    expect(within(pencere).getAllByRole('checkbox').map((k) => k.closest('label')?.textContent)).toEqual(['Serbest', 'Durum', 'Konumlar']);
    fireEvent.click(within(pencere).getByRole('checkbox', { name: 'Serbest' }));
    await waitFor(() => expect(document.querySelector('td[data-baslik="Serbest"]')).toBeNull());
    fireEvent.click(within(pencere).getByRole('checkbox', { name: 'Serbest' }));
  });

  it('telefonda tür listesinin araçları tek "..." menüsündedir', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('max-width'), media: q, addEventListener: () => undefined, removeEventListener: () => undefined }));
    sunucuKur(OKUYUCU, YOLLAR);
    ac('/stok/malzemeler?tur=kimyasal');
    const kart = (await screen.findByText('Deneme bor yağı')).closest('tr')!;
    expect(kart.closest('.tc-tablo-kap')?.getAttribute('data-kip')).toBe('kart');
    expect(screen.queryByRole('button', { name: 'Sütunlar' })).toBeNull();
    const menu = document.querySelectorAll('.tc-tablo-arac .tc-tablo-gorunum');
    expect(menu).toHaveLength(1);
    expect(within(menu[0] as HTMLElement).getByRole('button', { name: 'Kartta görünenler', hidden: true })).toBeTruthy();
    expect(within(menu[0] as HTMLElement).getByRole('button', { name: 'CSV dışa aktar', hidden: true })).toBeTruthy();
  });

  it('geniş ekranda Sütunlar, Rahat ve Sayfa boyu ayrı ayrı durur', async () => {
    sunucuKur(OKUYUCU, YOLLAR);
    ac('/stok/malzemeler');
    await screen.findByText('Deneme sac');
    for (const ad of ['Sütunlar', 'Rahat']) expect(screen.getByRole('button', { name: ad })).toBeTruthy();
    expect(screen.getByRole('combobox', { name: 'Sayfa boyu' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Kartta görünenler', hidden: true })).toBeNull();
  });

  it('Kimyasal cipi aynı sayfada eski Kimyasallar listesini açar (aynı uç, SKT sütunu); arama taşınır, Bütün türler geri döner', async () => {
    const istekler = sunucuKur(OKUYUCU, YOLLAR);
    ac('/stok/malzemeler?metin=bor');
    await screen.findByText('Deneme sac');
    fireEvent.click(within(screen.getByRole('group', { name: 'Malzeme türü' })).getByRole('button', { name: 'Kimyasal' }));
    const tablo = await screen.findByRole('table', { name: 'Kimyasallar' });
    expect(konum()).toBe('/stok/malzemeler?tur=kimyasal&metin=bor');
    expect(within(tablo).getByText('Deneme bor yağı')).toBeTruthy();
    expect(within(tablo).getByText('Deneme marka')).toBeTruthy();
    expect(within(tablo).getByRole('columnheader', { name: 'En yakın SKT' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Malzemeler' })).toBeTruthy();
    expect(istekler.some((i) => i.yol === '/stok/tur-listeleri/kimyasal')).toBe(true);
    fireEvent.click(within(screen.getByRole('group', { name: 'Malzeme türü' })).getByRole('button', { name: 'Bütün türler' }));
    await waitFor(() => expect(konum()).toBe('/stok/malzemeler?metin=bor'));
  });

  it('tür listesinde Ölçüyle ara sekmesi ölçüyle aramaya geçer', async () => {
    sunucuKur(OKUYUCU, YOLLAR);
    ac('/stok/malzemeler?tur=kimyasal');
    await screen.findByRole('table', { name: 'Kimyasallar' });
    fireEvent.click(screen.getByRole('tab', { name: /Ölçüyle ara/ }));
    await waitFor(() => expect(konum()).toBe('/stok/malzemeler?bolum=olcu'));
  });

  it.each([
    ['/stok/kimyasallar', 'kimyasal', 'Kimyasal', /Kimyasallar: 1 kart/],
    ['/stok/malzemeler/kimyasallar', 'kimyasal', 'Kimyasal', /Kimyasallar: 1 kart/],
    ['/stok/kesici-takimlar', 'takim', 'Kesici takım', /"Kesici takım" kategorisiyle/],
    ['/stok/malzemeler/kesici-takimlar', 'takim', 'Kesici takım', /"Kesici takım" kategorisiyle/],
    ['/stok/aparatlar', 'aparat', 'Aparat', /"Kalıp ve aparat" kategorisiyle/],
    ['/stok/malzemeler/aparatlar', 'aparat', 'Aparat', /"Kalıp ve aparat" kategorisiyle/],
  ])('eski adres %s kendi tür cipini ve listesini açar', async (eski, tur, cip, metin) => {
    const istekler = sunucuKur(OKUYUCU, YOLLAR);
    ac(eski);
    await screen.findByText(metin);
    expect(konum()).toBe(`/stok/malzemeler?tur=${tur}`);
    expect(within(screen.getByRole('group', { name: 'Malzeme türü' })).getByRole('button', { pressed: true }).textContent).toBe(cip);
    expect(istekler.some((i) => i.yol === `/stok/tur-listeleri/${tur}`)).toBe(true);
  });

  it.each([
    [/^Kritik 2$/, 'durum=kritik'],
    [/^Eksi bakiye 3$/, 'durum=eksi'],
    [/^Rafa yerleşmemiş 4$/, 'durum=kabulde'],
    [/^Statülü$/, 'durum=statulu'],
    [/^Bütün kartlar$/, 'kapsam=kartlar'],
  ])('%s görünümü listeyi sunucuda süzer (%s)', async (ad, parca) => {
    const istekler = sunucuKur(OKUYUCU, YOLLAR);
    ac('/stok/malzemeler');
    fireEvent.click(await gorunum(ad));
    await waitFor(() => expect(istekler.some((i) => i.yol.startsWith('/stok/malzemeler?') && i.yol.includes(parca))).toBe(true));
    expect((await gorunum(ad)).getAttribute('aria-pressed')).toBe('true');
  });

  it('Sahipsiz statülü görünümü kendi ucunu ve tablosunu açar, Malzemeler listesini istemez; Tümü geri döner', async () => {
    const istekler = sunucuKur(OKUYUCU, YOLLAR);
    ac('/stok/malzemeler?durum=kritik');
    fireEvent.click(await gorunum(/^Sahipsiz statülü/));
    const tablo = await screen.findByRole('table', { name: 'Sahipsiz statülü stok' });
    expect(within(tablo).getByText('Deneme statülü çubuk')).toBeTruthy();
    expect(konum()).toBe('/stok/malzemeler?gorunum=sahipsiz');
    expect(screen.getByText(/açık hiçbir emre ayrılmamış malzeme/)).toBeTruthy();
    expect((await gorunum(/^Sahipsiz statülü/)).getAttribute('aria-pressed')).toBe('true');
    expect((await gorunum(/^Tümü/)).getAttribute('aria-pressed')).toBe('false');
    const once = istekler.filter((i) => i.yol.startsWith('/stok/malzemeler')).length;
    fireEvent.click(await gorunum(/^Tümü/));
    expect(await screen.findByText('Deneme sac')).toBeTruthy();
    expect(konum()).toBe('/stok/malzemeler');
    expect(istekler.filter((i) => i.yol.startsWith('/stok/malzemeler')).length).toBeGreaterThan(once);
  });

  it('Defter farkı görünümü yalnız stok.eksi-onayla taşıyana çıkar; yetkisiz adres ana listeyi açar', async () => {
    sunucuKur(DENETCI, YOLLAR);
    ac('/stok/malzemeler');
    fireEvent.click(await gorunum(/^Defter farkı/));
    const tablo = await screen.findByRole('table', { name: 'Bakiye ve defter farkları' });
    expect(within(tablo).getByText('Deneme flanş')).toBeTruthy();
    expect(konum()).toBe('/stok/malzemeler?gorunum=defter');
    expect((await gorunum(/^Defter farkı/)).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(await gorunum(/^Tümü/));
    expect(await screen.findByText('Deneme sac')).toBeTruthy();
    expect(konum()).toBe('/stok/malzemeler');
    cleanup(); vi.unstubAllGlobals();

    const istekler = sunucuKur(OKUYUCU, YOLLAR);
    ac('/stok/malzemeler?gorunum=defter');
    expect(await screen.findByText('Deneme sac')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Defter farkı/ })).toBeNull();
    expect(istekler.some((i) => i.yol === '/stok/defter-farklari')).toBe(false);
  });

  it('görünüm adresi süzgeci, kapsamı ve sayfayı sıfırlar; arama ve sıralama kalır', () => {
    const once = new URLSearchParams('metin=sac&durum=eksi&kapsam=kartlar&sayfa=3&sirala=toplam&gorunum=defter');
    expect(gorunumAdresi(once, 'sahipsiz').toString()).toBe('metin=sac&sirala=toplam&gorunum=sahipsiz');
    expect(gorunumAdresi(once, 'kritik').toString()).toBe('metin=sac&sirala=toplam&durum=kritik');
    expect(gorunumAdresi(once, 'kartlar').toString()).toBe('metin=sac&sirala=toplam&kapsam=kartlar');
    expect(gorunumAdresi(once, '').toString()).toBe('metin=sac&sirala=toplam');
  });
});
