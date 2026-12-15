import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type { IsKutusuCevabi, MalKabulOzeti } from '#paylasilan/sozlesme/stok.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { rotalar } from './rotalar.tsx';
import { ISLER_BOS } from './isler-ornek.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { DEPOCU, MUDUR, OKUYUCU, json, sunucuKur } from './test-ortak.tsx';
import { AramaPenceresi } from './Arama.tsx';
import { MalzemeBolumIcerigi } from './MalzemeBolumleri.tsx';
import { StokPanosu } from './mini-pano.tsx';
import { anaSayfaKartlari } from './ana-sayfa.tsx';
import { SeriOkut } from './SeriOkut.tsx';

// 4470 D8a: komut kartı, başlangıç stoğu ve yerleşim düzenleyici ayrı sayfa değil, kendi sayfasının penceresidir. Pencere
// adreste durur (yer imi ve eski adres açar); kapanınca yalnız pencere parametresi silinir, sayfa değişmez. Veriler uydurmadır.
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
const BOS_KUTU = { kabuldeBekleyen: 0, eksiBakiye: 0, kritik: 0, sayimBekleyen: 0, logoFarki: 0, logoHatasi: 0, fasondaEksik: 0, fasonEksikGonderimi: 0 } satisfies IsKutusuCevabi;
const ISLER = { 'GET /stok/isler': () => json(200, ISLER_BOS), 'GET /stok/is-kutusu': () => json(200, BOS_KUTU) };
const BELGE: MalKabulOzeti = {
  id: 42, no: 'ORN-MK-0042', tur: 'baslangic', irsaliyeNo: null, irsaliyeTarihi: null, zaman: '2026-11-12T14:05:00+03:00', kisiAd: 'ORN Depo Sorumlusu',
  satirSayisi: 2, farkSayisi: 0, duzeltilenId: null, duzeltenId: null, malzemeSayisi: 2,
};
const MALZEMELER = {
  'GET /stok/malzemeler': () => json(200, { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 50 }), 'GET /stok/panel': () => json(200, { malzemeCesidi: 0, kritik: 0, eksi: 0, kabulde: 0 }),
  'GET /stok/mal-kabuller': () => json(200, { satirlar: [BELGE], toplam: 1, sayfa: 1, sayfaBoyu: 50 }),
};

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Komut kartı Depo işleri penceresinde (4470 D8a)', () => {
  it('Diğer işlemler > Komut kartını bas sayfa değiştirmeden pencereyi açar; kapatınca pencere parametresi silinir', async () => {
    const istekler = sunucuKur(DEPOCU, ISLER);
    ac('/stok?tur=sevk');
    fireEvent.click(await screen.findByRole('button', { name: 'Depo işleri: diğer işlemler' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: /Komut kartını bas/ }));
    const pencere = await screen.findByRole('dialog', { name: 'Komut kartı' });
    expect(konum()).toBe('/stok?tur=sevk&pencere=komut-karti');
    expect(within(pencere).getAllByRole('img', { name: /^QR: CMD:/ }).length).toBeGreaterThan(20);
    const yazdir = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    fireEvent.click(within(pencere).getByRole('button', { name: 'Yazdır' }));
    expect(yazdir).toHaveBeenCalledTimes(1);
    yazdir.mockRestore();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kapat' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Komut kartı' })).toBeNull());
    expect(konum()).toBe('/stok?tur=sevk');
    expect(istekler.some((i) => i.yontem === 'POST')).toBe(false);
  });
});

