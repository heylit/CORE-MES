import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { NIYET_SURESI_MS } from '../../ortak/arayuz/widget/masaustu-niyeti.ts';
import { cikisKancalariniCalistir } from '../../ortak/veri/oturum.ts';
import { depoBelleginiSifirla } from '../../ortak/veri/tercih-deposu.ts';
import { WidgetEylemi } from './widget-tercihi.tsx';

const FIRMA = 'ORN Gizli Firma'; const KISI = 'ORN Gizli Kişi'; const TUTAR = '987654';
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const CEVAPLAR: Readonly<Record<string, unknown>> = {
  '/profil/widgetlar': { secim: null, tuslar: null, genis: [], surum: 0 },
  '/siparisler/ozet': { acikTeklif: 2, yaklasanTermin: 0, gecikenSiparis: 1, aylik: [{ ay: '2026-12', sayi: 12 }] },
  '/siparisler/termin-dagilimi': { araliklar: [{ aralik: 'gecikmis', sayi: 1 }, { aralik: '0-3', sayi: 2 }] },
  '/siparisler': { satirlar: [{ id: 5, no: 'ORN-SIP-5', firmaId: 3, firmaAd: FIRMA, termin: null, olusturma: '2026-12-20T08:00:00Z' }] },
  '/finans/ozet': { gecikenTahsilat: { sayi: 4, tutarTl: TUTAR }, yaklasanOdeme: { sayi: 6, tutarTl: TUTAR } },
  '/makineler': { makineler: [{ id: 1, kod: 'ORN-CNC-1', ad: `${KISI} tezgâhı` }] },
  '/makine-canli-durumlari': { durumlar: [{ makineId: 1, durum: 'ariza', aciklama: `${KISI} bakacak` }] },
};
const MUDUR = ['sayfa.siparisler', 'siparisler.oku', 'siparisler.onayla', 'finans.oku', 'sayfa.finans', 'sayfa.istasyonlar', 'sayfa.arkon'] as Kullanici['islemler'];
const mudur = (ek: Partial<Kullanici> = {}): Kullanici => ({ id: 7, ad: KISI, roller: ['mudur', 'muhasebe_finans'], islemler: MUDUR, ...ek });

interface Sahte extends Window { kapandi: boolean; boyutla: (boy: number) => void }
// Tarayıcının penceresi yerine ayrı belgesi olan bir çerçeve: kapanışı gerçek olayla bildirir.
const api = { window: null as Window | null, reddet: false, istek: 0, requestWindow: vi.fn<() => Promise<Window>>() };
// Pencerenin zamanlayıcısı elle vurulur.
let nabizlar: (() => void)[] = [];
const nabiz = () => act(async () => { nabizlar.forEach((n) => { n(); }); await new Promise<void>((r) => { setTimeout(r, 20); }); });
function pencereAc(): Promise<Window> {
  api.istek += 1;
  if (api.reddet) return Promise.reject(new DOMException('izin yok', 'NotAllowedError'));
  const p = document.body.appendChild(document.createElement('iframe')).contentWindow as unknown as Sahte;
  p.kapandi = false;
  p.close = () => { if (p.kapandi) return; p.kapandi = true; api.window = null; p.dispatchEvent(new Event('pagehide')); };
  p.setInterval = ((is: () => void) => { nabizlar.push(is); return nabizlar.length; }) as unknown as typeof p.setInterval;
  p.boyutla = (boy) => { Object.defineProperty(p, 'innerHeight', { value: boy, configurable: true }); p.dispatchEvent(new Event('resize')); };
  api.window = p;
  return Promise.resolve(p);
}
const pencere = () => api.window as Sahte | null;
const metni = () => pencere()!.document.documentElement.outerHTML;
const niyet = () => sessionStorage.getItem('tmi-widget-masaustu');
const niyetKur = (kisi = 7, yas = 0) => { sessionStorage.setItem('tmi-widget-masaustu', JSON.stringify({ kisi, zaman: Date.now() - yas })); };
const bekle = (ms: number) => act(() => new Promise<void>((r) => { setTimeout(r, ms); }));

