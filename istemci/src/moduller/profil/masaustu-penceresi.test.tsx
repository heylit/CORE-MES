import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { HesapMaddesiBaglami, type HesapMaddesiDurumu } from '../../ortak/rota/ust-eylemler.ts';
import { KAPATMA_SURESI_MS } from '../../ortak/arayuz/widget/masaustu-kapatma.ts';
import { cikisKancalariniCalistir } from '../../ortak/veri/oturum.ts';
import { depoBelleginiSifirla } from '../../ortak/veri/tercih-deposu.ts';
import { WidgetAyariKarti } from './WidgetAyariKarti.tsx';
import { WidgetEylemi } from './widget-tercihi.tsx';

const FIRMA = 'ORN Gizli Firma'; const KISI = 'ORN Gizli Kişi'; const TUTAR = '987654';
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const CEVAPLAR: Readonly<Record<string, unknown>> = {
  '/profil/widgetlar': { secim: null, tuslar: null, genis: [], acik: true, surum: 0 },
  '/siparisler/ozet': { acikTeklif: 2, yaklasanTermin: 0, gecikenSiparis: 1, aylik: [{ ay: '2026-12', sayi: 12 }] },
  '/siparisler/termin-dagilimi': { araliklar: [{ aralik: 'gecikmis', sayi: 1 }, { aralik: '0-3', sayi: 2 }] },
  '/siparisler': { satirlar: [{ id: 5, no: 'ORN-SIP-5', firmaId: 3, firmaAd: FIRMA, termin: null, olusturma: '2026-12-20T08:00:00Z' }] },
  '/finans/ozet': { gecikenTahsilat: { sayi: 4, tutarTl: TUTAR }, yaklasanOdeme: { sayi: 6, tutarTl: TUTAR } },
  '/makineler': { makineler: [{ id: 1, kod: 'ORN-CNC-1', ad: `${KISI} tezgâhı` }] },
  '/arkon/islerim': { isler: [{ emirId: 1, emirNo: 'ORN-UE-1', isEmriId: 11, opNo: 10, istasyon: 'ORN-IST', istasyonAd: `${KISI} istasyonu`, mc: 'ORN-CNC-1', makineAd: `${KISI} tezgâhı`, giris: '2026-12-20T08:00:00Z', hedef: 50, yapilan: 12 }] },
  '/makine-canli-durumlari': { durumlar: [{ makineId: 1, durum: 'ariza', aciklama: `${KISI} bakacak` }] },
};
const MUDUR = ['sayfa.siparisler', 'siparisler.oku', 'siparisler.onayla', 'finans.oku', 'sayfa.finans', 'sayfa.istasyonlar', 'sayfa.arkon'] as Kullanici['islemler'];
const mudur = (ek: Partial<Kullanici> = {}): Kullanici => ({ id: 7, ad: KISI, roller: ['mudur', 'muhasebe_finans'], islemler: MUDUR, ...ek });

interface Sahte extends Window { kapandi: boolean; boyutla: (boy: number, en?: number) => void }
// Tarayıcının penceresi yerine ayrı belgesi olan bir çerçeve: kapanışı gerçek olayla bildirir.
const api = { window: null as Window | null, reddet: false, istek: 0, requestWindow: vi.fn<(s?: { width?: number; height?: number; preferInitialWindowPlacement?: boolean }) => Promise<Window>>() };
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
  p.boyutla = (boy, en = 420) => {
    Object.defineProperty(p, 'innerHeight', { value: boy, configurable: true });
    Object.defineProperty(p, 'innerWidth', { value: en, configurable: true });
    p.dispatchEvent(new Event('resize'));
  };
  Object.defineProperties(p, { outerHeight: { get: () => p.innerHeight + 30 }, outerWidth: { get: () => p.innerWidth + 2 } });
  p.resizeTo = (en, boy) => { p.boyutla(boy - 30, en - 2); };
  p.boyutla(500);
  api.window = p;
  return Promise.resolve(p);
}
const pencere = () => api.window as Sahte | null;
const metni = () => pencere()!.document.documentElement.outerHTML;
const KAPATMA = 'tmi-widget-kapatildi';
const kapatildi = () => (JSON.parse(localStorage.getItem(KAPATMA) ?? 'null') as { kapatildi: number | null } | null)?.kapatildi ?? null;
const kapatmaKur = (kisi = 7, yas = 0) => { localStorage.setItem(KAPATMA, JSON.stringify({ kisi, sahip: 'oteki', kapatildi: Date.now() - yas })); };
const bekle = (ms: number) => act(() => new Promise<void>((r) => { setTimeout(r, ms); }));