describe('Başlangıç stoğu Malzemeler penceresinde (4470 D8a)', () => {
  it('Diğer işlemler > Başlangıç stoğu yükle pencereyi açar: belgeler, şablon ve yükleme; kapatınca listede kalır', async () => {
    sunucuKur(DEPOCU, MALZEMELER);
    ac('/stok/malzemeler?gorunum=sahipsiz');
    fireEvent.click(await screen.findByRole('button', { name: 'Malzemeler: diğer işlemler' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: /Başlangıç stoğu yükle/ }));
    const pencere = await screen.findByRole('dialog', { name: 'Başlangıç stoğu' });
    expect(konum()).toBe('/stok/malzemeler?gorunum=sahipsiz&pencere=baslangic');
    expect(await within(pencere).findByRole('table', { name: 'Başlangıç stoğu belgeleri' })).toBeTruthy();
    expect(within(pencere).getByRole('button', { name: 'Şablonu indir' })).toBeTruthy();
    expect(within(pencere).getByRole('button', { name: 'Dosya yükle' })).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kapat' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Başlangıç stoğu' })).toBeNull());
    expect(konum()).toBe('/stok/malzemeler?gorunum=sahipsiz');
  });

  it('mal kabul yetkisi olmayana menü yok; eski adresle açılan pencere yalnız belgeleri gösterir, yükleme yok', async () => {
    sunucuKur(OKUYUCU, MALZEMELER);
    ac('/stok/baslangic-stogu');
    const pencere = await screen.findByRole('dialog', { name: 'Başlangıç stoğu' });
    expect(await within(pencere).findByRole('table', { name: 'Başlangıç stoğu belgeleri' })).toBeTruthy();
    expect(within(pencere).queryByRole('button', { name: 'Dosya yükle' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Malzemeler: diğer işlemler' })).toBeNull();
  });
});

describe('Yerleşim düzenleyici Raflar sekmesinin penceresi (4470 D8a)', () => {
  it('Yerleşimi düzenle düğmesi yalnız Raflar sekmesinde; tıklayınca tam ekran pencere açılır', async () => {
    sunucuKur(MUDUR, { 'GET /stok/yerlesim': () => json(500, { kod: 'DENEME', ileti: 'Deneme hata' }) });
    ac('/stok/depo');
    await screen.findByRole('tab', { name: /Konumlar/, selected: true });
    expect(screen.queryByRole('button', { name: 'Yerleşimi düzenle' })).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: /Raflar/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Yerleşimi düzenle' }));
    expect(await screen.findByRole('dialog', { name: 'Depo yerleşimi' })).toBeTruthy();
    expect(konum()).toBe('/stok/depo?bolum=raflar&pencere=yerlesim');
  });

  it('?pencere=yerlesim başka sekmede açmaz', async () => {
    sunucuKur(MUDUR, {});
    ac('/stok/depo?bolum=harita&pencere=yerlesim');
    await screen.findByRole('tab', { name: /Depo haritası/, selected: true });
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.queryByRole('dialog', { name: 'Depo yerleşimi' })).toBeNull();
  });
});

// 4470 D8b: sayım ve düzeltme, seri listeler ve malzeme istekleri Depo işleri'nin penceresidir.
describe('Sayım, seri listeler ve malzeme istekleri Depo işleri penceresinde (4470 D8b)', () => {
  const YOLLAR = {
    ...ISLER,
    'GET /stok/malzeme-istekleri': () => json(200, { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 50 }), 'GET /stok/toplamalar': () => json(200, { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 50 }),
    'GET /stok/seri-listeler': () => json(200, { listeler: [] }), 'GET /stok/sayim-farklari': () => json(200, { farklar: [], esikler: [] }),
  };
  it.each([
    [/Malzeme istekleri ve toplama/, 'Malzeme istekleri', 'istekler', /Üretimin istediği malzemeyi/],
    [/Sayım düzeltme ve onaylar/, 'Sayım ve düzeltme', 'sayim', /fark ikinci yetkilinin onayıyla/],
    [/^Seri listeler/, 'Seri listeler', 'seri-listeler', /Telefonda Seri modunda/],
  ])('Diğer işlemler > %s sayfa değiştirmeden pencereyi açar; kapatınca pencere parametresi silinir', async (madde, baslik, pencereAdi, metin) => {
    sunucuKur(MUDUR, YOLLAR);
    ac('/stok?tur=istek');
    fireEvent.click(await screen.findByRole('button', { name: 'Depo işleri: diğer işlemler' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: madde }));
    const pencere = await screen.findByRole('dialog', { name: baslik });
    expect(konum()).toBe(`/stok?tur=istek&pencere=${pencereAdi}`);
    expect(await within(pencere).findByText(metin)).toBeTruthy();
    fireEvent.click(within(pencere).getAllByRole('button', { name: 'Kapat' })[0]!);
    await waitFor(() => expect(screen.queryByRole('dialog', { name: baslik })).toBeNull());
    expect(konum()).toBe('/stok?tur=istek');
  });

  it('sayım penceresi kapanınca sekme ve malzeme parametresi de silinir', async () => {
    sunucuKur(DEPOCU, YOLLAR);
    ac('/stok/sayim-duzeltme?sekme=sifirla&malzeme=921');
    const pencere = await screen.findByRole('dialog', { name: 'Sayım ve düzeltme' });
    expect(await within(pencere).findByRole('tab', { name: /Kartı sıfırla/, selected: true })).toBeTruthy();
    fireEvent.click(within(pencere).getAllByRole('button', { name: 'Kapat' })[0]!);
    await waitFor(() => expect(konum()).toBe('/stok'));
  });

  it('toplama listesinin içi sayfa olarak kalır, pencereye yönlenmez', async () => {
    sunucuKur(MUDUR, YOLLAR);
    ac('/stok/hazirlik/3');
    await waitFor(() => expect(konum()).toBe('/stok/hazirlik/3'));
    expect(screen.queryByRole('dialog', { name: 'Malzeme istekleri' })).toBeNull();
  });
});

