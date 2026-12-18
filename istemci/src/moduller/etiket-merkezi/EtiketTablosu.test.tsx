import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type { Islem } from '#paylasilan/islemler.ts';
import type { BaskilarCevabi, Bekleyen, BekleyenlerCevabi, SablonlarCevabi } from '#paylasilan/sozlesme/etiket-merkezi.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { kayitOzeti, kayitSayisi, satirlariKur, turlereBol } from './EtiketTablosu.tsx';
import { secimSiniri } from './kayit-secimi.ts';
import { rotalar } from './rotalar.tsx';

// 4603 a: Etiket bas, Basılacaklar ve Baskı geçmişi tek tablo. Örnek veri ORN-.
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const sablon = (anahtar: string, ad: string, tur: SablonlarCevabi['sablonlar'][number]['tur'], en: number, boy: number) =>
  ({ anahtar, ad, tur, genislik: en, yukseklik: boy, ogeler: [], tasarim: { genislik: en, yukseklik: boy }, degisiklik: null, yerlesim: 'serit' as const, taban: anahtar, varsayilan: false });
const SABLONLAR: SablonlarCevabi = {
  sablonlar: [
    sablon('malzeme-etiketi-100x100', 'Lot etiketi 100x100', 'lot', 100, 100), sablon('teslim-100x100', 'Malzeme etiketi · teslim 100x100', 'teslim', 100, 100),
    sablon('raf-100x100', 'Raf 100x100', 'raf', 100, 100), sablon('deneme-100x50', 'Yazıcı denemesi 100x50', 'deneme', 100, 50),
  ],
  alanlar: {},
  secenekler: { diller: [{ deger: 'zpl', ad: 'Zebra (ZPL)' }], cozunurlukler: [203], enCokAdet: 500, turAdlari: {} },
};
const bekleyen = (tur: Bekleyen['tur'], id: number, baslik: string): Bekleyen => ({ tur, id, baslik, ayrinti: 'ORN ayrıntı', zaman: '2026-12-18T06:00:00.000Z', etiketSayisi: 1 });
const BEKLEYENLER: BekleyenlerCevabi = { gun: 30, bekleyenler: [bekleyen('mal-kabul', 1, 'MK-ORN-1'), bekleyen('teslim', 2, 'TS-ORN-2'), bekleyen('mal-kabul', 3, 'MK-ORN-3')] };
const BASKILAR: BaskilarCevabi = {
  baskilar: [
    { id: 9, zaman: '2026-12-18T06:30:00.000Z', yazici: 'ORN yazıcı', sablonAnahtar: 'malzeme-etiketi-100x100', adet: 2, kisi: 'Örnek Kişi', sonuc: 'gonderildi', hata: null, kayitSayisi: 4, dusum: null, kayitTuru: 'lot', kayitIdler: [11, 12, 13, 14], kayitBasliklari: ['LT-ORN-11', 'LT-ORN-12', 'LT-ORN-13', 'LT-ORN-14'], isaretlenebilir: true },
    { id: 8, zaman: '2026-12-18T06:20:00.000Z', yazici: 'ORN yazıcı', sablonAnahtar: 'deneme-100x50', adet: 1, kisi: 'Örnek Kişi', sonuc: 'gonderildi', hata: null, kayitSayisi: 0, dusum: null, kayitTuru: null, kayitIdler: [], isaretlenebilir: false },
    { id: 7, zaman: '2026-12-18T06:10:00.000Z', yazici: 'ORN yazıcı', sablonAnahtar: 'raf-100x100', adet: 1, kisi: null, sonuc: 'hata', hata: 'Yazıcıya ulaşılamadı.', kayitSayisi: 1, dusum: null, kayitTuru: 'raf', kayitIdler: [21], kayitBasliklari: ['A1'], isaretlenebilir: false },
  ],
};

interface Gonderilen { yol: string; govde: unknown }
function sunucuKur(s: { islemler?: Islem[]; bekleyenler?: BekleyenlerCevabi; baskilar?: BaskilarCevabi } = {}) {
  const gonderilenler: Gonderilen[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, init?: RequestInit) => {
    const url = new URL(adres, 'http://yerel');
    const yol = url.pathname.replace('/api', '');
    if (init?.method === 'POST') {
      gonderilenler.push({ yol, govde: JSON.parse(String(init.body)) });
      if (yol.endsWith('/atla')) return json(200, { atlanan: 1 });
      return json(200, {});
    }
    if (yol === '/oturum') return json(200, { kullanici: { id: 1, ad: 'Örnek', islemler: s.islemler ?? ['etiket-merkezi.oku', 'etiket-merkezi.bas'] } });
    if (yol === '/etiket-merkezi/sablonlar') return json(200, SABLONLAR);
    if (yol === '/etiket-merkezi/bekleyenler') return json(200, s.bekleyenler ?? BEKLEYENLER);
    if (yol === '/etiket-merkezi/baskilar') return json(200, s.baskilar ?? BASKILAR);
    if (yol === '/etiket-merkezi/yazicilar') return json(200, { yazicilar: [], dogrudanBaski: { acik: false, neden: 'ORN' }, usbBaski: false });
    if (yol === '/etiket-merkezi/raflar') return json(200, { raflar: [{ id: 21, kod: 'A1', ad: 'Palet rafı', salonKodu: 'DEPO' }, { id: 22, kod: 'A2', ad: 'A2', salonKodu: 'DEPO' }] });
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  return gonderilenler;
}

function AdresGoster() {
  const l = useLocation();
  return <output data-testid="adres">{`${l.pathname}${l.search}`}</output>;
}
function ac(adres = '/etiket-merkezi/etiketler') {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <MemoryRouter initialEntries={[adres]}>
      <QueryClientProvider client={istemci}>
        <BildirimSaglayici>
          <Routes>{rotalar.filter((r) => r.yol !== '/etiket-merkezi').map((r) => <Route key={r.yol} path={r.yol} element={<r.ekran />} />)}</Routes>
          <AdresGoster />
        </BildirimSaglayici>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}
const tablo = () => screen.findByRole('table', { name: 'Etiketler' });
const cip = (ad: RegExp) => screen.findByRole('button', { name: ad });
const satirKutulari = async () => within(await tablo()).getAllByRole('checkbox').filter((k) => k.getAttribute('aria-label') !== 'Tümünü seç');

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); localStorage.clear(); });