let istekler: string[];
beforeEach(() => {
  Object.assign(api, { window: null, reddet: false, istek: 0 });
  api.requestWindow.mockImplementation(pencereAc);
  istekler = [];
  nabizlar = [];
  vi.stubGlobal('documentPictureInPicture', api);
  vi.stubGlobal('BroadcastChannel', undefined);
  vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
    const yol = adres.replace('/api', '').split('?')[0] ?? '';
    istekler.push(yol);
    return CEVAPLAR[yol] === undefined ? json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' }) : json(200, CEVAPLAR[yol]);
  }));
});
afterEach(() => {
  cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); localStorage.clear(); sessionStorage.clear(); depoBelleginiSifirla();
  document.querySelectorAll('iframe').forEach((c) => { c.remove(); });
});

const Adres = () => <output aria-label="Adres">{useLocation().pathname + useLocation().search}</output>;
function ac(kullanici: Kullanici | null = mudur(), yol = '/siparisler') {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  istemci.setQueryData(['oturum'], kullanici);
  const r = render(
    <QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter initialEntries={[yol]}>
      <WidgetEylemi /><Adres />
    </MemoryRouter></BildirimSaglayici></QueryClientProvider>,
  );
  return { istemci, ...r };
}
async function masaustuneAl() {
  fireEvent.click(await screen.findByRole('button', { name: /Widget panelini aç/ }));
  fireEvent.click(await screen.findByRole('button', { name: 'Masaüstüne al' }));
  await waitFor(() => { expect(pencere()?.document.querySelector('.tc-wg-masa')).toBeTruthy(); });
  return within(pencere()!.document.body);
}

