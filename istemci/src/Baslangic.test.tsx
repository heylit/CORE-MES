import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { BildirimSaglayici } from './ortak/arayuz/index.ts';
import { ISTASYON_BOSTA_MS } from './ortak/veri/bosta-cikis.ts';
import { cikisDuyur, girisDuyur } from './ortak/veri/pencereler.ts';
import { depoBelleginiSifirla } from './ortak/veri/tercih-deposu.ts';
import { Baslangic } from './Baslangic.tsx';

const kisi = (ek: Partial<Kullanici> = {}): Kullanici => ({ id: 7, ad: 'ORN Birinci', roller: ['mudur'], islemler: ['sayfa.siparisler', 'siparisler.oku', 'siparisler.onayla', 'sayfa.arkon'] as Kullanici['islemler'], ...ek });
const IKINCI = kisi({ id: 8, ad: 'ORN İkinci' });
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });

// Aynı tarayıcının öteki pencereleri yerine: iletiyi gönderen dışındaki bütün kanallar alır.
class Kanal {
  static acik = new Set<Kanal>();
  onmessage: ((o: MessageEvent) => void) | null = null;
  readonly name: string;
  constructor(name: string) { this.name = name; Kanal.acik.add(this); }
  postMessage(data: unknown) {
    for (const k of [...Kanal.acik]) if (k !== this && k.name === this.name) queueMicrotask(() => { k.onmessage?.(new MessageEvent('message', { data })); });
  }
  close() { Kanal.acik.delete(this); }
}

const olaylar: string[] = [];
const rir = { window: null as Window | null, reddet: false, requestWindow: vi.fn() };
function widgetPenceresi(): Promise<Window> {
  olaylar.push('widget');
  if (rir.reddet) return Promise.reject(new DOMException('izin yok', 'NotAllowedError'));
  const p = document.body.appendChild(document.createElement('iframe')).contentWindow!;
  p.close = () => { rir.window = null; p.dispatchEvent(new Event('pagehide')); };
  p.resizeTo = () => undefined;
  Object.defineProperties(p, { innerHeight: { value: 500 }, innerWidth: { value: 420 }, outerHeight: { value: 530 }, outerWidth: { value: 422 } });
  rir.window = p;
  return Promise.resolve(p);
}
const program = { acik: null as null | { href: string }, engelle: false, iletiler: [] as unknown[] };
function programAc() {
  olaylar.push('program');
  if (program.engelle) return null;
  program.acik ??= { href: 'about:blank' };
  const yer = program.acik;
  return { location: { get href() { return yer.href; }, replace: (y: string) => { yer.href = y; } }, postMessage: (d: unknown) => { program.iletiler.push(d); }, focus: () => { olaylar.push('one'); } };
}

let oturumdaki: Kullanici | null;
let acik: boolean;
let giris: () => Promise<Response>;
let istekler: string[];
beforeEach(() => {
  olaylar.length = 0;
  Object.assign(rir, { window: null, reddet: false });
  rir.requestWindow.mockImplementation(widgetPenceresi);
  Object.assign(program, { acik: null, engelle: false, iletiler: [] });
  Kanal.acik.clear();
  oturumdaki = kisi();
  acik = true;
  istekler = [];
  giris = () => { oturumdaki = kisi(); return Promise.resolve(json(200, { kullanici: oturumdaki })); };
  vi.stubGlobal('documentPictureInPicture', rir);
  vi.stubGlobal('BroadcastChannel', Kanal);
  vi.spyOn(window, 'open').mockImplementation(programAc as unknown as typeof window.open);
  vi.stubGlobal('fetch', vi.fn((adres: string, secenek?: RequestInit) => {
    const yol = adres.replace('/api', '').split('?')[0] ?? '';
    istekler.push(yol);
    if (yol === '/oturum') return Promise.resolve(json(200, { kullanici: oturumdaki }));
    if (yol === '/oturum/giris') return giris();
    if (yol === '/oturum/cikis') { oturumdaki = null; return Promise.resolve(json(200, {})); }
    if (oturumdaki === null) return Promise.resolve(json(401, { kod: 'OTURUM', mesaj: 'Oturum yok.' }));
    if (yol === '/profil/widgetlar') return Promise.resolve(json(200, { secim: null, tuslar: null, genis: [], acik, surum: 1 }));
    if (yol === '/kapali-sayfalar') return Promise.resolve(json(200, { kapali: [] }));
    if (yol === '/arkon/islerim') return Promise.resolve(json(200, { isler: [] }));
    return Promise.resolve(json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' }));
  }));
});
afterEach(() => {
  cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); localStorage.clear(); depoBelleginiSifirla();
  document.querySelectorAll('iframe').forEach((c) => { c.remove(); });
});

