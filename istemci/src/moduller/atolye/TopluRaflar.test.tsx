import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactElement } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { GozlerCevabi, YerlesimCevabi } from '#paylasilan/sozlesme/atolye.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { AtolyeHaritasi } from './AtolyeHaritasi.tsx';
import { DepoPaneli } from './DepoPaneli.tsx';

// 5454: bütün raflar tek ekranda; fareyle üstüne gelince içi, basınca raf ayrıntısı. Fabrika Haritası ve Stok Merkezi aynı görünümü kullanır.
const OKUYAN: Kullanici = { id: 2, ad: 'Deneme Operatör', islemler: ['sayfa.atolye'] };
const STOKLU: Kullanici = { ...OKUYAN, islemler: ['sayfa.atolye', 'sayfa.stok'] };
const YAZAN: Kullanici = { ...OKUYAN, islemler: ['sayfa.atolye', 'sayfa.stok', 'atolye.salon-yaz', 'atolye.kalem-yaz'] };

const raf = (id: number, kod: string, ek: Partial<YerlesimCevabi['raflar'][number]> = {}): YerlesimCevabi['raflar'][number] => ({
  id, kod, ad: `${kod} rafı`, tur: 'palet', bolmeSayisi: 2, katSayisi: 2, gozSayisi: 1, bolmeGenisligi: '2.70', derinlik: '1.10', yukseklik: '5.00', x: '10.00', z: '18.00', donus: '0.0',
  aktif: true, genislik: '5.40', hucre: 'C5', katYukseklikleri: null, gozGenisligi: null, gozDerinligi: null, ...ek,
});
const bolum = (id: number, kod: string, raflar: YerlesimCevabi['raflar']): YerlesimCevabi => ({
  salon: {
    id, kod, ad: `Deneme bölüm ${String(id)}`, genislik: '40.00', derinlik: '24.00', hucreBoyu: '4.00', surum: 1, fabrika: { x: '0.00', z: String(id * 30), donus: '0.0' }, giris: null,
    kaydeden: { id: 1, ad: 'Deneme Yönetici' }, kaydedildi: '2026-10-07T08:00:00Z', sutunlar: ['A'], satirlar: ['1'],
  },
  istasyonYerleri: [], makineYerleri: [], raflar, alanlar: [], duvarlar: [], gecisler: [],
});
const BOLUMLER = [bolum(1, 'S1', [raf(10, 'R10'), raf(2, 'R2', { aktif: false })]), bolum(2, 'S2', [raf(3, 'R3')]), bolum(3, 'S3', [])];
const MALZEMELER = Array.from({ length: 8 }, (_, i) => ({ malzemeId: i + 1, stokKodu: `ORN-${String(i + 1)}`, ad: `ORN Parça ${String(i + 1)}`, birim: 'Adet', miktar: `${String(80 - i)}.000`, ambalaj: null }));

interface Ek { bolumler?: YerlesimCevabi[]; okunamayanRaf?: number; bekleyen?: boolean; eksi?: boolean }
function sunucuKur(kullanici: Kullanici, ek: Ek = {}): string[] {
  const yollar: string[] = [];
  const cevap = (govde: unknown, durum = 200) => new Response(JSON.stringify(govde), { status: durum });
  vi.stubGlobal('fetch', vi.fn((adres: string) => {
    const yol = adres.replace('/api', '');
    yollar.push(yol);
    if (yol === '/oturum') return Promise.resolve(cevap({ kullanici } satisfies OturumCevabi));
    if (yol === '/atolye/fabrika') return Promise.resolve(cevap({ bolumler: ek.bolumler ?? BOLUMLER }));
    const goz = /^\/atolye\/raflar\/(\d+)\/gozler/.exec(yol);
    if (goz) {
      const id = Number(goz[1]);
      if (ek.okunamayanRaf === id) return Promise.resolve(cevap({ kod: 'HATA', mesaj: 'okunamadı' }, 500));
      return Promise.resolve(cevap({
        raf: { id, kod: `R${String(id)}`, ad: 'Deneme', aktif: true }, toplam: 4, sayfaBoyu: 200,
        satirlar: [1, 2].filter((b) => (/bolme=(\d+)/.exec(yol)?.[1] ?? String(b)) === String(b)).flatMap((b) => [1, 2].map((k) => ({ id: id * 100 + b * 10 + k, adres: `R${String(id)}-0${String(b)}-${String(k)}-1`, bolme: b, kat: k, goz: 1 }))),
      } satisfies GozlerCevabi));
    }
    if (yol.startsWith('/stok/goz-ozetleri')) {
      if (ek.bekleyen) return new Promise(() => undefined);
      // Yalnız R10'un 1. bölme 1. katı doludur.
      return Promise.resolve(cevap({ gozler: yol.includes('1011') ? [{ gozId: 1011, konumId: 5, malzemeler: ek.eksi ? [{ ...MALZEMELER[0], miktar: '-5.000' }] : MALZEMELER }] : [] }));
    }
    if (yol.startsWith('/stok/goz-stoklari')) return Promise.resolve(cevap({ gozler: [] }));
    if (yol.startsWith('/atolye/goz-kalemleri')) return Promise.resolve(cevap({ kalemler: [] }));
    if (yol === '/atolye/salonlar') return Promise.resolve(cevap({ salonlar: BOLUMLER.map((b) => b.salon) }));
    if (yol === '/atolye/kalem-gorunumleri') return Promise.resolve(cevap({ kalemler: [] }));
    return Promise.resolve(cevap({ kod: 'BULUNAMADI', mesaj: 'yok' }, 404));
  }));
  return yollar;
}