// 4470 D8b Test bakışı: menü maddesinin yetkisi, "Stoğu sıfırla" bağının açılışı ve bu dilimde değişen bağların hedefi.
describe('D8b pencerelerine giden yollar (4470 D8b)', () => {
  const YOLLAR = {
    ...ISLER, 'GET /stok/sayim-farklari': () => json(200, { farklar: [], esikler: [] }),
  };
  const SAYIM_ONAYCISI: Kullanici = { id: 8, ad: 'Deneme Onaycı', islemler: ['sayfa.stok', 'stok.sayim-onayla'] };
  it.each([
    ['sayım işlemi olmayan', OKUYUCU, false], ['yalnız sayım yapan', DEPOCU, true], ['yalnız sayım onaylayan', SAYIM_ONAYCISI, true],
  ] as const)('"Sayım düzeltme ve onaylar" menü maddesi %s kişide %s', async (_ad, kisi, gorur) => {
    sunucuKur(kisi, YOLLAR);
    ac('/stok');
    fireEvent.click(await screen.findByRole('button', { name: 'Depo işleri: diğer işlemler' }));
    await screen.findByRole('menuitem', { name: /Komut kartını bas/ });
    expect(screen.queryByRole('menuitem', { name: /Sayım düzeltme ve onaylar/ }) !== null).toBe(gorur);
  });

  it('malzeme ayrıntısındaki "Stoğu sıfırla" sayım penceresini Kartı sıfırla sekmesinde o malzemeyle açar', async () => {
    const SATIR = { malzemeId: 901, ad: 'Deneme sac', stokKodu: 'HM-001', tur: 'hammadde', birim: 'kg', toplam: '3', serbest: '3', statude: '0', rezerve: '0', kritikSeviye: null, durum: 'tanimsiz', konumSayisi: 1, konumlar: [], kategoriAdi: null, kartDurumu: null, varsayilanKonum: null, sonHareket: null };
    const AYRINTI = { satir: SATIR, bakiyeler: [], ayar: { kritikSeviye: null, varsayilanAmbalaj: null, varsayilanKonum: null, ambalajlar: [], surum: null }, sonHareketler: [], statuKirilimi: [], tanimliStatuler: [], rezerveler: [], bekleyenler: [] };
    const ADAYLAR = { malzemeId: 901, malzemeAd: 'Deneme sac', kod: 'HM-001', birim: 'kg', rezerveler: [], ayirmaIstekleri: [], satirlar: [] };
    const istekler = sunucuKur(DEPOCU, {
      ...YOLLAR, 'GET /stok/malzemeler/901': () => json(200, AYRINTI), 'GET /stok/konumlar': () => json(200, { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 50 }),
      'GET /stok/malzemeler/901/sifirlama': () => json(200, ADAYLAR),
      'GET /stok/malzemeler/901/ozet': () => json(200, { ozet: { id: 901, tur: 'hammadde', kod: 'HM-001', ad: 'Deneme sac', onayDurumu: 'aktif', kullanilabilir: true, birim: 'kg' } }),
    });
    ac('/stok/malzemeler/901');
    fireEvent.click(await screen.findByRole('button', { name: 'Stoğu sıfırla' }));
    const pencere = await screen.findByRole('dialog', { name: 'Sayım ve düzeltme' });
    expect(konum()).toBe('/stok?pencere=sayim&sekme=sifirla&malzeme=901');
    expect(await within(pencere).findByRole('tab', { name: /Kartı sıfırla/, selected: true })).toBeTruthy();
    await waitFor(() => expect(istekler.map((i) => i.yol)).toContain('/stok/malzemeler/901/sifirlama'));
  });

  function bagliAc(ui: React.ReactNode) {
    const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={istemci}>
        <BildirimSaglayici>
          <MemoryRouter initialEntries={['/baslangic']}>
            <Konum />
            <Routes><Route path="*" element={ui} /></Routes>
          </MemoryRouter>
        </BildirimSaglayici>
      </QueryClientProvider>,
    );
  }
  const KUTU = { ...BOS_KUTU, teslimBekleyenIstek: 2, depoyaGelenTeslim: 0, defterFarki: null };
  it.each([
    ['Arama "Malzeme istekleri" kısayolu', () => <AramaPenceresi kapat={() => undefined} />, {}, () => screen.findByRole('button', { name: 'Malzeme istekleri' }), '/stok?pencere=istekler'],
    ['malzeme Sayım sekmesi "Sayım ve düzeltme" bağı', () => <MalzemeBolumIcerigi bolum="sayim" id={901} m={{} as never} />,
      { 'GET /stok/sayim-duzeltmeleri': () => json(200, { satirlar: [], kesildi: false }) }, () => screen.findByRole('link', { name: 'Sayım ve düzeltme' }), '/stok?pencere=sayim'],
    ['mini pano "Malzeme isteği" kutucuğu', () => <StokPanosu />,
      { 'GET /stok/is-kutusu': () => json(200, KUTU), 'GET /stok/depo-sevk': () => json(200, { satirlar: [] }) }, () => screen.findByRole('button', { name: /Malzeme isteği/ }), '/stok?pencere=istekler'],
    ['ana sayfa "Açık malzeme istekleri" kartı', () => <>{anaSayfaKartlari.filter((k) => k.bolum !== 'yonetim').map((k) => <k.ekran key={k.anahtar} />)}</>,
      { 'GET /stok/ozet': () => json(200, { acikIstek: 3, dusukStok: 0, sayimBekleyen: 0, eksikEmir: 0 }) },
      async () => (await screen.findByText('Açık malzeme istekleri')).closest('a') as HTMLElement, '/stok?pencere=istekler'],
    ['telefon Seri okut "Seri listeler" bağı', () => <SeriOkut />, { 'GET /stok/seri-listeler': () => json(200, { listeler: [] }) },
      () => screen.findByRole('link', { name: 'Seri listeler' }), '/stok?pencere=seri-listeler'],
  ] as const)('%s yeni pencere adresine gider', async (_ad, ui, yollar, bul, hedef) => {
    sunucuKur(MUDUR, yollar);
    bagliAc(ui());
    fireEvent.click(await bul());
    await waitFor(() => expect(konum()).toBe(hedef));
  });
});