let istekler: string[];
let madde: HesapMaddesiDurumu | null;
let tercih: unknown;
let kaydet: (govde: Record<string, unknown>) => Response;
beforeEach(() => {
  Object.assign(api, { window: null, reddet: false, istek: 0 });
  api.requestWindow.mockImplementation(pencereAc);
  istekler = [];
  madde = null;
  tercih = CEVAPLAR['/profil/widgetlar'];
  kaydet = (govde) => json(200, { ...govde, surum: Number(govde['surum']) + 1 });
  nabizlar = [];
  vi.stubGlobal('documentPictureInPicture', api);
  vi.stubGlobal('BroadcastChannel', undefined);
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
    const yol = adres.replace('/api', '').split('?')[0] ?? '';
    istekler.push(yol);
    if (secenek?.method === 'POST') return kaydet(JSON.parse(String(secenek.body)) as Record<string, unknown>);
    if (yol === '/profil/widgetlar') return json(200, tercih);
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
  const yaz = (_: string, d: HesapMaddesiDurumu | null) => { madde = d ?? madde; };
  const agac = (istek: number) => (
    <QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter initialEntries={[yol]}>
      <HesapMaddesiBaglami.Provider value={yaz}><WidgetEylemi acmaIstegi={istek} /></HesapMaddesiBaglami.Provider><Adres />{yol.startsWith('/profil') && <WidgetAyariKarti />}
    </MemoryRouter></BildirimSaglayici></QueryClientProvider>
  );
  let istek = 0;
  const r = render(agac(istek));
  menudenBas = () => { istek += 1; r.rerender(agac(istek)); };
  return { istemci, ...r };
}
let menudenBas: () => void;
// Seçim okunmadan pencere istenmez.
const hazir = () => waitFor(() => { expect(madde).toMatchObject({ gizli: false }); });
async function masaustundeAc() {
  await hazir();
  menudenBas();
  await waitFor(() => { expect(pencere()?.document.querySelector('.tc-wg-masa')).toBeTruthy(); });
  return within(pencere()!.document.body);
}
const altW = (p: Window = window) => { fireEvent.keyDown(p.document.body, { key: 'w', code: 'KeyW', altKey: true }); };

describe('masaüstü penceresi', () => {
  it('tek basışla doğrudan masaüstünde açılır, sayfada panel ve şerit yoktur; aynı madde kapatır (T1, T22)', async () => {
    localStorage.setItem('tmi-widget-paneli-7', JSON.stringify({ durum: 'acik' }));
    ac();
    await hazir();
    await bekle(50);
    expect(screen.queryByRole('region', { name: /^Widget/ })).toBeNull();
    await masaustundeAc();
    expect(api.istek).toBe(1);
    expect(screen.queryByRole('region', { name: /^Widget/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Masaüstüne al|Widget panelini aç/ })).toBeNull();
    expect(madde).toMatchObject({ baslik: 'Masaüstü widget’ını kapat' });
    menudenBas();
    await waitFor(() => { expect(pencere()).toBeNull(); });
    expect(madde).toMatchObject({ baslik: 'Masaüstü widget’ını aç' });
  });

  it('widget’ı başlangıç penceresi taşıyorsa menüdeki madde onu elinden almaz, nerede olduğunu söyler (5645)', async () => {
    vi.stubGlobal('BroadcastChannel', class {
      onmessage: ((o: MessageEvent) => void) | null = null;
      postMessage(d: unknown) { if (d === 'sor') queueMicrotask(() => { this.onmessage?.(new MessageEvent('message', { data: 'baslangicta' })); }); }
      close() { this.onmessage = null; }
    });
    ac();
    await hazir();
    menudenBas();
    expect(await screen.findByText(/Widget zaten masaüstünde/)).toBeTruthy();
    expect(api.istek).toBe(0);
  });

  it('Alt+W açar; imleç penceredeyken de kapatır (T11)', async () => {
    ac();
    await hazir();
    altW();
    await waitFor(() => { expect(pencere()?.document.querySelector('.tc-wg-masa')).toBeTruthy(); });
    altW(pencere()!);
    await waitFor(() => { expect(pencere()).toBeNull(); });
  });

  it('Alt+W yazı alanında ve açık pencere varken açmaz (T12)', async () => {
    ac();
    await hazir();
    const alan = document.body.appendChild(document.createElement('input'));
    fireEvent.keyDown(alan, { key: 'w', code: 'KeyW', altKey: true });
    alan.remove();
    const ortu = document.body.appendChild(document.createElement('div'));
    ortu.setAttribute('aria-modal', 'true');
    altW();
    ortu.remove();
    await bekle(20);
    expect(api.istek).toBe(0);
  });

  it('küçülünce sayılar adıyla tek satırdır, Büyüt önceki boya döner (T5, T6)', async () => {
    tercih = { secim: ['istasyonlar-makine-grafik', 'siparisler-termin-grafik'], tuslar: null, genis: [], acik: true, surum: 1 };
    ac();
    const icerik = await masaustundeAc();
    act(() => { pencere()!.boyutla(480, 460); });
    fireEvent.click(icerik.getByRole('button', { name: 'Küçült' }));
    expect(pencere()!.innerHeight).toBe(76);
    const masa = pencere()!.document.querySelector<HTMLElement>('.tc-wg-masa')!;
    expect(masa.hasAttribute('data-kucuk')).toBe(true);
    const ogeler = [...masa.querySelectorAll('a.tc-wg-masa-oge')];
    expect(ogeler.length).toBeGreaterThan(0);
    for (const o of ogeler) expect(o.querySelector('small')?.textContent).not.toBe('');
    fireEvent.click(icerik.getByRole('button', { name: 'Büyüt' }));
    expect(masa.hasAttribute('data-kucuk')).toBe(false);
    expect([pencere()!.innerWidth, pencere()!.innerHeight]).not.toEqual([460, 76]);
  });

  it('kişinin çektiği boy hatırlanır; küçükken kapanan pencere büyük gelir (T13)', async () => {
    ac();
    const icerik = await masaustundeAc();
    await bekle(750);
    act(() => { pencere()!.boyutla(480, 460); });
    await bekle(350);
    fireEvent.click(icerik.getByRole('button', { name: 'Küçült' }));
    await bekle(350);
    fireEvent.click(icerik.getByRole('button', { name: 'Büyüt' }));
    expect([pencere()!.innerWidth, pencere()!.innerHeight]).toEqual([460, 480]);
    // Kenardan küçültmek de Küçült gibidir: kapanan pencere küçük boyda açılmaz.
    await bekle(750);
    act(() => { pencere()!.boyutla(80, 460); });
    await bekle(350);
    menudenBas();
    await waitFor(() => { expect(pencere()).toBeNull(); });
    await masaustundeAc();
    expect(api.requestWindow).toHaveBeenLastCalledWith({ width: 460, height: 480, preferInitialWindowPlacement: true });
  });

  it('kişi boyu değiştirmediyse her açılış dizilimden boylanır; dizilim aynıysa tarayıcının hatırladığı yer korunur (T6)', async () => {
    tercih = { secim: ['siparisler-termin-grafik'], tuslar: null, genis: ['siparisler-termin-grafik'], acik: true, surum: 1 };
    ac();
    const icerik = await masaustundeAc();
    const ilk = api.requestWindow.mock.lastCall?.[0];
    expect(ilk?.preferInitialWindowPlacement).toBe(true);
    // Açılışın kendi boyutlandırma olayı ve düğmeler kişinin boyu sayılmaz.
    act(() => { pencere()!.boyutla(505, 418); });
    fireEvent.click(icerik.getByRole('button', { name: 'Küçült' }));
    fireEvent.click(icerik.getByRole('button', { name: 'Büyüt' }));
    await bekle(350);
    const kapatAc = async () => { menudenBas(); await waitFor(() => { expect(pencere()).toBeNull(); }); return masaustundeAc(); };
    const ikinci = await kapatAc();
    expect(api.requestWindow).toHaveBeenLastCalledWith({ ...ilk, preferInitialWindowPlacement: false });
    fireEvent.click(ikinci.getByRole('button', { name: 'Düzenle' }));
    for (const ad of ['Makineler: ekle', 'Bugün dikkat: ekle']) fireEvent.click(ikinci.getByRole('button', { name: ad }));
    await bekle(350);
    await kapatAc();
    const son = api.requestWindow.mock.lastCall?.[0];
    expect(son?.height).toBeGreaterThan(ilk?.height ?? Infinity);
    expect(son?.preferInitialWindowPlacement).toBe(true);
  });

  it('pencerede düzenlenir; burada çizilemeyen widget kayıtta kalır, adı pencerede geçmez (T7, T20)', async () => {
    // Yetkisi olmayan sayfanın widget'ı: kişi onu başka görevindeyken seçmiştir.
    const BURADA_YOK = 'satin-alma-akis-grafik';
    tercih = { secim: ['istasyonlar-makine-grafik', BURADA_YOK, 'siparisler-termin-grafik'], tuslar: null, genis: [], acik: true, surum: 1 };
    const yazilan: Record<string, unknown>[] = [];
    const asil = kaydet;
    kaydet = (g) => { yazilan.push(g); return asil(g); };
    ac();
    const icerik = await masaustundeAc();
    fireEvent.click(icerik.getByRole('button', { name: 'Düzenle' }));
    expect(icerik.getByRole('group', { name: 'Eklenebilir widget’lar' })).toBeTruthy();
    const once = icerik.getAllByRole('heading', { level: 3 }).length;
    expect(metni()).not.toContain('Tedarik akışı');
    fireEvent.click(icerik.getAllByRole('button', { name: /çıkar/ }).at(-1)!);
    await waitFor(() => { expect(yazilan.length).toBe(1); });
    expect(yazilan[0]?.['secim']).toEqual(['istasyonlar-makine-grafik', BURADA_YOK]);
    expect(icerik.getAllByRole('heading', { level: 3 }).length).toBe(once - 1);
    fireEvent.click(icerik.getByRole('button', { name: 'Düzenlemeyi bitir' }));
    expect(icerik.queryByRole('group', { name: 'Eklenebilir widget’lar' })).toBeNull();
  });

  it('bütün widget\'ları çıkaran kişiye iki biçimde de boş ekran kalmaz (T10, T19)', async () => {
    tercih = { secim: [], tuslar: null, genis: [], acik: true, surum: 3 };
    ac();
    const icerik = await masaustundeAc();
    expect(icerik.queryAllByRole('heading', { level: 3 })).toEqual([]);
    act(() => { pencere()!.boyutla(76); });
    expect(icerik.getByText('Widget’lar')).toBeTruthy();
    act(() => { pencere()!.boyutla(500); });
    fireEvent.click(icerik.getByRole('button', { name: 'Widget ekleyin' }));
    fireEvent.click(icerik.getAllByRole('button', { name: /: ekle$/ })[0]!);
    await waitFor(() => { expect(icerik.getAllByRole('heading', { level: 3 }).length).toBeGreaterThan(1); });
  });

  it('düzenleme kaydedilemezse ileti pencerenin içinde de görünür, sonraki değişiklikte kalkar (T15)', async () => {
    const asil = kaydet;
    kaydet = () => json(409, { kod: 'SURUM_CAKISMASI', mesaj: 'Kayıt değişti.' });
    ac();
    const icerik = await masaustundeAc();
    fireEvent.click(icerik.getByRole('button', { name: 'Düzenle' }));
    fireEvent.click(icerik.getAllByRole('button', { name: /çıkar/ }).at(-1)!);
    expect((await icerik.findByRole('alert')).textContent).toContain('başka bir cihazda değişti');
    kaydet = asil;
    fireEvent.click(icerik.getAllByRole('button', { name: /çıkar/ }).at(-1)!);
    await waitFor(() => { expect(icerik.queryByRole('alert')).toBeNull(); });
  });

  it('tutar, firma ve kişi adı pencerenin belgesinde hiç yoktur; sipariş kayıt no\'yla, makine kodla çıkar (T9, T21, K4)', async () => {
    ac();
    const icerik = await masaustundeAc();
    const kart = within(await icerik.findByRole('region', { name: 'Sıradaki iş' }));
    await waitFor(() => { expect(kart.queryByText(/okunuyor/)).toBeNull(); });
    for (let i = 0; i < 9 && kart.queryByText('ORN-SIP-5 onay bekliyor') === null; i += 1) fireEvent.click(kart.getByRole('button', { name: 'Sonraki iş' }));
    expect(kart.getByText('ORN-SIP-5 onay bekliyor')).toBeTruthy();
    expect(await icerik.findByRole('link', { name: 'ORN-CNC-1, Arızalı' })).toBeTruthy();
    expect(icerik.getByText('Bazı işler yalnız programda görünür.')).toBeTruthy();
    for (const gizli of [FIRMA, KISI, TUTAR, '987.654', ' TL', 'tahsilat', 'ödeme']) expect(metni(), gizli).not.toContain(gizli);
    expect(metni()).not.toContain('tahsilat');
  });

  it('küçükken sıradaki iş kaynağıyla birlikte durur: dizilimde sonda da olsa okunur (5699 T3)', async () => {
    tercih = { secim: ['istasyonlar-makine-grafik', 'siparisler-termin-grafik', 'siparisler-aylik-olcu', 'bugun-dikkat'], tuslar: null, genis: [], acik: true, surum: 1 };
    ac();
    await masaustundeAc();
    act(() => { pencere()!.boyutla(76, 240); });
    const kart = within(pencere()!.document.body).getByRole('region', { name: 'Sıradaki iş' });
    await waitFor(() => { expect(within(kart).getByRole('link').textContent).toBe('Aç'); });
    expect(pencere()!.document.querySelectorAll('.tc-wg-masa-oge')).toHaveLength(0);
    const okunan = () => istekler.filter((i) => i === '/siparisler').length;
    const once = okunan();
    const saat = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 90_000);
    await waitFor(async () => { await nabiz(); expect(okunan()).toBeGreaterThan(once); });
    saat.mockRestore();
  });

  it('çıkışta sıradaki iş pencereyle kalkar; "Bugün dikkat" yalnız kartta, düzenlerken listede durur (5699 K15, T13)', async () => {
    tercih = { secim: ['bugun-dikkat', 'istasyonlar-makine-grafik'], tuslar: null, genis: [], acik: true, surum: 1 };
    const { istemci } = ac();
    const icerik = await masaustundeAc();
    expect(icerik.getByRole('region', { name: 'Sıradaki iş' })).toBeTruthy();
    expect(icerik.queryByRole('region', { name: 'Bugün dikkat' })).toBeNull();
    fireEvent.click(icerik.getByRole('button', { name: 'Düzenle' }));
    expect(icerik.queryByRole('region', { name: 'Sıradaki iş' })).toBeNull();
    fireEvent.click(icerik.getByRole('button', { name: 'Bugün dikkat: çıkar' }));
    fireEvent.click(icerik.getByRole('button', { name: 'Düzenlemeyi bitir' }));
    await waitFor(() => { expect(icerik.queryByRole('region', { name: 'Sıradaki iş' })).toBeNull(); });
    act(() => { istemci.setQueryData(['oturum'], null); });
    await waitFor(() => { expect(pencere()).toBeNull(); });
  });

  it('alçaltılınca tek satır sayı olur, yalnız görünen kaynak okunur (T14 kuralı)', async () => {
    tercih = { secim: ['istasyonlar-makine-grafik', 'siparisler-termin-grafik', 'siparisler-aylik-olcu'], tuslar: null, genis: [], acik: true, surum: 1 };
    ac();
    await masaustundeAc();
    act(() => { pencere()!.boyutla(90); });
    const satir = pencere()!.document.querySelector('.tc-wg-masa')!;
    expect(satir.hasAttribute('data-kucuk')).toBe(true);
    expect(within(satir as HTMLElement).queryAllByRole('heading')).toEqual([]);
    expect(satir.querySelectorAll('a').length).toBe(satir.querySelectorAll('.tc-wg-masa-oge').length);
    expect(satir.querySelectorAll('.tc-wg-masa-oge').length).toBeGreaterThan(0);
    act(() => { pencere()!.boyutla(500); });
    expect(within(satir as HTMLElement).getAllByRole('heading').length).toBeGreaterThan(2);
  });

  it('yenileme durunca sayının eski olduğu ve saati yazar; pencereye basınca yenilenir ve yazı kalkar', async () => {
    ac();
    const icerik = await masaustundeAc();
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
    await masaustundeAc();
    act(() => { istemci.setQueryData(['oturum'], mudur({ islemler: [] })); });
    await waitFor(() => { expect(pencere()).toBeNull(); });
  });

  it('penceredeki basış ana pencerede sayfayı açar ve onu öne getirir (P4)', async () => {
    const one = vi.spyOn(window, 'focus').mockImplementation(() => undefined);
    ac();
    const icerik = await masaustundeAc();
    fireEvent.click(await icerik.findByRole('link', { name: /Sipariş onayı/ }));
    expect(one).toHaveBeenCalled();
    expect(screen.getByRole('status', { name: 'Adres' }).textContent).toContain('/siparisler');
    expect(istekler.filter((i) => i.includes('sec'))).toEqual([]);
  });

  it('ayar açıkken ilk olağan basışta gelir, basışın işi kaybolmaz; açıkken basış yeniden istemez (5645 T24)', async () => {
    ac();
    await hazir();
    await bekle(20);
    expect(api.istek).toBe(0);
    const is = vi.fn();
    const dugme = document.body.appendChild(document.createElement('button'));
    dugme.addEventListener('click', is);
    fireEvent.click(dugme);
    await waitFor(() => { expect(pencere()).not.toBeNull(); });
    expect(is).toHaveBeenCalledTimes(1);
    fireEvent.click(dugme);
    await bekle(20);
    expect(api.istek).toBe(1);
    dugme.remove();
  });

  it.each([
    ['pencerenin kendi düğmesiyle', () => { pencere()!.close(); }],
    ['hesap menüsünden', () => { menudenBas(); }],
  ])('%s kapatan kişiye o oturumda, yenilemeden sonra da kendiliğinden gelmez; menüden açar (5645 T24)', async (_, kapat) => {
    ac();
    await masaustundeAc();
    act(kapat);
    await bekle(350);
    expect(pencere()).toBeNull();
    expect(kapatildi()).not.toBeNull();
    fireEvent.click(document.body);
    await bekle(20);
    cleanup();
    ac();
    await hazir();
    fireEvent.click(document.body);
    await bekle(20);
    expect(api.istek).toBe(1);
    await masaustundeAc();
    expect(api.istek).toBe(2);
    expect(kapatildi()).toBeNull();
  });

  it('sayfa yenilenirken kapanan pencere kişinin kapatması sayılmaz: ilk basışta geri gelir (T8)', async () => {
    ac();
    await masaustundeAc();
    cleanup();
    await bekle(350);
    expect(kapatildi()).toBeNull();
    ac();
    await hazir();
    fireEvent.click(document.body);
    await waitFor(() => { expect(api.istek).toBe(2); });
  });

  it('penceresini başka sekme alan sekme bunu kişinin kapatması saymaz', async () => {
    ac();
    await masaustundeAc();
    localStorage.setItem(KAPATMA, JSON.stringify({ kisi: 7, sahip: 'oteki', kapatildi: null }));
    act(() => { pencere()!.close(); });
    await bekle(350);
    expect(kapatildi()).toBeNull();
  });

  it('çıkışta kapatma bilgisi silinir: yeniden girince pencere gelir', async () => {
    kapatmaKur();
    ac();
    await hazir();
    act(() => { cikisKancalariniCalistir(); });
    expect(localStorage.getItem(KAPATMA)).toBeNull();
  });

  it('basış önce kendi işini bitirir, pencere ondan sonra istenir (T18)', async () => {
    ac();
    await hazir();
    const sira: string[] = [];
    api.requestWindow.mockImplementation(() => { sira.push('pencere'); return pencereAc(); });
    const dugme = document.body.appendChild(document.createElement('button'));
    dugme.addEventListener('click', () => { sira.push('kaydet'); });
    fireEvent.click(dugme);
    await waitFor(() => { expect(sira).toEqual(['kaydet', 'pencere']); });
    dugme.remove();
  });

  it('Okut penceresini açan basış widget\'ı getirmez; ekranın son hâline bakılır (T18)', async () => {
    ac();
    await hazir();
    const dugme = document.body.appendChild(document.createElement('button'));
    dugme.addEventListener('click', () => { dugme.className = 'tc-kod-okuyucu'; });
    fireEvent.click(dugme);
    await bekle(20);
    expect(api.istek).toBe(0);
    dugme.remove();
    fireEvent.click(document.body);
    await waitFor(() => { expect(api.istek).toBe(1); });
  });

  it('ayar başka cihazda kapatılmışsa açılan pencere geri kapanır (5645 T13)', async () => {
    ac();
    await hazir();
    tercih = { ...(tercih as object), acik: false };
    fireEvent.click(document.body);
    await waitFor(() => { expect(api.istek).toBe(1); });
    await waitFor(() => { expect(pencere()).toBeNull(); });
  });

  it('ayar okunmadan gelen basış pencere istemez, denemeden sayılmaz; okununca sıradaki basış açar', async () => {
    let birak = () => {};
    const asil = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn(async (adres: string, s?: RequestInit) => {
      if (adres.endsWith('/profil/widgetlar')) await new Promise<void>((r) => { birak = r; });
      return asil(adres, s);
    }));
    ac();
    for (let i = 0; i < 4; i += 1) { fireEvent.click(document.body); await bekle(5); }
    expect(api.istek).toBe(0);
    act(() => { birak(); });
    await hazir();
    fireEvent.click(document.body);
    await waitFor(() => { expect(api.istek).toBe(1); });
  });

  it('Enter ve boşluk da ilk basıştır; öteki tuşlar değildir', async () => {
    ac();
    await hazir();
    fireEvent.keyDown(document.body, { key: 'a' });
    await bekle(20);
    expect(api.istek).toBe(0);
    fireEvent.keyDown(document.body, { key: 'Enter' });
    await waitFor(() => { expect(pencere()).not.toBeNull(); });
  });

  it('tarayıcı reddederse en çok üç basışta denenir, hata iletisi çıkmaz (T19)', async () => {
    api.reddet = true;
    ac();
    await hazir();
    for (let i = 0; i < 6; i += 1) { fireEvent.click(document.body); await bekle(5); }
    expect(api.istek).toBe(3);
    expect(screen.queryByText(/açılamadı/)).toBeNull();
  });

  it.each([
    ['ayar kapalı', () => { tercih = { ...(tercih as object), acik: false }; }, '/siparisler'],
    ['kişi yeni kapatmış', () => { kapatmaKur(); }, '/siparisler'],
    ['Üretim Terminali', () => undefined, '/uretim-terminali'],
    ['televizyon görünümü', () => { const k = document.body.appendChild(document.createElement('div')); k.className = 'tc-kabuk'; k.dataset['tamEkran'] = ''; }, '/arkon/uretim'],
    ['Okut penceresi', () => { document.body.appendChild(document.createElement('div')).className = 'tc-kod-okuyucu'; }, '/stok'],
  ])('%s: basışta pencere istenmez', async (_, kur, yol) => {
    kur();
    ac(mudur(), yol);
    await hazir();
    fireEvent.click(document.body);
    await bekle(20);
    expect(api.istek).toBe(0);
    document.querySelectorAll('.tc-kabuk, .tc-kod-okuyucu').forEach((e) => { e.remove(); });
  });

  it.each([
    ['başka kişinin kapatması', () => { kapatmaKur(8); }],
    ['12 saatten eski kapatma', () => { kapatmaKur(7, KAPATMA_SURESI_MS); }],
    ['bozuk kayıt', () => { localStorage.setItem(KAPATMA, '{'); }],
  ])('%s pencereyi durdurmaz', async (_, kur) => {
    kur();
    ac();
    await hazir();
    fireEvent.click(document.body);
    await waitFor(() => { expect(api.istek).toBe(1); });
  });

  it.each([
    ['oturum süresi dolunca', null],
    ['başka kişi girince', mudur({ id: 8 })],
  ])('%s pencere kapanır (T10, T20)', async (_, sonraki) => {
    const { istemci } = ac();
    await masaustundeAc();
    const eski = pencere()!;
    tercih = { ...(tercih as object), acik: false };
    act(() => { istemci.setQueryData(['oturum'], sonraki); });
    await waitFor(() => { expect(eski.kapandi).toBe(true); });
    // Başka kişinin kendi ayarı kapalıdır; öncekinin penceresi ona gelmez.
    fireEvent.click(document.body);
    await bekle(20);
    expect(api.istek).toBe(1);
  });

  it('operatörün penceresi terminal ekranında kendiliğinden gelmez, Alt+W ve menü açar; yalnız çalışan işleri yazar (5645 T10, T29)', async () => {
    ac(mudur({ roller: ['operator'], islemler: ['arkon.operator', 'sayfa.uretim-terminali', 'sayfa.stok'] }), '/uretim-terminali');
    await hazir();
    fireEvent.click(document.body);
    await bekle(120);
    expect(api.istek).toBe(0);
    altW();
    await waitFor(() => { expect(pencere()?.document.querySelectorAll('.tc-wg-ak-satir')).toHaveLength(1); });
    const icerik = within(pencere()!.document.body);
    // İş kartı olmayan kişide ilk satır onun yerindedir; dönülecek iş yoktur.
    expect(icerik.getByRole('region', { name: 'Seçili satır' }).textContent).toContain('12 / 50 parça');
    expect(icerik.queryByRole('button', { name: 'İşe dön' })).toBeNull();
    expect(metni()).not.toMatch(/Gizli/);
    act(() => { pencere()!.boyutla(90); });
    expect(icerik.getByRole('region', { name: 'Üretim Terminali' }).textContent).toContain('ORN-UE-1 OP 10');
    expect(icerik.getByRole('link', { name: 'Aç: ORN-UE-1 OP 10' }).getAttribute('href')).toBe('/uretim-terminali');
    menudenBas();
    await waitFor(() => { expect(pencere()).toBeNull(); });
    menudenBas();
    await waitFor(() => { expect(pencere()).not.toBeNull(); });
  });

  describe('canlı akış (5699 D2)', () => {
    const AMIR = [...MUDUR, 'arkon.amir', 'plan.oku'] as Kullanici['islemler'];
    // Akış sunucunun anından sayar, bilgisayarın saatinden değil.
    const AN = '2026-03-04T07:00:00.000Z';
    const BOLUM = 'tmi-widget-bolum-7';
    const panoIsi = (id: number) => ({ isEmriId: id, emirId: id, emirNo: `ORN-UE-${String(id)}`, opNo: 10, opAd: '', parcaNo: null, parcaAd: `${KISI} parçası`, makineler: [1], kisiler: [{ id: 1, ad: KISI }], durum: 'calisiyor', bekleme: null, baslar: null, biter: null, gecikecek: false, adet: 50, biten: 10 * id });
    const pano = (id: number) => ({
      an: AN, isler: [panoIsi(id)], makineler: [{ id: 1, kod: 'ORN-CNC-1', ad: `${KISI} tezgâhı`, isler: [id] }, { id: 2, kod: 'ORN-CNC-2', ad: KISI, isler: [] }],
      makine: { durumlar: [{ makineId: 1, durum: 'calisiyor', isEmriId: id, neden: null, beri: '2026-03-04T05:00:00.000Z', planliDurus: null }, { makineId: 2, durum: 'durakli', isEmriId: null, neden: `${KISI} molada`, beri: null, planliDurus: null }] },
    });
    const PLAN = {
      simdi: AN, kaynaklar: [{ tur: 'makine', id: 1, kod: 'ORN-CNC-9', ad: KISI, istasyon: null }], emirler: [], yerlesmemis: [], istasyonYuku: [], gostergeler: { geciken: 0 },
      yerlesimler: [{ uretimEmriId: 5, emirNo: 'ORN-UE-5', durum: 'planli', kaynak: { tur: 'makine', id: 1 }, baslangic: AN, bitis: '2026-03-04T08:00:00.000Z' }],
    };
    let ver: Record<string, () => Promise<Response>>;
    beforeEach(() => {
      ver = { '/arkon/uretim-panosu': async () => json(200, pano(1)), '/plan': async () => json(200, PLAN) };
      const asil = globalThis.fetch;
      vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
        const yol = adres.replace('/api', '');
        if (ver[yol] === undefined) return asil(adres, secenek);
        istekler.push(yol);
        return ver[yol]();
      }));
    });
    const satirlar = () => [...pencere()!.document.querySelectorAll('.tc-wg-ak-satir b')].map((b) => b.textContent);
    const bolum = (icerik: ReturnType<typeof within>, ad: string) => { fireEvent.click(icerik.getByRole('button', { name: ad })); };
    const kez = (yol: string) => istekler.filter((i) => i === yol).length;

    it('basılan satır karta geçer, İşe dön geri getirir ve odak satırda kalır; işi bitince kart kendiliğinden döner (K25, K26)', async () => {
      ac(mudur({ islemler: AMIR }));
      const icerik = await masaustundeAc();
      await waitFor(() => { expect(satirlar()).toEqual(['ORN-CNC-2', 'ORN-CNC-1']); });
      // Süre sunucunun anından: bilgisayarın saati aylarca ileride olsa da iki saattir.
      expect(icerik.getByRole('button', { name: /^ORN-CNC-1/ }).textContent).toContain('Çalışıyor, 2 sa');
      expect(icerik.getByRole('region', { name: 'Sıradaki iş' })).toBeTruthy();
      fireEvent.click(icerik.getByRole('button', { name: /^ORN-CNC-1/ }));
      expect(icerik.queryByRole('region', { name: 'Sıradaki iş' })).toBeNull();
      expect(within(icerik.getByRole('region', { name: 'Seçili satır' })).getByRole('heading').textContent).toBe('ORN-UE-1 OP 10');
      fireEvent.click(icerik.getByRole('button', { name: 'İşe dön' }));
      expect(icerik.getByRole('region', { name: 'Sıradaki iş' })).toBeTruthy();
      expect(pencere()!.document.activeElement?.textContent).toContain('ORN-CNC-1');
      fireEvent.click(icerik.getByRole('button', { name: /^ORN-CNC-1/ }));
      ver['/arkon/uretim-panosu'] = async () => json(200, pano(2));
      const saat = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 90_000);
      await waitFor(async () => { await nabiz(); expect(icerik.getByRole('region', { name: 'Sıradaki iş' })).toBeTruthy(); });
      saat.mockRestore();
      expect(metni()).not.toMatch(/Gizli/);
    });

    it('yalnız açık bölüm okunur; yetkisi olmayan bölümün simgesi yoktur (K24, K27, T20)', async () => {
      tercih = { secim: ['bugun-dikkat', 'istasyonlar-makine-grafik', 'plan-doluluk-olcu'], tuslar: null, genis: [], acik: true, surum: 1 };
      ac(mudur({ islemler: AMIR }));
      const icerik = await masaustundeAc();
      await waitFor(() => { expect(satirlar()).toHaveLength(2); });
      expect(within(icerik.getByRole('group', { name: 'Bölümler' })).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(['Üretim', 'Planlama', 'Sayılarım']);
      await nabiz();
      expect([kez('/plan'), kez('/makine-canli-durumlari')]).toEqual([0, 0]);
      bolum(icerik, 'Planlama');
      await waitFor(() => { expect(satirlar()).toEqual(['ORN-CNC-9']); });
      const once = kez('/arkon/uretim-panosu');
      const saat = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 90_000);
      await nabiz();
      // Planın hesabı ağırdır: bir buçuk dakikada yeniden okunmaz, seyrek aralık dolunca okunur.
      expect([kez('/arkon/uretim-panosu'), kez('/makine-canli-durumlari'), kez('/plan')]).toEqual([once, 0, 1]);
      saat.mockReturnValue(Date.now() + 10 * 60_000);
      await waitFor(async () => { await nabiz(); expect(kez('/plan')).toBe(2); });
      saat.mockRestore();
      bolum(icerik, 'Sayılarım');
      await waitFor(() => { expect(kez('/makine-canli-durumlari')).toBeGreaterThan(0); });
      expect(icerik.getByRole('button', { name: 'Düzenle' })).toBeTruthy();
    });

    it('küçük hâlde iş kartı varken açık bölüm okunmaz (K27)', async () => {
      localStorage.setItem(BOLUM, 'planlama');
      ac(mudur({ islemler: AMIR }));
      const icerik = await masaustundeAc();
      await waitFor(() => { expect(satirlar()).toEqual(['ORN-CNC-9']); });
      fireEvent.click(icerik.getByRole('button', { name: 'Küçült' }));
      await waitFor(() => { expect(pencere()!.document.querySelector('[data-kucuk]')).toBeTruthy(); });
      const saat = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 15 * 60_000);
      const once = istekler.length;
      await waitFor(async () => { await nabiz(); expect(istekler.length).toBeGreaterThan(once); });
      await nabiz();
      saat.mockRestore();
      expect(kez('/plan')).toBe(1);
    });

    it('geç gelen eski bölümün cevabı açık bölümün üstüne yazılmaz (T15)', async () => {
      let birak = () => { /* beklemede */ };
      const kapi = new Promise<void>((r) => { birak = r; });
      ver['/plan'] = async () => { await kapi; return json(200, PLAN); };
      ac(mudur({ islemler: AMIR }));
      const icerik = await masaustundeAc();
      await waitFor(() => { expect(satirlar()).toHaveLength(2); });
      bolum(icerik, 'Planlama');
      expect(icerik.getByRole('region', { name: 'Planlama' }).textContent).toContain('Okunuyor…');
      await waitFor(() => { expect(kez('/plan')).toBe(1); });
      bolum(icerik, 'Üretim');
      birak();
      await bekle(60);
      expect(satirlar()).toEqual(['ORN-CNC-2', 'ORN-CNC-1']);
      bolum(icerik, 'Planlama');
      await waitFor(() => { expect(satirlar()).toEqual(['ORN-CNC-9']); });
    });

    it('son bölüm hatırlanır; yetkisi kalkınca görebildiği ilk bölüm açılır, hiç yoksa sayılar gelir (T16)', async () => {
      localStorage.setItem(BOLUM, 'planlama');
      const { istemci } = ac(mudur({ islemler: AMIR }));
      const icerik = await masaustundeAc();
      await waitFor(() => { expect(satirlar()).toEqual(['ORN-CNC-9']); });
      act(() => { istemci.setQueryData(['oturum'], mudur({ islemler: [...MUDUR, 'arkon.amir'] as Kullanici['islemler'] })); });
      await waitFor(() => { expect(satirlar()).toEqual(['ORN-CNC-2', 'ORN-CNC-1']); });
      act(() => { istemci.setQueryData(['oturum'], mudur()); });
      await waitFor(() => { expect(icerik.queryByRole('group', { name: 'Bölümler' })).toBeNull(); });
      expect(icerik.getByRole('button', { name: 'Düzenle' })).toBeTruthy();
    });

    it('okunamayan bölüm bunu yazar; sonradan düşen okumada son satırlar saatiyle durur', async () => {
      ver['/arkon/uretim-panosu'] = async () => json(500, { kod: 'IC_HATA', mesaj: 'Hata' });
      ac(mudur({ islemler: AMIR }));
      const icerik = await masaustundeAc();
      await icerik.findByText(/^Alınamadı\. Bağlantı gelince/);
      bolum(icerik, 'Planlama');
      await waitFor(() => { expect(satirlar()).toEqual(['ORN-CNC-9']); });
      ver['/plan'] = async () => json(500, { kod: 'IC_HATA', mesaj: 'Hata' });
      const saat = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 6 * 60_000);
      await waitFor(async () => { await nabiz(); expect(icerik.getByText(/^Yenilenemedi, son değer/)).toBeTruthy(); });
      saat.mockRestore();
      expect(satirlar()).toEqual(['ORN-CNC-9']);
    });
  });

  it('terminal penceresi bir saat dokunulmayınca durduğu saati yazar, dokununca yenilenir (5645 T30)', async () => {
    ac(mudur({ roller: ['operator'], islemler: ['arkon.operator', 'sayfa.uretim-terminali'] }));
    const icerik = await masaustundeAc();
    await icerik.findByText('12 / 50');
    const simdi = Date.now();
    const saat = vi.spyOn(Date, 'now').mockReturnValue(simdi + 61 * 60_000);
    const once = istekler.length;
    await nabiz();
    expect(istekler.length).toBe(once);
    expect(icerik.getByText(/^Son yenileme \d\d:\d\d\. Yenilemek için basın\.$/)).toBeTruthy();
    fireEvent.pointerDown(pencere()!.document.body);
    await waitFor(async () => { await nabiz(); expect(icerik.queryByText(/Son yenileme/)).toBeNull(); });
    expect(istekler.filter((i) => i === '/arkon/islerim').length).toBeGreaterThan(1);
    saat.mockRestore();
  });

  it('pencere Ana sayfada da açık kalır', async () => {
    ac(mudur(), '/');
    await hazir();
    fireEvent.click(document.body);
    await waitFor(() => { expect(pencere()?.document.querySelector('.tc-wg-masa')).toBeTruthy(); });
    expect(screen.queryByRole('region', { name: /^Widget/ })).toBeNull();
  });

  it('tarayıcı desteklemiyorsa sayfa içi panel kalır', async () => {
    vi.stubGlobal('documentPictureInPicture', undefined);
    ac();
    fireEvent.click(await screen.findByRole('button', { name: /Widget panelini aç/ }));
    await screen.findByRole('region', { name: 'Widget paneli' });
    expect(screen.queryByRole('button', { name: 'Masaüstüne al' })).toBeNull();
  });
});