function kur() {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><Baslangic /></BildirimSaglayici></QueryClientProvider>);
}
const dugme = () => screen.findByRole('button', { name: /^(?:Aç|CORE MES’i aç)$/ });
async function bas() {
  const d = await dugme();
  await waitFor(() => { expect(d).toHaveProperty('disabled', false); });
  fireEvent.click(d);
}
const widgetAcik = () => waitFor(() => { expect(rir.window?.document.querySelector('.tc-wg-masa')).toBeTruthy(); });
async function gir() {
  fireEvent.click(await screen.findByRole('button', { name: 'Parola ile gir' }));
  fireEvent.change(screen.getByLabelText(/^Kullanıcı adı/), { target: { value: 'ornek' } });
  fireEvent.change(screen.getByLabelText(/^Parola/), { target: { value: 'ornek-parola' } });
  fireEvent.click(screen.getByRole('button', { name: 'Giriş yap' }));
}

describe('başlangıç penceresi (5645 D3)', () => {
  it('tek "Aç" önce widget’ı, sonra CORE MES’i açar; ikinci basış açık olanı öne getirir, yenilemez (T17)', async () => {
    kur();
    await bas();
    await widgetAcik();
    await waitFor(() => { expect(olaylar).toEqual(['widget', 'program', 'one']); });
    expect(program.acik?.href).toBe('/');
    expect(screen.getByText(/kapatırsanız widget da kapanır/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'CORE MES’i aç' })).toBeTruthy();
    program.acik!.href = 'http://localhost/siparisler';
    await bas();
    await waitFor(() => { expect(olaylar).toEqual(['widget', 'program', 'one', 'program', 'one']); });
    expect(program.acik?.href).toBe('http://localhost/siparisler');
    expect(program.iletiler).toEqual([]);
  });

  it('art arda iki basış iki pencere istemez (T17)', async () => {
    kur();
    const d = await dugme();
    await waitFor(() => { expect(d).toHaveProperty('disabled', false); });
    fireEvent.click(d); fireEvent.click(d);
    await widgetAcik();
    expect(olaylar.filter((o) => o === 'widget')).toHaveLength(1);
    expect(olaylar.filter((o) => o === 'program')).toHaveLength(1);
  });

  it('CORE MES penceresi engellenirse izin adımı yazar; izin verilince aynı düğme açar (T17)', async () => {
    program.engelle = true;
    kur();
    await bas();
    expect((await screen.findByRole('alert')).textContent).toMatch(/engelledi.*her zaman izin verin/);
    program.engelle = false;
    await bas();
    await waitFor(() => { expect(screen.queryByRole('alert')).toBeNull(); });
    expect(program.acik?.href).toBe('/');
  });

  it('widget reddedilirse CORE MES yine açılır, "Aç" yeniden istenir (T32)', async () => {
    rir.reddet = true;
    kur();
    await bas();
    expect((await screen.findByRole('alert')).textContent).toBe('Widget açılamadı. Yeniden "Aç"a basın.');
    expect(program.acik?.href).toBe('/');
  });

  it.each([
    ['ayar kapalı', {}, false], ['telefon', { cihazProfili: 'telefon' }, true], ['sınırlı hesap', { sinirli: 'dis' }, true], ['istasyon, ayar kapalı', { cihazProfili: 'istasyon' }, false],
  ] as const)('%s: yalnız CORE MES açılır, pano isteği yoktur (T18)', async (_, ek, ayar) => {
    oturumdaki = kisi(ek as Partial<Kullanici>);
    acik = ayar;
    kur();
    await bas();
    await waitFor(() => { expect(program.acik?.href).toBe('/'); });
    expect(olaylar).toEqual(['program', 'one']);
    expect(istekler.filter((y) => /arkon|siparisler/.test(y))).toEqual([]);
  });

  it('widget’taki bağlantı açık pencereye iletilir, sayfa yeniden yüklenmez; kapalıysa doğru sayfayla açılır (T9)', async () => {
    kur();
    await bas();
    await widgetAcik();
    program.acik!.href = 'http://localhost/teklifler';
    const bag = await waitFor(() => {
      const a = rir.window!.document.querySelector<HTMLAnchorElement>('.tc-wg-masa a[href]');
      expect(a).not.toBeNull();
      return a!;
    });
    const yol = bag.getAttribute('href')!;
    fireEvent.click(bag);
    expect(program.iletiler).toEqual([{ tur: 'tmi-git', yol }]);
    expect(program.acik?.href).toBe('http://localhost/teklifler');
    program.acik = null;
    fireEvent.click(bag);
    expect(program.acik).toEqual({ href: yol });
    expect(window.location.pathname).toBe('/');
  });
});