let adres = '';
let git: (n: number) => void = () => undefined;
function Gezgin() { const k = useLocation(), n = useNavigate(); adres = k.pathname + k.search; git = (x) => { void n(x); }; return null; }
function goster(ekran: ReactElement, ilk = '/stok/depo?bolum=harita') {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<MemoryRouter initialEntries={['/once', ilk]} initialIndex={1}><QueryClientProvider client={istemci}><BildirimSaglayici>{ekran}<Gezgin /></BildirimSaglayici></QueryClientProvider></MemoryRouter>);
}
const PANEL = <DepoPaneli salonIdler={null} depoYazimi={null} />;
const dugme = (kod: string) => screen.findByRole('button', { name: new RegExp(`^Raf ${kod}, `) });
const kutu = (el: HTMLElement) => el.closest('li') as HTMLElement;
const goz = (el: HTMLElement, a: string) => kutu(el).querySelector(`[data-hucre="${a}"]`) as Element;
const kart = () => document.querySelector<HTMLElement>('.tc-atolye-ic');
const doluGoz = async () => { const d = await dugme('R10'); await waitFor(() => expect(goz(d, '1-1-1').getAttribute('data-dolu')).toBe('true')); return d; };
const dokun = (el: Element) => { fireEvent.pointerDown(el, { pointerType: 'touch' }); fireEvent.click(el, { detail: 1 }); };

const kaydirma = vi.fn();
beforeEach(() => { Element.prototype.scrollIntoView = kaydirma; });
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers(); kaydirma.mockReset(); });

