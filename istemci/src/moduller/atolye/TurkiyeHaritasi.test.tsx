import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { forwardRef, useEffect, useImperativeHandle } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { FirmaHaritasiCevabi, HaritaFirmasi } from '#paylasilan/sozlesme/musteri-tedarikci.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import type { DisFirmalarCevabi } from '#paylasilan/sozlesme/stok-dis-firmalar.ts';
import type { Harita, HaritaCevabi } from '#paylasilan/sozlesme/sevkiyat.ts';
import type { HaritaGorunumu, HaritaKolu, HaritaOzellikleri } from '../../ortak/harita/Harita.tsx';
import { TurkiyeHaritasi } from './TurkiyeHaritasi.tsx';

// Test ortamında tuval yoktur: harita yerine görünümü bildiren boş parça konur. 40 px ~ 1 derece.
const sahte = vi.hoisted(() => ({ bildir: null as null | ((g: HaritaGorunumu) => void), sigdir: vi.fn(), ortala: vi.fn(), yakinlastir: vi.fn() }));
const gorunum = (px: number, ortaX = 35.3, ortaY = 39): HaritaGorunumu => ({ en: 1200, boy: 700, olcek: px / 90, x: (b) => (b - ortaX) * px + 600, y: (e) => (ortaY - e) * px + 350 });
vi.mock('../../ortak/harita/Harita.tsx', () => ({
  SOKAK_OLCEGI: 2.2,
  Harita: forwardRef<HaritaKolu, HaritaOzellikleri>(function Sahte(o, kol) {
    useImperativeHandle(kol, () => sahte);
    const { onGorunum } = o;
    useEffect(() => { sahte.bildir = onGorunum ?? null; onGorunum?.(gorunum(40)); }, [onGorunum]);
    return <canvas aria-label={o.etiket} />;
  }),
}));

const TAM = ['sayfa.atolye', 'sayfa.stok', 'musteri-tedarikci.oku', 'sayfa.musteri-tedarikci', 'sayfa.uretim-emirleri', 'satin-alma.oku', 'sevkiyat.oku'];
const firma = (id: number, ek: Partial<HaritaFirmasi> = {}): HaritaFirmasi => ({ id, ad: `ORN Firma ${String(id)}`, tur: 'tedarikci', fason: true, il: 'Konya', ilce: null, yurtDisi: false, enlem: 37.9, boylam: 32.5, ...ek });
const FIRMALAR = {
  firmalar: [
    firma(1), firma(2, { il: 'İzmir', enlem: null, boylam: null }), firma(3, { il: 'Bilinmeyen', enlem: null, boylam: null }), firma(4, { yurtDisi: true, il: null, enlem: null, boylam: null }),
    firma(5, { il: 'Van', enlem: 38.5, boylam: 43.4, tur: 'musteri', fason: false }), firma(6, { il: 'Van', enlem: 38.501, boylam: 43.401, tur: 'musteri', fason: false }),
  ],
  toplam: 6,
} satisfies FirmaHaritasiCevabi;
const ortak = { malzeme: 'ORN Kapak', birim: 'adet', uretimEmriId: 7, emirNo: 'ORN-7', opNo: 30, adim: 'Kaplama' } as const;
const DISARIDA = {
  fabrika: { enlem: 39.9, boylam: 32.8 },
  firmalar: [
    { firmaId: 1, ad: 'ORN Firma 1', tur: 'ikisi', fason: true, il: 'Konya', yurtDisi: false, enlem: 37.9, boylam: 32.5, isler: [
      { ...ortak, yer: 'firmada', tur: 'fason', miktar: '40', tarih: '2026-12-18', gecikme: 4 },
      { ...ortak, yer: 'gidecek', tur: 'fason', miktar: '5', tarih: null, gecikme: null },
      { ...ortak, yer: 'yolda', tur: 'sevkiyat', miktar: '8', opNo: null, adim: null, uretimEmriId: null, emirNo: null, tarih: '2026-12-22', gecikme: null },
    ] },
    { firmaId: 2, ad: 'ORN Firma 2', tur: 'tedarikci', fason: true, il: 'İzmir', yurtDisi: false, enlem: null, boylam: null, isler: [{ ...ortak, yer: 'firmada', tur: 'fason', miktar: '12', tarih: '2026-12-30', gecikme: null }] },
  ],
} satisfies DisFirmalarCevabi;

// Sokak paketi: tuval sahte olduğundan geometri boştur, yalnız paketin varlığı sınanır.
const PAKET: Harita = {
  sinir: [32, 39, 33, 40], olcek: 1, kentsel: [], sanayi: [], yesil: [], su: [], havalimani: [], demiryolu: [], araSokaklar: [], yerler: [],
  yolSinir: [32, 39, 33, 40], yolOlcek: 1, yolSiniflari: [], kenarSinifi: [], geometriBaslangici: [], geometriUzunlugu: [], geometri: [],
};