describe('4603 Etiketler tek tablo', () => {
  it('açılış Basılacak çipiyle; çip sayıları veriden; Basıldı ve Hata çipi geçmişi gösterir', async () => {
    sunucuKur();
    ac();
    expect(await cip(/^Basılacak 3$/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Basıldı 2$/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Hata \/ çıkmadı 1$/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Tümü 6$/ })).toBeTruthy();
    expect(within(await tablo()).getByText('MK-ORN-1')).toBeTruthy();
    expect(within(await tablo()).queryByText(/LT-ORN-11/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^Basıldı 2$/ }));
    await waitFor(() => expect(screen.getByTestId('adres').textContent).toContain('durum=basildi'));
    expect(within(await tablo()).getByText('LT-ORN-11, LT-ORN-12, LT-ORN-13 +1')).toBeTruthy();
    expect(within(await tablo()).queryByText('MK-ORN-1')).toBeNull();
  });

  it('arama süzer; sonuç yoksa "Aramaya uyan etiket yok."', async () => {
    sunucuKur();
    ac('/etiket-merkezi/etiketler?durum=tumu');
    await tablo();
    fireEvent.change(screen.getByPlaceholderText('Kayıt, ayrıntı ya da tür ara'), { target: { value: 'TS-ORN' } });
    await waitFor(() => expect(within(screen.getByRole('table', { name: 'Etiketler' })).queryByText('MK-ORN-1')).toBeNull());
    expect(within(await tablo()).getByText('TS-ORN-2')).toBeTruthy();
    fireEvent.change(screen.getByPlaceholderText('Kayıt, ayrıntı ya da tür ara'), { target: { value: 'ORN-YOK' } });
    expect(await screen.findByText('Aramaya uyan etiket yok.')).toBeTruthy();
  });

  it('boş veri: "Basılmayı bekleyen etiket yok."', async () => {
    sunucuKur({ bekleyenler: { gun: 30, bekleyenler: [] }, baskilar: { baskilar: [] } });
    ac();
    expect(await screen.findByText('Basılmayı bekleyen etiket yok.')).toBeTruthy();
  });

  it('yetkisiz (oku var, bas yok): seçim kutusu, Bas, Basılmayacak ve Formdan seç yok', async () => {
    sunucuKur({ islemler: ['etiket-merkezi.oku'] });
    ac();
    const t = await tablo();
    await within(t).findByText('MK-ORN-1');
    expect(within(t).queryAllByRole('checkbox')).toHaveLength(0);
    expect(screen.queryByRole('button', { name: /bas$/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Formdan seç' })).toBeNull();
  });

  it('karışık seçim Seçilenleri bas ile tek pencerede tür sekmelerine bölünür', async () => {
    sunucuKur();
    ac();
    const kutular = await satirKutulari();
    for (const k of kutular) fireEvent.click(k);
    fireEvent.click(await screen.findByRole('button', { name: 'Seçilenleri bas' }));
    const pencere = await screen.findByRole('dialog', { name: 'Bas · 3 kayıt' });
    const sekmeler = within(pencere).getAllByRole('tab').map((s) => s.textContent);
    expect(sekmeler).toEqual([expect.stringMatching(/\(2\)$/), expect.stringMatching(/\(1\)$/)]);
  });

  it('toplu Basılmayacak yalnız basılacak satırları gönderir; geçmiş satırı isteğe girmez', async () => {
    const gonderilen = sunucuKur();
    ac('/etiket-merkezi/etiketler?durum=tumu');
    const kutular = await satirKutulari();
    for (const k of kutular) fireEvent.click(k);
    fireEvent.click(await screen.findByRole('button', { name: 'Basılmayacak' }));
    await waitFor(() => expect(gonderilen.filter((g) => g.yol.endsWith('/atla'))).toHaveLength(2));
    expect(gonderilen.map((g) => g.govde)).toEqual([{ tur: 'mal-kabul', idler: [1, 3] }, { tur: 'teslim', idler: [2] }]);
  });

  it('geçmiş satırında Yeniden bas aynı kayıtlarla pencere açar; deneme baskısında Yeniden bas yok', async () => {
    sunucuKur();
    ac('/etiket-merkezi/etiketler?durum=basildi');
    const t = await tablo();
    await within(t).findByText('LT-ORN-11, LT-ORN-12, LT-ORN-13 +1');
    expect(within(t).getAllByRole('button', { name: /yeniden bas$/ })).toHaveLength(1);
    fireEvent.click(within(t).getByRole('button', { name: /yeniden bas$/ }));
    expect(await screen.findByRole('dialog', { name: 'Bas · 4 kayıt' })).toBeTruthy();
    // Önceki adet (2) adreste gelir; panel adedi oradan okur. Kapatınca seçim ve adet adresten düşer.
    expect(screen.getByTestId('adres').textContent).toBe('/etiket-merkezi/etiketler?durum=basildi&tur=lot&id=11%2C12%2C13%2C14&adet=2');
    expect(((await screen.findByRole('textbox', { name: 'Kayıt başına adet' })) as HTMLInputElement).value).toBe('2');
    fireEvent.click(screen.getByRole('button', { name: /Kapat/ }));
    await waitFor(() => expect(screen.getByTestId('adres').textContent).toBe('/etiket-merkezi/etiketler?durum=basildi'));
  });

  it('eski adresler: /bas seçimiyle pencereyi açar, /baskilar Basıldı çipiyle açılır', async () => {
    sunucuKur();
    ac('/etiket-merkezi/bas?tur=raf&id=21,22');
    expect(await screen.findByRole('dialog', { name: 'Bas · 2 kayıt' })).toBeTruthy();
    expect(screen.getByTestId('adres').textContent).toMatch(/^\/etiket-merkezi\/etiketler\?/);
    cleanup();
    sunucuKur();
    ac('/etiket-merkezi/baskilar');
    await waitFor(() => expect(screen.getByTestId('adres').textContent).toBe('/etiket-merkezi/etiketler?durum=basildi'));
  });

  it('Formdan seç: raf seçilince pencere o raflarla açılır; öteki türde kaynak ekran bağlantısı', async () => {
    sunucuKur();
    ac();
    fireEvent.click(await screen.findByRole('button', { name: 'Formdan seç' }));
    const form = await screen.findByRole('dialog', { name: 'Formdan seç' });
    expect(within(form).getByRole('button', { name: /Raf/, pressed: true })).toBeTruthy();
    fireEvent.click(await within(form).findByRole('checkbox', { name: /A1/ }));
    fireEvent.click(within(form).getByRole('button', { name: /hazırla/ }));
    expect(await screen.findByRole('dialog', { name: 'Bas · 1 kayıt' })).toBeTruthy();
  });

  it('kimliksiz tür adresi (pano tür kartı) Formdan seç\'i o türle açar; kapatınca adres temizlenir', async () => {
    sunucuKur();
    ac('/etiket-merkezi/etiketler?tur=konum');
    const form = await screen.findByRole('dialog', { name: 'Formdan seç' });
    expect(within(form).getByRole('button', { name: /^Yer etiketleri$/, pressed: true })).toBeTruthy();
    fireEvent.click(within(form).getByRole('button', { name: /Kapat/ }));
    await waitFor(() => expect(screen.getByTestId('adres').textContent).toBe('/etiket-merkezi/etiketler'));
  });

  it('okuması olmayan basan liste görmez: türler ve Formdan seç kalır; bekleyen ve geçmiş istenmez', async () => {
    const istekler: string[] = [];
    sunucuKur({ islemler: ['etiket-merkezi.bas'] });
    const asil = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn(async (adres: string, init?: RequestInit) => {
      istekler.push(adres);
      if (adres.includes('/etiket-merkezi/etiketler')) return json(200, { etiketler: [] });
      return asil(adres, init);
    }));
    ac();
    expect(await screen.findByRole('button', { name: 'Formdan seç' })).toBeTruthy();
    expect(await screen.findByText('Etiket türü yok.')).toBeTruthy();
    expect(screen.queryByRole('table', { name: 'Etiketler' })).toBeNull();
    expect(istekler.some((i) => i.includes('/bekleyenler') || i.includes('/baskilar'))).toBe(false);
  });

  it('tür başına seçim sınırı: fazlası kırpılır ve sayılır', () => {
    const cok = Array.from({ length: secimSiniri + 5 }, (_, i) => bekleyen('teslim', i + 1, `TS-${String(i)}`));
    const satirlar = satirlariKur(cok, [], SABLONLAR);
    expect(turlereBol(satirlar)[0]?.idler).toHaveLength(secimSiniri);
    expect(kayitSayisi(satirlar)).toBe(secimSiniri + 5);
    expect(kayitOzeti([], 2)).toBe('2 kayıt');
    expect(kayitOzeti(['A', 'B'], 2)).toBe('A, B');
  });
});