describe('Profilim kartı (5645)', () => {
  const anahtar = () => screen.findByRole('switch', { name: 'Masaüstü widget’ı' });

  it('kapalı gelir; açan basış aynı anda pencereyi de getirir, seçim değişmeden yazılır; kapatınca pencere kapanır (T1, T3)', async () => {
    tercih = { secim: ['istasyonlar-makine-grafik'], tuslar: null, genis: [], acik: false, surum: 4 };
    const yazilan: Record<string, unknown>[] = [];
    const asil = kaydet;
    kaydet = (g) => { yazilan.push(g); tercih = { ...g, surum: Number(g['surum']) + 1 }; return asil(g); };
    ac(mudur(), '/profil');
    const dugme = await anahtar();
    expect(dugme.getAttribute('aria-checked')).toBe('false');
    expect(screen.queryByRole('group', { name: 'Gösterilecekler' })).toBeNull();
    fireEvent.click(document.body);
    await bekle(20);
    expect(istekler.filter((i) => i !== '/profil/widgetlar' && i !== '/kapali-sayfalar')).toEqual([]);
    fireEvent.click(dugme);
    await waitFor(() => { expect(pencere()?.document.querySelector('.tc-wg-masa')).toBeTruthy(); });
    expect(api.istek).toBe(1);
    expect(yazilan).toEqual([{ secim: ['istasyonlar-makine-grafik'], tuslar: null, genis: [], acik: true, surum: 4 }]);
    fireEvent.click(await anahtar());
    await waitFor(() => { expect(pencere()).toBeNull(); });
    await waitFor(() => { expect(yazilan.at(-1)).toEqual({ secim: ['istasyonlar-makine-grafik'], tuslar: null, genis: [], acik: false, surum: 5 }); });
    // Yeniden açan kişiyi önceki kapatması durdurmaz.
    fireEvent.click(await anahtar());
    await waitFor(() => { expect(pencere()).not.toBeNull(); });
  });

  describe('cam görünümü', () => {
    const CAM = 'tmi-widget-cam-7';
    const kayit = () => JSON.parse(localStorage.getItem(CAM) ?? 'null') as { saydam: number; resim: { adres: string } | null } | null;
    const zemin = () => pencere()!.document.querySelector<HTMLElement>('.tc-wg-ms-cam')!;
    const sec = async (dosya: File) => { fireEvent.change(await screen.findByLabelText('Masaüstü resmi'), { target: { files: [dosya] } }); };
    const RESIM = new File(['x'], 'masaustu.png', { type: 'image/png' });
    beforeEach(() => {
      tercih = { secim: ['istasyonlar-makine-grafik'], tuslar: null, genis: [], acik: true, surum: 1 };
      vi.stubGlobal('createImageBitmap', vi.fn(async (d: Blob) => { if (d.size === 0) throw new DOMException('açılamadı', 'InvalidStateError'); return { width: 1920, height: 1080, close: () => undefined }; }));
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: () => undefined } as unknown as GPUCanvasContext);
      vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/jpeg;base64,AAAA');
    });

    it('seçilen resim küçültülüp bu bilgisayarda kalır, pencerenin zemini olur; kaldırınca kalkar (5699 K10, T9)', async () => {
      ac(mudur(), '/profil');
      await masaustundeAc();
      const once = istekler.length;
      expect(zemin().style.backgroundImage).toBe('');
      await sec(RESIM);
      await waitFor(() => { expect(zemin().style.backgroundImage).toContain('data:image/jpeg;base64,'); });
      expect(vi.mocked(createImageBitmap).mock.calls[0]?.[1]).toEqual({ imageOrientation: 'from-image' });
      fireEvent.change(screen.getByRole('slider', { name: /Saydamlık/ }), { target: { value: '30' } });
      expect(zemin().style.getPropertyValue('--tc-wg-ms-saydam')).toBe('0.3');
      expect(kayit()).toMatchObject({ saydam: 30 });
      expect(istekler.slice(once).filter((i) => !(i in CEVAPLAR))).toEqual([]);
      fireEvent.click(screen.getByRole('button', { name: 'Resmi kaldır' }));
      expect(zemin().style.backgroundImage).toBe('');
      expect(kayit()).toMatchObject({ saydam: 30, resim: null });
    });

    it('SVG, bozuk ve çok büyük dosya nedeni yazılarak reddedilir, eski resim kalır (5699 K10, T9)', async () => {
      ac(mudur(), '/profil');
      await sec(RESIM);
      await waitFor(() => { expect(kayit()?.resim).toBeTruthy(); });
      const buyuk = new File(['x'], 'b.png', { type: 'image/png' });
      Object.defineProperty(buyuk, 'size', { value: 31 * 1024 * 1024 });
      for (const [dosya, neden] of [[new File(['<svg/>'], 'a.svg', { type: 'image/svg+xml' }), /Yalnız PNG/], [new File([], 'a.png', { type: 'image/png' }), /bozuk olabilir/], [buyuk, /30 MB/]] as const) {
        await sec(dosya);
        await waitFor(() => { expect(screen.getByRole('alert').textContent).toMatch(neden); });
        expect(kayit()?.resim).toBeTruthy();
      }
    });

    it('resim depoyu dolduruyorsa saklanmaz, öteki tercihler yazılabilir kalır (5699 T8)', async () => {
      ac(mudur(), '/profil');
      await screen.findByLabelText('Masaüstü resmi');
      const asil = Storage.prototype.setItem;
      const dolu = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, a, d) {
        if ((localStorage.getItem(CAM)?.length ?? 0) > 60 && a !== CAM) throw new DOMException('dolu', 'QuotaExceededError');
        asil.call(this, a, d);
      });
      await sec(RESIM);
      expect((await screen.findByRole('alert')).textContent).toMatch(/saklanamadı/);
      expect(kayit()?.resim ?? null).toBeNull();
      localStorage.setItem('oteki', '1');
      expect(localStorage.getItem('oteki')).toBe('1');
      dolu.mockRestore();
    });

    it('pencere dururken zemin yeniden çizilmez, taşınınca kayar (5699 K11, T14)', async () => {
      ac(mudur(), '/profil');
      await masaustundeAc();
      const p = pencere()!;
      Object.defineProperty(p, 'screen', { value: { width: 1920, height: 1080, availLeft: 0, availTop: 0 }, configurable: true });
      Object.assign(p, { screenX: 0, screenY: 0 });
      let kareler: FrameRequestCallback[] = [];
      p.requestAnimationFrame = (is) => { kareler.push(is); return kareler.length; };
      const kareVur = () => { const l = kareler; kareler = []; l.forEach((k) => { k(0); }); };
      await sec(RESIM);
      await waitFor(() => { expect(zemin().style.backgroundPosition).not.toBe(''); });
      const ilk = zemin().style.backgroundPosition;
      await nabiz();
      expect(kareler).toHaveLength(0);
      Object.assign(p, { screenX: 300 });
      await nabiz();
      expect(zemin().style.backgroundPosition).not.toBe(ilk);
      for (let i = 0; i < 40; i += 1) kareVur();
      expect(kareler).toHaveLength(0);
    });

    it('başkasının resmi ve saydamlığı gelmez (5699 K6)', async () => {
      localStorage.setItem('tmi-widget-cam-8', JSON.stringify({ saydam: 10, resim: { adres: 'data:image/jpeg;base64,AAAA', en: 4, boy: 3 } }));
      ac(mudur(), '/profil');
      await masaustundeAc();
      expect(zemin().style.backgroundImage).toBe('');
      expect(zemin().style.getPropertyValue('--tc-wg-ms-saydam')).toBe('0.7');
    });
  });

  it('gösterilecekler kartta seçilir, pencere aynı anda değişir; tek kayıt sırası sürümü ezmez', async () => {
    tercih = { secim: ['istasyonlar-makine-grafik'], tuslar: null, genis: [], acik: true, surum: 1 };
    const surumler: unknown[] = [];
    const asil = kaydet;
    kaydet = (g) => { surumler.push(g['surum']); tercih = { ...g, surum: Number(g['surum']) + 1 }; return asil(g); };
    ac(mudur(), '/profil');
    const icerik = await masaustundeAc();
    const kutular = within(await screen.findByRole('group', { name: 'Gösterilecekler' }));
    expect((kutular.getByRole('checkbox', { name: 'Makineler' }) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(kutular.getByRole('checkbox', { name: 'Terminler' }));
    await icerik.findByRole('heading', { name: 'Terminler' });
    fireEvent.click(icerik.getByRole('button', { name: 'Düzenle' }));
    fireEvent.click(icerik.getByRole('button', { name: 'Makineler: çıkar' }));
    await waitFor(() => { expect(surumler).toHaveLength(2); });
    expect(surumler).toEqual([1, 2]);
    await waitFor(() => { expect((kutular.getByRole('checkbox', { name: 'Makineler' }) as HTMLInputElement).checked).toBe(false); });
    expect(tercih).toMatchObject({ secim: ['siparisler-termin-grafik'], acik: true });
  });

  it('pencereyi kapatmış kişi ayarı kapatıp yeniden açınca pencere gelir (T24)', async () => {
    const asil = kaydet;
    kaydet = (g) => { tercih = { ...g, surum: Number(g['surum']) + 1 }; return asil(g); };
    tercih = { secim: null, tuslar: null, genis: [], acik: false, surum: 1 };
    ac(mudur(), '/profil');
    fireEvent.click(await anahtar());
    await waitFor(() => { expect(pencere()).not.toBeNull(); });
    act(() => { pencere()!.close(); });
    await waitFor(() => { expect(kapatildi()).not.toBeNull(); });
    fireEvent.click(await anahtar());
    await waitFor(() => { expect(tercih).toMatchObject({ acik: false }); });
    fireEvent.click(await anahtar());
    await waitFor(() => { expect(pencere()).not.toBeNull(); });
  });

  it('pencereyi desteklemeyen tarayıcıda ayarı açan basış sayfadaki paneli gösterir', async () => {
    const asil = kaydet;
    kaydet = (g) => { tercih = { ...g, surum: Number(g['surum']) + 1 }; return asil(g); };
    tercih = { secim: null, tuslar: null, genis: [], acik: false, surum: 1 };
    vi.stubGlobal('documentPictureInPicture', undefined);
    ac(mudur(), '/profil');
    fireEvent.click(await screen.findByRole('switch'));
    expect(await screen.findByRole('region', { name: 'Widget paneli' })).toBeTruthy();
  });

  it('menüdeki madde karta götürür, anahtar odaktadır', async () => {
    Element.prototype.scrollIntoView = vi.fn();
    ac(mudur(), '/profil#widget-ayari');
    const dugme = await anahtar();
    await waitFor(() => { expect(document.activeElement).toBe(dugme); });
  });

  it('ayar okunamazsa kart hatayı yazar, kapalı diye göstermez', async () => {
    const asil = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn((adres: string, s?: RequestInit) => (adres.endsWith('/profil/widgetlar') ? Promise.resolve(json(500, { kod: 'IC_HATA', mesaj: 'Sunucu hatası.' })) : asil(adres, s))));
    ac(mudur(), '/profil');
    expect(await screen.findByRole('button', { name: /Yeniden dene|Yenile/ })).toBeTruthy();
    expect(screen.queryByRole('switch')).toBeNull();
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

  it('pencere başka sekmede açıkken buradaki basış onu elinden almaz; o sekme kapanınca buraya gelir', async () => {
    const oteki = new Kanal('tmi-widget-masaustu');
    oteki.onmessage = (o) => { if (o.data === 'sor') oteki.postMessage('var'); };
    ac();
    await hazir();
    for (let i = 0; i < 4; i += 1) { fireEvent.click(document.body); await bekle(20); }
    expect(api.istek).toBe(0);
    oteki.close();
    fireEvent.click(document.body);
    await waitFor(() => { expect(api.istek).toBe(1); });
  });

  it('pencere başka sekmeye geçince buradaki kapanır, kişi kapattı sayılmaz (T14)', async () => {
    const oteki = new Kanal('tmi-widget-masaustu');
    const gelen: unknown[] = [];
    oteki.onmessage = (o) => { gelen.push(o.data); };
    ac();
    await masaustundeAc();
    await waitFor(() => { expect(gelen).toContain('gecti'); });
    // Kendi duyurusu kendi penceresini kapatmaz.
    await bekle(20);
    expect(pencere()).not.toBeNull();
    act(() => { oteki.postMessage('gecti'); });
    await waitFor(() => { expect(pencere()).toBeNull(); });
    await bekle(400);
    expect(kapatildi()).toBeNull();
  });

  it('ayar öteki sekmede kapatılınca buradaki pencere de kapanır (5645 T3)', async () => {
    const oteki = new Kanal('tmi-widget-masaustu');
    const gelen: unknown[] = [];
    oteki.onmessage = (o) => { gelen.push(o.data); };
    ac();
    await masaustundeAc();
    tercih = { ...(tercih as object), acik: false };
    act(() => { oteki.postMessage('ayar'); });
    await waitFor(() => { expect(pencere()).toBeNull(); });
    expect(kapatildi()).toBeNull();
    expect(gelen).not.toContain('ayar');
  });

  it('ayar burada değişince öteki sekmelere duyurulur (5645 T3)', async () => {
    const oteki = new Kanal('tmi-widget-masaustu');
    const gelen: unknown[] = [];
    oteki.onmessage = (o) => { gelen.push(o.data); };
    ac(mudur(), '/profil');
    fireEvent.click(await screen.findByRole('switch', { name: 'Masaüstü widget’ı' }));
    await waitFor(() => { expect(gelen).toContain('ayar'); });
  });

  it('başka sekmeden çıkılınca pencere kapanır; bu sekmeden çıkış ötekilere duyurulur (T20)', async () => {
    const oteki = new Kanal('tmi-widget-masaustu');
    const gelen: unknown[] = [];
    oteki.onmessage = (o) => { gelen.push(o.data); };
    ac();
    await masaustundeAc();
    act(() => { cikisKancalariniCalistir(); });
    await bekle(5);
    expect(gelen).toContain('cikis');
    // Çıkışın yapıldığı sekmede de pencere hemen kapanır.
    await waitFor(() => { expect(pencere()).toBeNull(); });
    await masaustundeAc();
    act(() => { oteki.postMessage('cikis'); });
    await waitFor(() => { expect(pencere()).toBeNull(); });
  });
});