let istekler: string[] = [];
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum, headers: { 'content-type': 'application/json' } });
async function ciz(islemler: string[] = TAM, bozuk: string[] = [], harita: Harita | null = null) {
  istekler = [];
  vi.stubGlobal('fetch', vi.fn((adres: string | URL | Request) => {
    const yol = new URL(adres instanceof Request ? adres.url : String(adres), 'http://yerel').pathname.replace(/^\/api/, '');
    istekler.push(yol);
    if (bozuk.includes(yol)) return Promise.resolve(json(500, { hata: 'Deneme hatası' }));
    if (yol === '/oturum') return Promise.resolve(json(200, { kullanici: { id: 1, ad: 'Deneme', islemler } } as unknown as OturumCevabi));
    if (yol === '/musteri-tedarikci/harita') return Promise.resolve(json(200, FIRMALAR));
    if (yol === '/stok/dis-firmalar') return Promise.resolve(json(200, DISARIDA));
    if (yol === '/sevkiyat/harita') return Promise.resolve(json(200, { harita } satisfies HaritaCevabi));
    return Promise.resolve(json(404, {}));
  }));
  const gir = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter><TurkiyeHaritasi fabrikayaGir={gir} /></MemoryRouter>
    </QueryClientProvider>,
  );
  await screen.findByLabelText(/Türkiye haritası: sürükleyerek/);
  return gir;
}
const kart = () => screen.getByRole('region', { name: 'ORN Firma 1 firma kartı' });