// 4470 D8c: Hareketler, Belgeler ve Malzeme akışı Depo işleri > Yapılanlar'ın listeleridir; liste ve süzgeç adreste.
describe('Yapılanlar listeleri (4470 D8c)', () => {
  const BOS = { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 50 };
  const YOLLAR = {
    ...ISLER, 'GET /stok/hareketler': () => json(200, BOS), 'GET /stok/malzeme-fisleri': () => json(200, BOS),
    'GET /stok/refakat-kartlari': () => json(200, { kartlar: [], sinirda: false }), 'GET /uretim-emirleri': () => json(200, { emirler: [] }),
  };
  const liste = () => screen.findByRole('group', { name: 'Yapılanlar listesi' });
  it('varsayılan liste Hareketler; çip Belgeler ve Malzeme akışı listesini aynı sekmede açar, liste adrese yazılır', async () => {
    const istekler = sunucuKur(DEPOCU, YOLLAR);
    ac('/stok?bolum=yapilanlar');
    expect(within(await liste()).getByRole('button', { name: 'Hareketler', pressed: true })).toBeTruthy();
    expect(await screen.findByText('Bu süzgece uyan hareket yok.')).toBeTruthy();
    expect(screen.getByRole('tab', { name: /Yapılanlar/, selected: true })).toBeTruthy();
    fireEvent.click(within(await liste()).getByRole('button', { name: 'Belgeler' }));
    expect(await screen.findByText('Bu süzgece uyan belge yok.')).toBeTruthy();
    expect(konum()).toBe('/stok?bolum=yapilanlar&liste=belgeler');
    fireEvent.click(within(await liste()).getByRole('button', { name: 'Malzeme akışı' }));
    await waitFor(() => expect(istekler.map((i) => i.yol)).toContain('/stok/refakat-kartlari?durum=acik'));
    expect(konum()).toBe('/stok?bolum=yapilanlar&liste=akis');
    fireEvent.click(within(await liste()).getByRole('button', { name: 'Hareketler' }));
    await waitFor(() => expect(konum()).toBe('/stok?bolum=yapilanlar'));
    expect(await screen.findByText('Bu süzgece uyan hareket yok.')).toBeTruthy();
  });

  it('Hareketler listesinde tür çipi sunucuda süzer ve adrese yazılır; Tümü süzgeci kaldırır', async () => {
    const istekler = sunucuKur(DEPOCU, YOLLAR);
    ac('/stok?bolum=yapilanlar');
    const gorunumler = await screen.findByRole('group', { name: 'Hareketler görünümleri' });
    await waitFor(() => expect(istekler.some((i) => i.yol.startsWith('/stok/hareketler'))).toBe(true));
    expect(istekler.filter((i) => i.yol.startsWith('/stok/hareketler')).every((i) => !i.yol.includes('tur='))).toBe(true);
    fireEvent.click(within(gorunumler).getByRole('button', { name: 'Taşıma' }));
    await waitFor(() => expect(istekler.map((i) => i.yol)).toContainEqual(expect.stringMatching(/^\/stok\/hareketler\?.*tur=transfer/)));
    expect(konum()).toContain('tur=transfer');
    expect(konum()).toContain('bolum=yapilanlar');
    fireEvent.click(within(gorunumler).getByRole('button', { name: 'Tümü' }));
    await waitFor(() => expect(konum()).not.toContain('tur='));
  });

  it('adresteki süzgeç listenin ucuna gider; liste değişince eski listenin süzgeci düşer', async () => {
    const istekler = sunucuKur(DEPOCU, YOLLAR);
    ac('/stok?bolum=yapilanlar&liste=belgeler&logoDurumu=hata');
    await waitFor(() => expect(istekler.some((i) => i.yol.startsWith('/stok/malzeme-fisleri') && i.yol.includes('logoDurumu=hata'))).toBe(true));
    expect(istekler.some((i) => i.yol.startsWith('/stok/hareketler'))).toBe(false);
    fireEvent.click(within(await liste()).getByRole('button', { name: 'Hareketler' }));
    await waitFor(() => expect(konum()).toBe('/stok?bolum=yapilanlar'));
  });

  it('Bekleyen işler sekmesine dönünce liste ve süzgeç adresten silinir', async () => {
    sunucuKur(DEPOCU, YOLLAR);
    ac('/stok?bolum=yapilanlar&liste=belgeler&logoDurumu=hata');
    await liste();
    fireEvent.click(screen.getByRole('tab', { name: /Bekleyen işler/ }));
    await waitFor(() => expect(konum()).toBe('/stok'));
  });

  it.each([
    [/Bütün hareketler/, '/stok?bolum=yapilanlar'], [/Malzeme fişleri/, '/stok?bolum=yapilanlar&liste=belgeler'], [/Malzeme akışı/, '/stok?bolum=yapilanlar&liste=akis'],
  ])('Diğer işlemler > %s Yapılanlar listesini açar', async (madde, hedef) => {
    sunucuKur(DEPOCU, YOLLAR);
    ac('/stok?tur=sevk');
    fireEvent.click(await screen.findByRole('button', { name: 'Depo işleri: diğer işlemler' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: madde }));
    await waitFor(() => expect(konum()).toBe(hedef));
    expect(await liste()).toBeTruthy();
  });
});
