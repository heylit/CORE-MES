import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { Link, MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import type {
  DosyalarCevabi, FihristCevabi, FihristDosyalarCevabi, FihristDosyasi, FihristListeCevabi, Klasor, KlasorlerCevabi, OrtakDosya,
} from '#paylasilan/sozlesme/ortak-dosyalar.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { sorguIstemcisi } from '../../ortak/veri/sorgu-istemcisi.ts';
import { rotalar } from './rotalar.tsx';

vi.mock('../belge-merkezi/disari.ts', () => ({
  DosyaHatasi: class extends Error {}, dosyaYukle: vi.fn(), sha256: vi.fn(), ayniDosyaYerleri: vi.fn(), AyniDosyaPenceresi: () => null,
  ikiliOku: vi.fn(async () => new Uint8Array([1])),
}));

const klasor = (id: number, ustId: number | null, ad: string, duzey: Klasor['duzey'] = 'gorur'): Klasor => ({ id, ustId, ad, ozelYetki: false, duzey, dosyaSayisi: 0, surum: 1, kaynak: null });
const dosya = (id: number, klasorId: number, ad: string): FihristDosyasi => ({ id, klasorId, ad, surumSirasi: 1, boyut: 182000, yukleyenAd: 'Kişi A', zaman: '2026-11-03T08:12:00Z' });
const tamDosya = (d: FihristDosyasi, degisen: Partial<OrtakDosya> = {}): OrtakDosya => ({
  ...d, klasorYolu: [], arsiv: false, surum: 1, firma: null, proje: null, silmeIstegi: null, belgeTuru: null, bilgiler: [], ...degisen,
});
const SAYI = (id: number, kendi: number, toplam: number, alt: number) => ({ id, kendi, dosya: toplam, klasor: alt, son: toplam === 0 ? null : '2026-11-03T08:12:00Z' });
const KLASORLER = [klasor(1, null, 'Müşteriler'), klasor(2, 1, 'ORN Işık'), klasor(3, 2, 'SS-0412'), klasor(4, 1, 'ORN Boş'), klasor(9, null, 'Ortak'), klasor(10, 9, 'Duyurular'), klasor(11, 10, 'Eski')];
const DOSYALAR = [dosya(21, 3, 'ORN-flans.pdf'), dosya(22, 3, 'ORN-govde.step'), dosya(23, 9, 'ORN-plan.xlsx')];
const AGAC: FihristCevabi = { klasorler: [SAYI(1, 0, 2, 3), SAYI(2, 0, 2, 1), SAYI(3, 2, 2, 0), SAYI(4, 0, 0, 0), SAYI(9, 1, 1, 2), SAYI(10, 0, 0, 1), SAYI(11, 0, 0, 0)], toplam: 3 };
const FLANS: FihristCevabi = { klasorler: [SAYI(1, 0, 1, 2), SAYI(2, 0, 1, 1), SAYI(3, 1, 1, 0)], toplam: 1 };

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
type Cevap = Response | Promise<Response>;
let istekler: string[] = [];
let surumDuser = false;
let klasorCevabi: () => Cevap;
let agacCevabi: (p: URLSearchParams) => Cevap;
let dalCevabi: (idler: number[], p: URLSearchParams) => Cevap;
let listeCevabi: (p: URLSearchParams) => Cevap;
const dallar = (idler: number[], dosyalar: readonly FihristDosyasi[] = DOSYALAR): FihristDosyalarCevabi =>
  ({ klasorler: idler.map((id) => ({ id, dosyalar: dosyalar.filter((d) => d.klasorId === id), kalan: 0 })) });
const klasorleriVer = (klasorler: Klasor[], yonetici = false) => () => json(200, { klasorler, yonetici, arsivSayisi: 0 } satisfies KlasorlerCevabi);

beforeEach(() => {
  istekler = [];
  surumDuser = false;
  klasorCevabi = klasorleriVer(KLASORLER);
  agacCevabi = (p) => json(200, p.get('ara') === null && p.get('bicim') === null ? AGAC : FLANS);
  dalCevabi = (idler, p) => json(200, dallar(idler, p.get('ara') === null ? DOSYALAR : DOSYALAR.slice(0, 1)));
  listeCevabi = () => json(200, { dosyalar: DOSYALAR, toplam: 3, sayfa: 1 } satisfies FihristListeCevabi);
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
    const [yol = '', sorgu = ''] = adres.replace('/api', '').split('?');
    const p = new URLSearchParams(sorgu);
    istekler.push(`${secenek?.method ?? 'GET'} ${yol}${sorgu === '' ? '' : `?${decodeURIComponent(sorgu)}`}`);
    if (yol === '/ortak-dosyalar/klasorler' && secenek?.method === 'POST') return json(200, klasor(50, null, 'ORN Yeni', 'yonetir'));
    if (yol === '/ortak-dosyalar/klasorler') return klasorCevabi();
    if (yol === '/ortak-dosyalar/fihrist') return agacCevabi(p);
    if (yol === '/ortak-dosyalar/fihrist/dosyalar') return dalCevabi((p.get('klasorler') ?? '').split(',').map(Number), p);
    if (yol === '/ortak-dosyalar/fihrist/liste') return listeCevabi(p);
    const surum = /\/dosyalar\/(\d+)\/surumler$/.exec(yol);
    if (surum) {
      if (surumDuser) return json(500, { kod: 'SUNUCU', mesaj: 'ORN sürüm okunamadı.' });
      const d = DOSYALAR.find((x) => x.id === Number(surum[1])) as FihristDosyasi;
      return json(200, { dosya: tamDosya(d, { surumSirasi: 4, klasorYolu: ['ORN yol'] }), surumler: [{ sira: 4, boyut: 1, yukleyenAd: null, zaman: d.zaman }] });
    }
    const icerik = /\/klasorler\/(\d+)\/dosyalar$/.exec(yol);
    if (icerik) {
      const k = KLASORLER.find((x) => x.id === Number(icerik[1])) ?? klasor(50, null, 'ORN Yeni');
      return json(200, { klasor: k, altKlasorler: KLASORLER.filter((x) => x.ustId === k.id), dosyalar: [], adOnerisi: null, kayitSecimi: null } as unknown as DosyalarCevabi);
    }
    if (yol === '/ortak-dosyalar/son-eklenenler') return json(200, { dosyalar: [] });
    if (yol === '/ortak-dosyalar/arsiv') return json(200, { dosyalar: [], silmeDortGoz: false });
    return json(404, { kod: 'BULUNAMADI', mesaj: yol });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function Adres() {
  const { pathname, search } = useLocation();
  const git = useNavigate();
  return (
    <>
      <output data-testid="adres">{`${pathname}${search}`}</output>
      <button type="button" onClick={() => { void git(-1); }}>tarayıcı geri</button>
      <Link to="/ortak-dosyalar">menü fihrist</Link>
      <Link to="/ortak-dosyalar?klasor=10">bildirim bağlantısı</Link>
    </>
  );
}
function ciz(adres = '/ortak-dosyalar') {
  const istemci = sorguIstemcisi();
  render(
    <QueryClientProvider client={istemci}>
      <BildirimSaglayici>
        <MemoryRouter initialEntries={[adres]}>
          <Adres />
          <Routes>{rotalar.map((r) => <Route key={r.yol} path={r.yol} element={<r.ekran />} />)}</Routes>
        </MemoryRouter>
      </BildirimSaglayici>
    </QueryClientProvider>,
  );
  return istemci;
}
const adres = () => screen.getByTestId('adres').textContent;
const tablo = () => screen.findByRole('table', { name: 'Fihrist' });
const ac = async (ad: string) => { fireEvent.click(await screen.findByRole('button', { name: `${ad}: aç` })); };
const klasorSayfasi = (ad: string) => waitFor(() => { expect(within(screen.getByRole('navigation', { name: 'Klasör yolu' })).getByRole('button', { name: ad })).toBeTruthy(); });
const ara = (metin: string) => { fireEvent.change(screen.getByRole('searchbox', { name: 'Bütün klasörlerde ara' }), { target: { value: metin } }); };
const dalIstekleri = () => istekler.filter((i) => i.includes('/fihrist/dosyalar'));

describe('Ortak Dosyalar fihristi (5362)', () => {
  it('F12 parametresiz açılış fihristtir: klasör ve dosya sayıları, son yükleme ve boş klasör yazar; dosyası yalnız açık dalın istenir', async () => {
    ciz();
    const t = await tablo();
    expect(await within(t).findByTitle('3 klasör, 2 dosya')).toBeTruthy();
    expect(screen.getByText('7 klasör, 3 dosya')).toBeTruthy();
    expect(within(t).getByText('ORN Boş').closest('tr')?.textContent).toContain('Boş');
    expect(await within(t).findByText('ORN-plan.xlsx')).toBeTruthy();
    expect(within(t).queryByText('SS-0412')).toBeNull();
    expect(dalIstekleri()).toEqual(['GET /ortak-dosyalar/fihrist/dosyalar?klasorler=9']);
  });

  it('F13 dal açılınca yalnız o dalın dosyası istenir; kapatıp açmak yeniden istemez', async () => {
    ciz();
    await ac('ORN Işık');
    await ac('SS-0412');
    expect(await screen.findByText('ORN-flans.pdf')).toBeTruthy();
    expect(dalIstekleri().at(-1)).toBe('GET /ortak-dosyalar/fihrist/dosyalar?klasorler=3');
    const n = dalIstekleri().length;
    fireEvent.click(screen.getByRole('button', { name: 'SS-0412: kapat' }));
    expect(screen.queryByText('ORN-flans.pdf')).toBeNull();
    await ac('SS-0412');
    expect(await screen.findByText('ORN-flans.pdf')).toBeTruthy();
    expect(dalIstekleri()).toHaveLength(n);
  });

  it('F13 arama uyan dalı kendiliğinden açar ve işaretler; arama silinince önceki açık dallar geri gelir', async () => {
    ciz();
    await ac('ORN Işık');
    fireEvent.click(screen.getByRole('button', { name: 'Ortak: kapat' }));
    ara('flans');
    expect(await screen.findByText('flans', { selector: 'mark' })).toBeTruthy();
    expect(screen.getByText('3 klasör, 1 dosya uyuyor')).toBeTruthy();
    expect(screen.queryByText('Ortak')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Aramayı temizle' }));
    expect(await screen.findByRole('button', { name: 'Ortak: aç' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'ORN Işık: kapat' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'SS-0412: aç' })).toBeTruthy();
  });

  it.each(['abc', '0', '-3', '777'])('F12 açılamayan ?klasor=%s fihriste düşer ve aynı iletiyi verir', async (deger) => {
    ciz(`/ortak-dosyalar?klasor=${deger}`);
    await tablo();
    expect(screen.getByRole('alert').textContent).toBe('Klasör bulunamadı ya da görme yetkiniz yok.');
  });

  it('F12 liste okunduktan sonra açılan klasörün bağlantısı da çalışır', async () => {
    ciz();
    await tablo();
    klasorCevabi = klasorleriVer([...KLASORLER.filter((k) => k.id !== 10), { ...klasor(10, 9, 'Duyurular'), surum: 2 }]);
    fireEvent.click(screen.getByRole('link', { name: 'bildirim bağlantısı' }));
    await klasorSayfasi('Duyurular');
    cleanup();
    klasorCevabi = klasorleriVer(KLASORLER.filter((k) => k.id !== 10));
    ciz();
    await tablo();
    klasorCevabi = klasorleriVer(KLASORLER);
    fireEvent.click(screen.getByRole('link', { name: 'bildirim bağlantısı' }));
    await klasorSayfasi('Duyurular');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('F17 başka görünümdeyken ağaçtan basılan klasörün kendisi açılır', async () => {
    for (const yol of ['/ortak-dosyalar/son-eklenenler', '/ortak-dosyalar/arsiv']) {
      ciz(yol);
      const agac = await screen.findByRole('navigation', { name: 'Klasör ağacı' });
      fireEvent.click(within(agac).getByRole('button', { name: /Ortak/ }));
      await klasorSayfasi('Ortak');
      expect(adres()).toBe('/ortak-dosyalar?klasor=9');
      cleanup();
    }
  });

  it('F18 sayfa açıkken başka klasör bağlantısı klasörü değiştirir; Geri sırayla döner', async () => {
    ciz('/ortak-dosyalar?klasor=1');
    await klasorSayfasi('Müşteriler');
    fireEvent.click(screen.getByRole('link', { name: 'bildirim bağlantısı' }));
    await klasorSayfasi('Duyurular');
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Klasör yolu' })).getByRole('button', { name: 'Ortak' }));
    await waitFor(() => { expect(adres()).toBe('/ortak-dosyalar?klasor=9'); });
    fireEvent.click(screen.getByRole('button', { name: 'tarayıcı geri' }));
    await klasorSayfasi('Duyurular');
    fireEvent.click(screen.getByRole('button', { name: 'tarayıcı geri' }));
    await klasorSayfasi('Müşteriler');
  });

  it.each([
    ['yoldaki Fihrist', () => { fireEvent.click(within(screen.getByRole('navigation', { name: 'Klasör yolu' })).getByRole('link', { name: 'Fihrist' })); }],
    ['menü', () => { fireEvent.click(screen.getByRole('link', { name: 'menü fihrist' })); }],
    ['tarayıcının Geri düğmesi', () => { fireEvent.click(screen.getByRole('button', { name: 'tarayıcı geri' })); }],
  ])('F12 klasöre gidip %s ile dönünce arama, biçim ve açık dallar yerindedir', async (_ad, don) => {
    ciz();
    await ac('ORN Işık');
    fireEvent.click(screen.getByRole('button', { name: 'PDF' }));
    ara('flans');
    await screen.findByText('flans', { selector: 'mark' });
    fireEvent.click(screen.getByRole('button', { name: 'SS-0412: kapat' }));
    fireEvent.click(screen.getByRole('button', { name: 'ORN Işık klasörüne git' }));
    await klasorSayfasi('ORN Işık');
    expect(adres()).toBe('/ortak-dosyalar?klasor=2');
    don();
    expect(await screen.findByRole('button', { name: 'SS-0412: aç' })).toBeTruthy();
    expect((screen.getByRole('searchbox', { name: 'Bütün klasörlerde ara' }) as HTMLInputElement).value).toBe('flans');
    expect(screen.getByRole('button', { name: 'PDF' }).getAttribute('aria-pressed')).toBe('true');
    await waitFor(() => { expect(adres()).toBe('/ortak-dosyalar?ara=flans'); });
    fireEvent.click(screen.getByRole('button', { name: 'Tümü' }));
    fireEvent.click(screen.getByRole('button', { name: 'Aramayı temizle' }));
    expect(await screen.findByRole('button', { name: 'ORN Işık: kapat' })).toBeTruthy();
  });

  it('?ara= bütün klasörlerde arar; sekiz kelimeden fazlası gönderilmez ve söylenir', async () => {
    ciz('/ortak-dosyalar?ara=flans');
    expect(await screen.findByText('flans', { selector: 'mark' })).toBeTruthy();
    expect(istekler.filter((i) => i.startsWith('GET /ortak-dosyalar/fihrist?'))).toEqual(['GET /ortak-dosyalar/fihrist?ara=flans']);
    ara('a b c d e f g h i');
    expect(screen.getByRole('alert').textContent).toBe('Aramaya en çok 8 kelime yazılır.');
    // Bekleme payından uzun: gönderilecek olsaydı bu sürede giderdi.
    await act(async () => { await new Promise((coz) => { setTimeout(coz, 400); }); });
    ara('a b c d e f g h');
    expect(screen.queryByRole('alert')).toBeNull();
    await waitFor(() => { expect(istekler).toContain('GET /ortak-dosyalar/fihrist?ara=a+b+c+d+e+f+g+h'); });
    expect(istekler.some((i) => i.endsWith('+i'))).toBe(false);
  });

  it('F25 geç gelen eski aramanın cevabı yeninin sonucunu ezmez', async () => {
    let eskiyiVer: (r: Response) => void = () => {};
    agacCevabi = (p) => {
      if (p.get('ara') === 'eski') return new Promise<Response>((coz) => { eskiyiVer = coz; });
      return json(200, p.get('ara') === null ? AGAC : FLANS);
    };
    ciz();
    await tablo();
    ara('eski');
    await waitFor(() => { expect(istekler).toContain('GET /ortak-dosyalar/fihrist?ara=eski'); });
    ara('flans');
    expect(await screen.findByText('3 klasör, 1 dosya uyuyor')).toBeTruthy();
    await act(async () => { eskiyiVer(json(200, { klasorler: [SAYI(9, 1, 1, 0)], toplam: 1 })); });
    expect(screen.getByText('3 klasör, 1 dosya uyuyor')).toBeTruthy();
    expect(screen.queryByText('Ortak')).toBeNull();
  });

  it('sonuç yoksa aranan ve biçim yazar; Süzgeci temizle ikisini de kaldırır', async () => {
    agacCevabi = (p) => json(200, p.size === 0 ? AGAC : { klasorler: [], toplam: 0 });
    ciz();
    await tablo();
    fireEvent.click(screen.getByRole('button', { name: 'Resim' }));
    ara('yok');
    expect(await screen.findByText('"yok" aramasına ve Resim biçimine uyan klasör ya da dosya yok.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Süzgeci temizle' }));
    expect(await screen.findByText('7 klasör, 3 dosya')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Tümü' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('hiç klasör görmeyen kişi nedenini okur; yönetici aynı yerden klasör açar ve klasörün Yetkiler sekmesine gelir', async () => {
    agacCevabi = () => json(200, { klasorler: [], toplam: 0 });
    klasorCevabi = klasorleriVer([]);
    ciz();
    expect(await screen.findByText('Görebileceğiniz klasör yok.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Klasör aç' })).toBeNull();
    cleanup();
    klasorCevabi = klasorleriVer([], true);
    ciz();
    await screen.findByText('Görebileceğiniz klasör yok.');
    fireEvent.click(screen.getAllByRole('button', { name: 'Klasör aç' })[0] as HTMLElement);
    fireEvent.change(screen.getByLabelText(/Klasör adı/), { target: { value: 'ORN Yeni' } });
    klasorCevabi = klasorleriVer([klasor(50, null, 'ORN Yeni', 'yonetir')], true);
    fireEvent.click(screen.getByRole('button', { name: /^Aç$/ }));
    await klasorSayfasi('ORN Yeni');
    expect(screen.getByRole('tab', { name: /Yetkiler/ }).getAttribute('aria-selected')).toBe('true');
  });

  it('F26 klasörler ya da sayılar okunamazsa sıfır yazmaz, yeniden denenir', async () => {
    klasorCevabi = () => json(500, { kod: 'HATA', mesaj: 'ORN' });
    ciz();
    await screen.findByRole('alert');
    expect(screen.queryByText(/0 dosya/)).toBeNull();
    klasorCevabi = klasorleriVer(KLASORLER);
    agacCevabi = () => json(500, { kod: 'HATA', mesaj: 'ORN' });
    fireEvent.click(screen.getByRole('button', { name: /Yeniden dene/ }));
    expect(await screen.findByText('Yüklenemedi')).toBeTruthy();
    expect(screen.queryByText(/0 dosya|0 klasör/)).toBeNull();
    agacCevabi = () => json(200, AGAC);
    fireEvent.click(screen.getByRole('button', { name: /Yeniden dene/ }));
    expect(await screen.findByText('7 klasör, 3 dosya')).toBeTruthy();
  });

  it('F26 dalın dosyaları okunamazsa yalnız o dal söyler; basınca yeniden ister. Düz liste de kendi yerinde söyler', async () => {
    dalCevabi = () => json(500, { kod: 'HATA', mesaj: 'ORN' });
    listeCevabi = () => json(500, { kod: 'HATA', mesaj: 'ORN' });
    ciz();
    const satir = await screen.findByText('Yüklenemedi, yeniden dene');
    expect(screen.getByText('7 klasör, 3 dosya')).toBeTruthy();
    dalCevabi = (idler) => json(200, dallar(idler));
    fireEvent.click(satir);
    expect(await screen.findByText('ORN-plan.xlsx')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: /Bütün dosyalar/ }));
    expect(await screen.findByText('Yüklenemedi')).toBeTruthy();
  });

  it('F22 yetki sayfa açıkken kalkarsa ağaç tazelenir, dal hata vermeden düşer', async () => {
    ciz();
    await screen.findByText('ORN-plan.xlsx');
    await ac('ORN Işık');
    dalCevabi = () => json(200, { klasorler: [] });
    klasorCevabi = klasorleriVer(KLASORLER.filter((k) => k.id !== 3));
    agacCevabi = () => json(200, { klasorler: AGAC.klasorler.filter((k) => k.id !== 3).map((k) => (k.id < 3 ? { ...k, dosya: 0 } : k)), toplam: 1 });
    await ac('SS-0412');
    await waitFor(() => { expect(screen.queryByText('SS-0412')).toBeNull(); });
    expect(screen.queryByText(/Yüklenemedi/)).toBeNull();
    expect(screen.getByText('ORN Işık')).toBeTruthy();
  });

  it('F27 dosya ya da klasör değişince (aynı sorgu ailesi) ağaç, dal ve liste yeniden okunur', async () => {
    const istemci = ciz();
    await screen.findByText('ORN-plan.xlsx');
    const yeni = dosya(24, 9, 'ORN-yeni.pdf');
    agacCevabi = () => json(200, { klasorler: AGAC.klasorler.map((k) => (k.id === 9 ? SAYI(9, 2, 2, 2) : k)), toplam: 4 });
    dalCevabi = (idler) => json(200, dallar(idler, [...DOSYALAR, yeni]));
    await act(async () => { await istemci.invalidateQueries({ queryKey: ['ortak-dosyalar'] }); });
    expect(await screen.findByText('ORN-yeni.pdf')).toBeTruthy();
    expect(screen.getByText('7 klasör, 4 dosya')).toBeTruthy();
  });

  it('kesilen dalın kalanı basınca tek başına istenir', async () => {
    const cok = Array.from({ length: 40 }, (_x, i) => dosya(100 + i, 9, `ORN-${String(i).padStart(2, '0')}.pdf`));
    agacCevabi = () => json(200, { klasorler: [SAYI(1, 1, 1, 0), SAYI(9, 40, 40, 0)], toplam: 41 });
    dalCevabi = (idler) => {
      const n = idler.length > 1 ? 5 : 40;
      return json(200, { klasorler: [...(idler.length > 1 ? [{ id: 1, dosyalar: [dosya(99, 1, 'ORN-a.pdf')], kalan: 0 }] : []), { id: 9, dosyalar: cok.slice(0, n), kalan: 40 - n }] });
    };
    ciz();
    fireEvent.click(await screen.findByText('35 dosya daha göster'));
    expect(await screen.findByText('ORN-39.pdf')).toBeTruthy();
    expect(screen.queryByText(/daha göster/)).toBeNull();
    expect(dalIstekleri()).toEqual(['GET /ortak-dosyalar/fihrist/dosyalar?klasorler=1,9', 'GET /ortak-dosyalar/fihrist/dosyalar?klasorler=9']);
  });

  it('dosyaya basınca panel açılır, dosyanın güncel sürümünü gösterir; Klasörüne git o klasörü açar', async () => {
    ciz();
    fireEvent.click(await screen.findByText('ORN-plan.xlsx'));
    expect(await screen.findByText('ORN yol')).toBeTruthy();
    expect(screen.getByRole('button', { name: 's4 indir' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Yeni sürüm|Arşive kaldır/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Klasörüne git' }));
    await klasorSayfasi('Ortak');
  });

  it('satırdaki İndir, liste açıldıktan sonra yüklenen sürümü indirir', async () => {
    const inen: string[] = [];
    const bas = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { inen.push(this.getAttribute('href')!); });
    ciz();
    fireEvent.click(await screen.findByRole('button', { name: 'ORN-plan.xlsx indir' }));
    await waitFor(() => { expect(inen).toHaveLength(1); });
    expect(inen[0]).toMatch(/\/surumler\/4\/dosya$/);
    bas.mockRestore();
  });

  it('sürüm okunamazsa satırdaki İndir nedenini bildirir, dosya inmez', async () => {
    surumDuser = true;
    const bas = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    ciz();
    fireEvent.click(await screen.findByRole('button', { name: 'ORN-plan.xlsx indir' }));
    expect(await screen.findByText('ORN sürüm okunamadı.')).toBeTruthy();
    expect(bas).not.toHaveBeenCalled();
    bas.mockRestore();
  });

  it('panel yeniden açılınca sürüm yeniden okunur; arada yüklenen sürüm görünür', async () => {
    ciz();
    fireEvent.click(await screen.findByText('ORN-plan.xlsx'));
    expect(await screen.findByRole('button', { name: 's4 indir' })).toBeTruthy();
    fireEvent.click(within(await tablo()).getByText('ORN-plan.xlsx'));
    await waitFor(() => { expect(screen.queryByRole('button', { name: 's4 indir' })).toBeNull(); });
    const n = istekler.filter((i) => i.endsWith('/surumler')).length;
    fireEvent.click(within(await tablo()).getByText('ORN-plan.xlsx'));
    await waitFor(() => { expect(istekler.filter((i) => i.endsWith('/surumler'))).toHaveLength(n + 1); });
  });

  it('görünüm değişince seçili dosyanın paneli kapanır', async () => {
    ciz();
    fireEvent.click(await screen.findByText('ORN-plan.xlsx'));
    expect(await screen.findByRole('button', { name: 'Klasörüne git' })).toBeTruthy();
    fireEvent.click(screen.getByText('Bütün dosyalar'));
    await waitFor(() => { expect(istekler.some((i) => i.includes('/fihrist/liste'))).toBe(true); });
    expect(screen.queryByRole('button', { name: 'Klasörüne git' })).toBeNull();
  });

  it('yeni arama beklenirken eski sonuç "uyuyor" diye yazılmaz', async () => {
    let ver: (r: Response) => void = () => {};
    agacCevabi = (p) => (p.get('ara') === null ? json(200, AGAC) : new Promise<Response>((coz) => { ver = coz; }));
    ciz();
    expect(await screen.findByText('7 klasör, 3 dosya')).toBeTruthy();
    ara('flans');
    await waitFor(() => { expect(istekler).toContain('GET /ortak-dosyalar/fihrist?ara=flans'); });
    expect(screen.getByText('7 klasör, 3 dosya')).toBeTruthy();
    expect(screen.queryByText(/uyuyor/)).toBeNull();
    await act(async () => { ver(json(200, FLANS)); });
    expect(await screen.findByText('3 klasör, 1 dosya uyuyor')).toBeTruthy();
  });

  it('panel sayfaya sığmıyorsa dosya ortak pencerede açılır; kapanınca ağaç açık dallarıyla yerindedir', async () => {
    const en = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(780);
    try {
      ciz();
      fireEvent.click(await screen.findByText('ORN-plan.xlsx'));
      const pencere = await screen.findByRole('dialog', { name: 'ORN-plan.xlsx' });
      expect(within(pencere).getByRole('button', { name: 'İndir' })).toBeTruthy();
      expect(within(pencere).getByRole('button', { name: 'Klasörüne git' })).toBeTruthy();
      fireEvent.click(within(pencere).getByRole('button', { name: /Kapat/ }));
      await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
      expect(screen.getByText('ORN-plan.xlsx')).toBeTruthy();
    } finally { en.mockRestore(); }
  });

  it('Bütün dosyalar en yeniyi üstte ister; başlık sırayı, sayfa çubuğu sayfayı sunucudan ister; boşalan son sayfa düzelir', async () => {
    listeCevabi = (p) => json(200, { dosyalar: DOSYALAR, toplam: 120, sayfa: Math.min(Number(p.get('sayfa')), 2) } satisfies FihristListeCevabi);
    ciz();
    await tablo();
    fireEvent.click(screen.getByRole('tab', { name: /Bütün dosyalar/ }));
    const t = await screen.findByRole('table', { name: 'Bütün dosyalar' });
    // Yol hem kendi sütununda hem adın altındadır; hangisinin göründüğünü tablonun eni seçer.
    expect(await within(t).findAllByText('Müşteriler / ORN Işık / SS-0412', { selector: '.tc-of-yol' })).toHaveLength(2);
    expect(within(t).getAllByText('Müşteriler / ORN Işık / SS-0412', { selector: 'small' })).toHaveLength(2);
    const son = () => istekler.filter((i) => i.includes('/fihrist/liste')).at(-1);
    expect(son()).toBe('GET /ortak-dosyalar/fihrist/liste?sira=tarih&yon=azalan&sayfa=1');
    fireEvent.click(within(t).getByRole('button', { name: /^Dosya/ }));
    await waitFor(() => { expect(son()).toBe('GET /ortak-dosyalar/fihrist/liste?sira=ad&yon=artan&sayfa=1'); });
    fireEvent.click(screen.getByRole('button', { name: /Sonraki/ }));
    await waitFor(() => { expect(son()).toBe('GET /ortak-dosyalar/fihrist/liste?sira=ad&yon=artan&sayfa=2'); });
    await waitFor(() => { expect((screen.getByRole('button', { name: /Sonraki/ }) as HTMLButtonElement).disabled).toBe(false); });
    fireEvent.click(screen.getByRole('button', { name: /Sonraki/ }));
    await waitFor(() => { expect(istekler).toContain('GET /ortak-dosyalar/fihrist/liste?sira=ad&yon=artan&sayfa=3'); });
    await waitFor(() => { expect(document.body.textContent).toMatch(/51.{0,3}100/); });
  });

  it('tanınmayan hazır liste adı fihriste düşer', async () => {
    ciz('/ortak-dosyalar/hazir/olmayan');
    expect(await tablo()).toBeTruthy();
  });
});