describe('bütün raflar (5454)', () => {
  it('açılışta bütün bölümlerin rafları kod sırasıyla; dolu göz boş gözden ayrı, pasif raf yazılı, toplam doğru', async () => {
    sunucuKur(STOKLU);
    goster(PANEL);
    const d = await doluGoz();
    expect(goz(d, '1-2-1').getAttribute('data-dolu')).toBe('false');
    const s1 = screen.getByRole('region', { name: 'S1 rafları' });
    expect(within(s1).getAllByRole('button').map((b) => b.querySelector('b')?.textContent)).toEqual(['R2', 'R10']);
    expect(within(kutu(await dugme('R2'))).getByText('Pasif')).toBeTruthy();
    expect(within(kutu(d)).getByText('1/4 dolu')).toBeTruthy();
    expect(await screen.findByText(/· 1\/12 göz dolu/)).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'S2 rafları' })).getByText('R3')).toBeTruthy();
  });

  it('fare gözün üstündeyken o gözün, rafın üstündeyken rafın içini gösterir; boşlukta kart kapanır, tıklayınca o göz açık gelir', async () => {
    sunucuKur(STOKLU);
    goster(PANEL);
    const d = await doluGoz();
    fireEvent.pointerMove(goz(d, '1-1-1'), { pointerType: 'mouse' });
    expect(kart()?.textContent).toContain('R10-01-1-1');
    expect(within(kart() as HTMLElement).getByText('ORN Parça 1')).toBeTruthy();
    expect(within(kart() as HTMLElement).getByText('+2 malzeme daha')).toBeTruthy();
    fireEvent.pointerMove(goz(d, '1-2-1'), { pointerType: 'mouse' });
    expect(kart()?.textContent).toContain('Bu göz boş.');
    fireEvent.pointerMove(d, { pointerType: 'mouse' });
    expect(kart()?.textContent).toContain('1/4 göz dolu');
    fireEvent.pointerOut(kutu(d), { pointerType: 'mouse', relatedTarget: document.body });
    await waitFor(() => expect(kart()).toBeNull());
    fireEvent.pointerDown(goz(d, '1-1-1'), { pointerType: 'mouse' });
    fireEvent.click(goz(d, '1-1-1'), { detail: 1 });
    expect(await screen.findByRole('region', { name: 'Göz R10-01-1-1' })).toBeTruthy();
    expect(adres).toBe('/stok/depo?bolum=harita&raf=10');
  });

  it('kart ekrandan uzunsa daha az satır yazar, yazmadığını sayar; başka gözde yeniden bakılır', async () => {
    sunucuKur(STOKLU);
    goster(PANEL);
    const d = await doluGoz();
    const satirlar = () => document.querySelectorAll('.tc-atolye-ic li:not(.tc-atolye-ic-fazla)').length;
    let satirBoyu = 130;
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) { return this.classList.contains('tc-atolye-ic') ? 200 + satirlar() * satirBoyu : 0; });
    fireEvent.pointerMove(goz(d, '1-1-1'), { pointerType: 'mouse' });
    expect([window.innerHeight, satirlar()]).toEqual([768, 4]);
    expect(within(kart() as HTMLElement).getByText('+4 malzeme daha')).toBeTruthy();
    fireEvent.pointerMove(goz(d, '1-2-1'), { pointerType: 'mouse' });
    expect(kart()?.textContent).toContain('Bu göz boş.');
    satirBoyu = 40;
    fireEvent.pointerMove(d, { pointerType: 'mouse' });
    expect(satirlar()).toBe(6);
  });

  it('klavyeyle açılan kart sayfa kayınca kapanmaz; fareyle açılan kapanır', async () => {
    sunucuKur(STOKLU);
    goster(PANEL);
    const d = await doluGoz();
    fireEvent.pointerMove(d, { pointerType: 'mouse' });
    fireEvent.scroll(document);
    expect(kart()).toBeNull();
    const esle = Element.prototype.matches;
    vi.spyOn(Element.prototype, 'matches').mockImplementation(function (this: Element, s: string) { return s === ':focus-visible' ? this === document.activeElement : esle.call(this, s); });
    act(() => { d.focus(); });
    expect(kart()?.textContent).toContain('1/4 göz dolu');
    fireEvent.scroll(document);
    expect(kart()?.textContent).toContain('1/4 göz dolu');
  });

  it('dokunmada ilk dokunuş içini (en çok 3 malzeme), aynı göze ikinci dokunuş ayrıntıyı açar; başka yere dokununca kart kapanır', async () => {
    sunucuKur(STOKLU);
    goster(PANEL);
    const d = await doluGoz();
    dokun(goz(d, '1-1-1'));
    expect(adres).toBe('/stok/depo?bolum=harita');
    expect(within(kart() as HTMLElement).getByText('+5 malzeme daha')).toBeTruthy();
    fireEvent.pointerDown(kart() as HTMLElement, { pointerType: 'touch' });
    expect(kart()).toBeTruthy();
    fireEvent.pointerDown(document.body, { pointerType: 'touch' });
    expect(kart()).toBeNull();
    dokun(goz(d, '1-1-1'));
    dokun(goz(d, '2-1-1'));
    expect(kart()?.textContent).toContain('R10-02-1-1');
    dokun(goz(d, '2-1-1'));
    expect(await screen.findByRole('region', { name: 'Göz R10-02-1-1' })).toBeTruthy();
    expect(kart()).toBeNull();
  });

  it('dokununca açılan kart rafın altında kalırsa raf kartın üstüne kayar', async () => {
    sunucuKur(STOKLU);
    goster(PANEL);
    const d = await doluGoz();
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      return (this.classList.contains('tc-atolye-ic') ? new DOMRect(0, 400, 300, 340) : new DOMRect(0, 450, 200, 100));
    });
    dokun(goz(d, '1-1-1'));
    expect(kaydirma.mock.contexts[0]).toBe(kutu(d));
    expect(kaydirma).toHaveBeenCalledWith({ block: 'start' });
    vi.restoreAllMocks();
  });

  it('klavye: rafa gelip Enter basınca ayrıntı açılır; "Bütün raflar" ve geri tuşu döner, odak o rafta kalır', async () => {
    sunucuKur(STOKLU);
    goster(PANEL);
    fireEvent.click(await dugme('R3'), { detail: 0 });
    fireEvent.click(await screen.findByRole('button', { name: 'Bütün raflar' }));
    expect(document.activeElement).toBe(await dugme('R3'));
    expect(adres).toBe('/stok/depo?bolum=harita');
    fireEvent.click(await dugme('R10'), { detail: 0 });
    expect(await screen.findByRole('group', { name: 'R10 bölme 1 önden' })).toBeTruthy();
    act(() => { git(-1); });
    await waitFor(() => expect(document.activeElement?.getAttribute('data-raf')).toBe('10'));
    expect(adres).toBe('/stok/depo?bolum=harita');
  });

  it('ayrıntıdan dönünce raf ekranda bırakıldığı yerdedir, liste başa dönmez', async () => {
    sunucuKur(STOKLU);
    goster(<div data-testid="kap">{PANEL}</div>);
    const d = await dugme('R3');
    const kap = screen.getByTestId('kap');
    kap.style.overflowY = 'auto';
    Object.defineProperty(kap, 'scrollHeight', { value: 5000 });
    kap.scrollTop = 4000;
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) { return new DOMRect(0, this.hasAttribute('data-raf') ? 4300 - kap.scrollTop : 0, 100, 40); });
    fireEvent.click(d, { detail: 0 });
    const geri = await screen.findByRole('button', { name: 'Bütün raflar' });
    expect(kap.scrollTop).toBe(0);
    fireEvent.click(geri);
    await dugme('R3');
    expect(kap.scrollTop).toBe(4000);
    vi.restoreAllMocks();
  });

  it('ayrıntıda başka bölümün rafına geçilir; geri tuşu yine bütün raflara döner', async () => {
    sunucuKur(STOKLU);
    goster(PANEL);
    fireEvent.click(await dugme('R3'), { detail: 0 });
    fireEvent.change(await screen.findByLabelText('Bölüm'), { target: { value: '1' } });
    await waitFor(() => expect(adres).toBe('/stok/depo?bolum=harita&raf=10'));
    act(() => { git(-1); });
    await waitFor(() => expect(adres).toBe('/stok/depo?bolum=harita'));
    expect(await dugme('R3')).toBeTruthy();
  });

  it('adresteki raf yoksa ya da bozuksa bütün raflar açılır; eski ?salon=&raf= bağı o rafı açar', async () => {
    for (const kotu of ['999', '0', 'x']) {
      sunucuKur(STOKLU);
      goster(PANEL, `/stok/depo?bolum=harita&raf=${kotu}`);
      expect(await dugme('R3'), kotu).toBeTruthy();
      cleanup();
    }
    sunucuKur(STOKLU);
    goster(<AtolyeHaritasi />, '/atolye/depo?raf=999');
    fireEvent.click(await dugme('R3'), { detail: 0 });
    await screen.findByRole('group', { name: 'R3 bölme 1 önden' });
    act(() => { git(-1); });
    expect(await dugme('R3')).toBeTruthy();
    cleanup();
    sunucuKur(STOKLU);
    goster(PANEL, '/stok/depo?bolum=harita&salon=2&raf=3');
    expect(await screen.findByRole('group', { name: 'R3 bölme 1 önden' })).toBeTruthy();
  });

  it('stok görme yetkisi yoksa stok istenmez; göz boş diye çizilmez, kart yetkiyi söyler', async () => {
    const yollar = sunucuKur(OKUYAN);
    goster(PANEL);
    const d = await dugme('R10');
    expect(goz(d, '1-1-1').getAttribute('data-dolu')).toBeNull();
    expect(screen.queryByText(/göz dolu|boş göz/)).toBeNull();
    fireEvent.pointerMove(goz(d, '1-1-1'), { pointerType: 'mouse' });
    expect(kart()?.textContent).toContain('İçeriği görmek için stok görme yetkisi gerekir.');
    expect(kart()?.textContent).not.toContain('boş');
    expect(yollar.some((y) => y.startsWith('/stok/'))).toBe(false);
  });

  it('stoğu okunamayan raf boş raf gibi görünmez: başlığında yazar, toplam doluluk yazılmaz, yeniden denenir', async () => {
    const ek: Ek = { okunamayanRaf: 3 };
    sunucuKur(STOKLU, ek);
    goster(PANEL);
    const d = await dugme('R3');
    expect(await within(kutu(d)).findByText('okunamadı')).toBeTruthy();
    expect(goz(d, '1-1-1').getAttribute('data-dolu')).toBeNull();
    expect(goz(await dugme('R2'), '1-1-1').getAttribute('data-dolu')).toBe('false');
    expect(document.querySelector('.tc-atolye-toplu-anahtar')?.textContent).toContain('stoğu okunmayan göz');
    expect(screen.queryByText(/· \d+\/12 göz dolu/)).toBeNull();
    fireEvent.pointerMove(goz(d, '1-1-1'), { pointerType: 'mouse' });
    expect(kart()?.textContent).toContain('Bu rafın stoğu okunamadı.');
    delete ek.okunamayanRaf;
    fireEvent.click(screen.getByRole('button', { name: 'Yeniden dene' }));
    expect(await screen.findByText(/· 1\/12 göz dolu/)).toBeTruthy();
  });

  it('eksiye düşen göz boş görünmez: ayrıntıdaki gibi sayılır, kartta miktarı eksi yazar', async () => {
    sunucuKur(STOKLU, { eksi: true });
    goster(PANEL);
    const d = await doluGoz();
    expect(within(kutu(d)).getByText('1/4 dolu')).toBeTruthy();
    fireEvent.pointerMove(goz(d, '1-1-1'), { pointerType: 'mouse' });
    expect(within(kart() as HTMLElement).getByText('-5 adet')).toBeTruthy();
    fireEvent.pointerMove(d, { pointerType: 'mouse' });
    expect(within(kart() as HTMLElement).getByText('-5 adet')).toBeTruthy();
  });

  it('stok okunurken göz boş diye çizilmez', async () => {
    sunucuKur(STOKLU, { bekleyen: true });
    goster(PANEL);
    const d = await dugme('R10');
    await waitFor(() => expect(goz(d, '1-1-1').getAttribute('data-dolu')).toBeNull());
    fireEvent.pointerMove(goz(d, '1-1-1'), { pointerType: 'mouse' });
    expect(kart()?.textContent).toContain('Stok okunuyor…');
    expect(within(kutu(d)).queryByText('okunamadı')).toBeNull();
  });

  it('Stok Merkezi: rafsız depo bölümü de görünür ve ilk raf oradan eklenir; okuyan ekleyemez', async () => {
    sunucuKur(YAZAN);
    goster(PANEL);
    const s3 = await screen.findByRole('region', { name: 'S3 rafları' });
    expect(within(s3).getByText('Bu bölümde raf yok.')).toBeTruthy();
    fireEvent.click(within(s3).getByRole('button', { name: 'Raf ekle ve düzenle' }));
    expect(await screen.findByRole('dialog', { name: 'Yerleşimi düzenle' })).toBeTruthy();
    cleanup();
    sunucuKur(STOKLU);
    goster(PANEL);
    await dugme('R3');
    expect(screen.queryByRole('button', { name: 'Raf ekle ve düzenle' })).toBeNull();
  });

  it('Fabrika Haritası > Depo aynı görünümle açılır; bölüm seçimi rafları süzer, raf ayrıntısından dönülür', async () => {
    sunucuKur(STOKLU);
    goster(<AtolyeHaritasi />, '/atolye/depo');
    const d = await doluGoz();
    expect(screen.queryByRole('region', { name: 'S3 rafları' })).toBeNull();
    fireEvent.click(d, { detail: 0 });
    expect(await screen.findByRole('group', { name: 'R10 bölme 1 önden' })).toBeTruthy();
    expect(new URLSearchParams(adres.split('?')[1]).get('raf')).toBe('10');
    fireEvent.change(screen.getByLabelText('Bölüm'), { target: { value: '2' } });
    expect(await dugme('R3')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'S1 rafları' })).toBeNull();
    // Bütün bölümlere dönünce eski raf kendiliğinden açılmaz.
    expect(new URLSearchParams(adres.split('?')[1]).get('raf')).toBeNull();
  });

  it('haritada ya da seçili bölümde raf yoksa boş durum hangisi olduğunu yazar', async () => {
    sunucuKur(STOKLU, { bolumler: [bolum(1, 'S1', []), bolum(2, 'S2', [])] });
    goster(<AtolyeHaritasi />, '/atolye/depo');
    expect(await screen.findByText('Haritada raf yok. Rafı yerleşim düzenleyicisinde ekleyin.')).toBeTruthy();
    cleanup();
    sunucuKur(STOKLU);
    goster(<AtolyeHaritasi />, '/atolye/depo?bolum=S3');
    expect(await screen.findByText('Bu bölümde raf yok. Rafı yerleşim düzenleyicisinde ekleyin.')).toBeTruthy();
  });
});