describe('masaüstü penceresi', () => {
  it('tek basışla açılır, panel şeride iner; düğme aynı pencereyi kapatır (T7)', async () => {
    ac();
    await masaustuneAl();
    expect(api.istek).toBe(1);
    expect(screen.getByRole('region', { name: 'Widget şeridi' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Widget panelini aç/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Masaüstünden kaldır' }));
    expect(pencere()).toBeNull();
    expect(niyet()).toBeNull();
  });

  it('tutar, firma ve kişi adı pencerenin belgesinde hiç yoktur; sipariş kayıt no\'yla, makine kodla çıkar (T9, T21, K4)', async () => {
    ac();
    const icerik = await masaustuneAl();
    expect(await icerik.findByText('ORN-SIP-5 onay bekliyor')).toBeTruthy();
    expect(await icerik.findByRole('link', { name: 'ORN-CNC-1, Arızalı' })).toBeTruthy();
    expect(icerik.getByText('Bazı işler yalnız programda görünür.')).toBeTruthy();
    for (const gizli of [FIRMA, KISI, TUTAR, '987.654', ' TL', 'tahsilat', 'ödeme']) expect(metni(), gizli).not.toContain(gizli);
    // Aynı bilgi program içinde, panelde durur.
    fireEvent.click(screen.getByRole('button', { name: /Widget panelini aç/ }));
    const panel = await screen.findByRole('region', { name: 'Widget paneli' });
    await waitFor(() => { expect(panel.outerHTML).toContain(FIRMA); });
    await waitFor(() => { expect(panel.textContent).toContain('4 tahsilatın vadesi geçti'); });
    expect(panel.outerHTML).toContain(`${KISI} bakacak`);
    expect(metni()).not.toContain('tahsilat');
  });

  it('alçaltılınca tek satır sayı olur, yalnız görünen kaynak okunur (T14 kuralı)', async () => {
    ac();
    await masaustuneAl();
    act(() => { pencere()!.boyutla(90); });
    const satir = pencere()!.document.querySelector('.tc-wg-masa')!;
    expect(satir.hasAttribute('data-tek-satir')).toBe(true);
    expect(within(satir as HTMLElement).queryAllByRole('heading')).toEqual([]);
    // Yalnız sayılar: tuşların adına yer yoktur.
    expect(satir.querySelectorAll('a').length).toBe(satir.querySelectorAll('.tc-wg-masa-oge').length);
    expect(satir.querySelectorAll('.tc-wg-masa-oge').length).toBeGreaterThan(0);
    act(() => { pencere()!.boyutla(500); });
    expect(within(satir as HTMLElement).getAllByRole('heading').length).toBeGreaterThan(2);
  });

  it('yenileme durunca sayının eski olduğu ve saati yazar; pencereye basınca yenilenir ve yazı kalkar', async () => {
    ac();
    const icerik = await masaustuneAl();
    await icerik.findByRole('link', { name: 'ORN-CNC-1, Arızalı' });
    await nabiz();
    expect(icerik.queryByText(/Son yenileme/)).toBeNull();
    const simdi = Date.now();
    const saat = vi.spyOn(Date, 'now').mockReturnValue(simdi + 2 * 60 * 60_000);
    const once = istekler.length;
    await nabiz();
    expect(istekler.length).toBe(once);
    expect(icerik.getByText(/^Son yenileme \d\d:\d\d\. Yenilemek için basın\.$/)).toBeTruthy();
    act(() => { pencere()!.boyutla(90); });
    expect(icerik.getByRole('status').firstElementChild?.nextElementSibling?.textContent).toMatch(/^\d\d:\d\d$/);
    expect(icerik.getByText(/^Son yenileme \d\d:\d\d\. Yenilemek için basın\.$/)).toBeTruthy();
    act(() => { pencere()!.boyutla(500); });
    fireEvent.pointerDown(pencere()!.document.body);
    await waitFor(async () => { await nabiz(); expect(icerik.queryByText(/Son yenileme/)).toBeNull(); });
    expect(istekler.length).toBeGreaterThan(once);
    saat.mockRestore();
  });

  it('bütün yetkileri alınan kişinin penceresi kapanır', async () => {
    const { istemci } = ac();
    await masaustuneAl();
    act(() => { istemci.setQueryData(['oturum'], mudur({ islemler: [] })); });
    await waitFor(() => { expect(pencere()).toBeNull(); });
    expect(niyet()).toBeNull();
  });

  it('penceredeki basış ana pencerede sayfayı açar ve onu öne getirir (P4)', async () => {
    const one = vi.spyOn(window, 'focus').mockImplementation(() => undefined);
    ac();
    const icerik = await masaustuneAl();
    fireEvent.click(await icerik.findByRole('link', { name: /Sipariş onayı/ }));
    expect(one).toHaveBeenCalled();
    expect(screen.getByRole('status', { name: 'Adres' }).textContent).toContain('/siparisler');
    expect(istekler.filter((i) => i.includes('sec'))).toEqual([]);
  });

  it('kişi pencereyi kapatınca niyet silinir; sayfa yenilenince ilk basışta geri açılır (T8)', async () => {
    ac();
    await masaustuneAl();
    expect(niyet()).not.toBeNull();
    act(() => { pencere()!.close(); });
    await bekle(350);
    expect(niyet()).toBeNull();
    cleanup();
    niyetKur();
    ac();
    const is = vi.fn();
    const dugme = document.body.appendChild(document.createElement('button'));
    dugme.addEventListener('click', is);
    fireEvent.click(dugme);
    await waitFor(() => { expect(pencere()).not.toBeNull(); });
    expect(is).toHaveBeenCalledTimes(1);
    fireEvent.click(dugme);
    await bekle(20);
    // Biri düğmeyle, biri yenilemeden sonra; açıkken basış yeniden istemez.
    expect(api.istek).toBe(2);
    dugme.remove();
  });

  it('kalkan panelin geç kalan kapanış işi sonraki panelin niyetini silmez (T8)', async () => {
    ac();
    await masaustuneAl();
    cleanup();
    niyetKur();
    await bekle(350);
    expect(niyet()).not.toBeNull();
  });

  it('basış önce kendi işini bitirir, pencere ondan sonra istenir (T18)', async () => {
    niyetKur();
    ac();
    const sira: string[] = [];
    api.requestWindow.mockImplementation(() => { sira.push('pencere'); return pencereAc(); });
    const dugme = document.body.appendChild(document.createElement('button'));
    dugme.addEventListener('click', () => { sira.push('kaydet'); });
    fireEvent.click(dugme);
    await waitFor(() => { expect(sira).toEqual(['kaydet', 'pencere']); });
    dugme.remove();
  });

  it('Enter ve boşluk da ilk basıştır; öteki tuşlar değildir', async () => {
    niyetKur();
    ac();
    fireEvent.keyDown(document.body, { key: 'a' });
    await bekle(20);
    expect(api.istek).toBe(0);
    fireEvent.keyDown(document.body, { key: 'Enter' });
    await waitFor(() => { expect(pencere()).not.toBeNull(); });
  });

  it('tarayıcı reddederse en çok üç basışta denenir, hata iletisi çıkmaz (T19)', async () => {
    niyetKur();
    api.reddet = true;
    ac();
    for (let i = 0; i < 6; i += 1) { fireEvent.click(document.body); await bekle(5); }
    expect(api.istek).toBe(3);
    expect(niyet()).toBeNull();
    expect(screen.queryByText(/açılamadı/)).toBeNull();
  });

  it.each([
    ['başka kişinin niyeti', () => { niyetKur(8); }, '/siparisler'],
    ['12 saatten eski niyet', () => { niyetKur(7, NIYET_SURESI_MS); }, '/siparisler'],
    ['bozuk kayıt', () => { sessionStorage.setItem('tmi-widget-masaustu', '{'); }, '/siparisler'],
    ['Üretim Terminali', () => { niyetKur(); }, '/uretim-terminali'],
    ['televizyon görünümü', () => { niyetKur(); const k = document.body.appendChild(document.createElement('div')); k.className = 'tc-kabuk'; k.dataset['tamEkran'] = ''; }, '/arkon/uretim'],
    ['Okut penceresi', () => { niyetKur(); document.body.appendChild(document.createElement('div')).className = 'tc-kod-okuyucu'; }, '/stok'],
  ])('%s: basışta pencere istenmez', async (_, kur, yol) => {
    kur();
    ac(mudur(), yol);
    fireEvent.click(document.body);
    await bekle(20);
    expect(api.istek).toBe(0);
    document.querySelectorAll('.tc-kabuk, .tc-kod-okuyucu').forEach((e) => { e.remove(); });
  });

  it.each([
    ['oturum süresi dolunca', null],
    ['başka kişi girince', mudur({ id: 8 })],
  ])('%s pencere kapanır, niyet kalmaz (T10, T20)', async (_, sonraki) => {
    const { istemci } = ac();
    await masaustuneAl();
    const eski = pencere()!;
    act(() => { istemci.setQueryData(['oturum'], sonraki); });
    await waitFor(() => { expect(eski.kapandi).toBe(true); });
    expect(niyet()).toBeNull();
    fireEvent.click(document.body);
    await bekle(20);
    expect(api.istek).toBe(1);
  });

  it('pencere Ana sayfada da açık kalır', async () => {
    niyetKur();
    ac(mudur(), '/');
    fireEvent.click(document.body);
    await waitFor(() => { expect(pencere()?.document.querySelector('.tc-wg-masa')).toBeTruthy(); });
    expect(screen.queryByRole('region', { name: /^Widget/ })).toBeNull();
  });

  it('tarayıcı desteklemiyorsa düğme çizilmez', async () => {
    vi.stubGlobal('documentPictureInPicture', undefined);
    ac();
    fireEvent.click(await screen.findByRole('button', { name: /Widget panelini aç/ }));
    await screen.findByRole('region', { name: 'Widget paneli' });
    expect(screen.queryByRole('button', { name: 'Masaüstüne al' })).toBeNull();
  });
});

describe('öteki sekmeler', () => {
  class Kanal {
    static hepsi = new Set<Kanal>();
    onmessage: ((o: MessageEvent) => void) | null = null;
    readonly name: string;
    constructor(name: string) { this.name = name; Kanal.hepsi.add(this); }
    postMessage(data: unknown) { for (const k of Kanal.hepsi) if (k !== this && k.name === this.name) queueMicrotask(() => { if (Kanal.hepsi.has(k)) k.onmessage?.(new MessageEvent('message', { data })); }); }
    close() { Kanal.hepsi.delete(this); }
  }
  beforeEach(() => { Kanal.hepsi.clear(); vi.stubGlobal('BroadcastChannel', Kanal); });

  it('pencere başka sekmedeyse kopyalanan sekme onu elinden almaz', async () => {
    const oteki = new Kanal('tmi-widget-masaustu');
    oteki.onmessage = (o) => { if (o.data === 'sor') oteki.postMessage('var'); };
    niyetKur();
    ac();
    await bekle(5);
    expect(niyet()).toBeNull();
    fireEvent.click(document.body);
    await bekle(20);
    expect(api.istek).toBe(0);
  });

  it('başka sekmeden çıkılınca pencere kapanır; bu sekmeden çıkış ötekilere duyurulur (T20)', async () => {
    const oteki = new Kanal('tmi-widget-masaustu');
    const gelen: unknown[] = [];
    oteki.onmessage = (o) => { gelen.push(o.data); };
    ac();
    await masaustuneAl();
    act(() => { cikisKancalariniCalistir(); });
    await bekle(5);
    expect(gelen).toContain('cikis');
    // Çıkışın yapıldığı sekmede de pencere hemen kapanır.
    await waitFor(() => { expect(pencere()).toBeNull(); });
    await masaustuneAl();
    act(() => { oteki.postMessage('cikis'); });
    await waitFor(() => { expect(pencere()).toBeNull(); });
    expect(niyet()).toBeNull();
  });
});