describe('başlangıç penceresinde giriş (5645 D3)', () => {
  it('oturum yoksa giriş alanı gelir; tek basış girer, widget’ı ve CORE MES’i açar', async () => {
    oturumdaki = null;
    kur();
    await gir();
    await widgetAcik();
    await waitFor(() => { expect(olaylar).toEqual(['widget', 'program', 'one']); });
    expect(istekler.filter((y) => y === '/oturum/giris')).toHaveLength(1);
  });

  it.each(['Kullanıcı adı veya parola hatalı.', 'Hesap kilitli.'])('reddedilen girişte sunucunun iletisi yazar, pencere açılmaz, parola silinir: %s (T31)', async (mesaj) => {
    oturumdaki = null;
    giris = () => Promise.resolve(json(401, { kod: 'GIRIS', mesaj }));
    kur();
    await gir();
    expect(await screen.findByText(mesaj)).toBeTruthy();
    expect(screen.getByLabelText(/^Parola/)).toHaveProperty('value', '');
    expect(olaylar).toEqual([]);
  });

  it('PIN belirlemesi gereken kişi önce onu belirler, pencere açılmaz (T31)', async () => {
    oturumdaki = null;
    giris = () => Promise.resolve(json(200, { kullanici: null, pinBelirlenecek: true }));
    kur();
    await gir();
    expect(await screen.findByRole('heading', { name: 'PIN belirleyin' })).toBeTruthy();
    expect(olaylar).toEqual([]);
  });

  it('giriş yavaşsa ve basışın izni düştüyse oturum açık kalır, "Aç" yeniden istenir; ikinci giriş yapılmaz (T32)', async () => {
    oturumdaki = null;
    rir.reddet = true;
    program.engelle = true;
    kur();
    await gir();
    expect((await screen.findByRole('alert')).textContent).toMatch(/yeniden basın/);
    rir.reddet = false;
    program.engelle = false;
    await bas();
    await widgetAcik();
    expect(istekler.filter((y) => y === '/oturum/giris')).toHaveLength(1);
  });
});

describe('oturum pencereler arasında birdir (5645 D3)', () => {
  it('CORE MES’te çıkılınca widget kapanır, giriş alanı gelir (T8)', async () => {
    kur();
    await bas();
    await widgetAcik();
    oturumdaki = null;
    act(() => { cikisDuyur(); });
    expect(await screen.findByRole('heading', { name: 'Giriş' })).toBeTruthy();
    expect(rir.window).toBeNull();
  });

  it('başka kişi girince öncekinin widget’ı kapanır, yenininki sormadan gelmez (T15)', async () => {
    kur();
    await bas();
    await widgetAcik();
    olaylar.length = 0;
    oturumdaki = IKINCI;
    act(() => { girisDuyur(IKINCI.id); });
    expect(await screen.findByText(IKINCI.ad)).toBeTruthy();
    expect(rir.window).toBeNull();
    const d = await dugme();
    await waitFor(() => { expect(d).toHaveProperty('disabled', false); });
    expect(olaylar).toEqual([]);
  });

  it('aynı kişinin girişi ve sahipsiz çıkış duyurusu açık widget’ı bozmaz', async () => {
    kur();
    await bas();
    await widgetAcik();
    const once = istekler.filter((y) => y === '/oturum').length;
    act(() => { girisDuyur(7); });
    await act(() => new Promise<void>((r) => { setTimeout(r, 20); }));
    expect(rir.window).not.toBeNull();
    expect(istekler.filter((y) => y === '/oturum')).toHaveLength(once);
  });

  it('oturum sunucuda bitince sayılar kalkar, giriş istenir, istek sürmez (T14)', async () => {
    oturumdaki = kisi();
    kur();
    await bas();
    await widgetAcik();
    oturumdaki = null;
    // Kişinin basışı yeni bir okuma getirir; cevabı 401'dir.
    act(() => { window.dispatchEvent(new Event('focus')); });
    expect(await screen.findByRole('heading', { name: 'Giriş' })).toBeTruthy();
    expect(rir.window).toBeNull();
    const once = istekler.length;
    await act(() => new Promise<void>((r) => { setTimeout(r, 100); }));
    expect(istekler).toHaveLength(once);
  });

  it('istasyonda iki pencereye de sekiz saat dokunulmazsa widget açıkken de çıkar; yalnız CORE MES’te çalışan çıkarılmaz (T33)', async () => {
    oturumdaki = kisi({ cihazProfili: 'istasyon' });
    vi.useFakeTimers({ shouldAdvanceTime: true });
    kur();
    await bas();
    await widgetAcik();
    const ileri = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
    // CORE MES penceresindeki dokunma: aynı depoya yazılır.
    for (let saat = 0; saat < 10; saat += 1) {
      await ileri(60 * 60_000);
      localStorage.setItem('tmi.son-dokunma', String(Date.now()));
    }
    expect(istekler).not.toContain('/oturum/cikis');
    expect(rir.window).not.toBeNull();
    await ileri(ISTASYON_BOSTA_MS - 60_000);
    expect(istekler).not.toContain('/oturum/cikis');
    await ileri(2 * 60_000);
    expect(istekler).toContain('/oturum/cikis');
    expect(rir.window).toBeNull();
  });
});