beforeEach(() => { sahte.sigdir.mockReset(); sahte.ortala.mockReset(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Türkiye haritası', () => {
  it('işi olan firma adlı kutudur: geciken kırmızı, koordinatsız kesik çizgili; işi olmayan yalnız işarettir', async () => {
    await ciz();
    const geciken = await screen.findByRole('button', { name: /ORN Firma 1.*4 gün geç/ });
    expect(geciken.dataset.durum).toBe('durdu');
    expect(geciken.style.getPropertyValue('--tc-turkiye-x')).toMatch(/px$/);
    const yaklasik = screen.getByRole('button', { name: /ORN Firma 2.*12 adet/ });
    expect([yaklasik.dataset.yaklasik, geciken.dataset.yaklasik]).toEqual(['true', undefined]);
    expect(screen.queryByRole('button', { name: /ORN Firma 5/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Burada 2 firma' })).toBeTruthy();
  });

  it('kutuya basınca kart: fason ve müşteri işleri ayrı bölümde, gidecek ayrı, bağlantılar emre, firmaya ve stoka', async () => {
    await ciz();
    fireEvent.click(await screen.findByRole('button', { name: /ORN Firma 1.*gün geç/ }));
    const fason = within(kart()).getByRole('region', { name: 'Fasondaki işler' });
    expect(within(fason).getByText('40 adet firmada · 4 gün geç')).toBeTruthy();
    expect(within(fason).getByText('5 adet gidecek')).toBeTruthy();
    expect(within(fason).getByText('OP 30 Kaplama · dönüş 18.12')).toBeTruthy();
    const sevk = within(kart()).getByRole('region', { name: 'Müşteriye giden' });
    expect(within(sevk).getByText('8 adet yolda')).toBeTruthy();
    expect(within(sevk).getByText(/Emri bilinmeyen parça/)).toBeTruthy();
    expect(within(kart()).getAllByRole('link').map((l) => l.getAttribute('href'))).toEqual(['/uretim-emirleri/7', '/uretim-emirleri/7', '/musteri-tedarikci?firma=1', '/stok/depo?tur=fason']);
  });

  it('konumu olmayan ve yurt dışındaki firmalar sayısıyla ayrı listede durur', async () => {
    await ciz();
    fireEvent.click(await screen.findByRole('button', { name: 'Konumu yok 1' }));
    expect(within(screen.getByRole('complementary', { name: 'Konumu olmayan firmalar' })).getByText('ORN Firma 3')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Yurt dışı 1' }));
    expect(within(screen.getByRole('complementary', { name: 'Yurt dışı' })).getByText('ORN Firma 4')).toBeTruthy();
  });

  it('süzgeç kutuları ve listeyi daraltır; listeden seçilen firmaya gidilir, fabrikaya giriş yakınlığına varılmaz', async () => {
    await ciz();
    expect(await screen.findByRole('button', { name: 'Hepsi 6' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Dışarıda işi olan 2' }));
    expect(screen.queryByRole('button', { name: 'Burada 2 firma' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Firma listesi' }));
    const liste = screen.getByRole('complementary', { name: 'Firmalar' });
    expect(within(liste).getByText('2 firma')).toBeTruthy();
    fireEvent.change(within(liste).getByLabelText('Firma ara'), { target: { value: 'konya' } });
    expect(within(liste).getByText('1 firma')).toBeTruthy();
    act(() => { sahte.bildir!(gorunum(90 * 55, 30, 37)); });
    fireEvent.click(within(liste).getByText('ORN Firma 1'));
    expect(kart()).toBeTruthy();
    expect(sahte.ortala).toHaveBeenCalledTimes(1);
    expect(sahte.ortala.mock.calls[0]![2]).toBeLessThan(62);
  });

  it('toplu işarete basınca aynı yerdekiler listelenir, ayrı yerdekiler için yaklaşılır', async () => {
    await ciz();
    fireEvent.click(await screen.findByRole('button', { name: 'Burada 2 firma' }));
    expect(sahte.sigdir).not.toHaveBeenCalled();
    expect(within(screen.getByRole('complementary', { name: 'Burada 2 firma' })).getByText('2 firma')).toBeTruthy();
    act(() => { sahte.bildir!(gorunum(1)); });
    fireEvent.click(screen.getAllByRole('button', { name: /^Burada \d firma/ })[0]!);
    expect(sahte.sigdir).toHaveBeenCalledTimes(1);
  });

  it('fabrikaya basınca ya da üstüne odaklanınca girilir; uzaktayken girilmez', async () => {
    const gir = await ciz();
    fireEvent.click(await screen.findByRole('button', { name: /Fabrikamız/ }));
    expect(gir).toHaveBeenCalledTimes(1);
    act(() => { sahte.bildir!(gorunum(90 * 40, 32.8, 39.9)); });
    expect(gir).toHaveBeenCalledTimes(1);
    act(() => { sahte.bildir!(gorunum(90 * 70, 32.8, 39.9)); });
    expect(gir).toHaveBeenCalledTimes(2);
  });

  it('yetkisi olmayan uca istek atılmaz: yalnız stok okuyan işi olanları, yalnız firma okuyan firmaları görür', async () => {
    await ciz(['sayfa.atolye', 'sayfa.stok']);
    expect(await screen.findByRole('button', { name: 'Hepsi 2' })).toBeTruthy();
    expect(istekler.filter((y) => y !== '/oturum')).toEqual(['/stok/dis-firmalar']);
    cleanup();
    await ciz(['sayfa.atolye', 'musteri-tedarikci.oku']);
    expect(await screen.findByRole('button', { name: 'Hepsi 6' })).toBeTruthy();
    expect(istekler.filter((y) => y !== '/oturum')).toEqual(['/musteri-tedarikci/harita']);
    expect(screen.queryByRole('button', { name: /Fabrikamız/ })).toBeNull();
  });

  it('bir okuma hata verirse harita ve öteki okuma durur, hata satırı yazılır', async () => {
    await ciz(TAM, ['/stok/dis-firmalar']);
    expect(await screen.findByText(/Dışarıdaki işler alınamadı|Deneme hatası/)).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Hepsi 6' })).toBeTruthy();
  });

  it('sokaklar çizilirken harita verisinin kaynağı yazar; uzaktan ve sokak paketi yokken yazmaz', async () => {
    const KAYNAK = '© OpenStreetMap katkıcıları';
    await ciz(TAM, [], PAKET);
    await screen.findByRole('button', { name: 'Hepsi 6' });
    act(() => { sahte.bildir!(gorunum(90 * 2.1)); });
    expect(screen.queryByText(KAYNAK)).toBeNull();
    act(() => { sahte.bildir!(gorunum(90 * 2.2)); });
    expect(screen.getByText(KAYNAK)).toBeTruthy();
    cleanup();
    await ciz();
    await screen.findByRole('button', { name: 'Hepsi 6' });
    act(() => { sahte.bildir!(gorunum(90 * 2.3)); });
    expect(screen.queryByText(KAYNAK)).toBeNull();
  });

  it('açamayacağı sayfaya bağlantı verilmez: emir no düz yazıdır, firma ve stok düğmesi yoktur', async () => {
    await ciz(['sayfa.atolye', 'musteri-tedarikci.oku', 'stok.giris']);
    fireEvent.click(await screen.findByRole('button', { name: /ORN Firma 1.*gün geç/ }));
    expect(within(kart()).getAllByText('ORN-7')).toHaveLength(2);
    expect(within(kart()).queryAllByRole('link')).toEqual([]);
  });
});
