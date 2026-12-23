import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type {
  CizimSeciciCevabi, Toplanti, ToplantiCizimi, ToplantiCizimleriCevabi, ToplantiIsaretiKaydi, ToplantiIsaretleriCevabi, ToplantiRaptiye3B,
} from '#paylasilan/sozlesme/toplantilar.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';

// Saat sabit (4155): tarih, "bugün" ve "x dakika önce" beklentileri gece yarısı, ay ya da yıl başında kaymaz. Yalnız Date sahtedir.
const SABIT_AN = Date.parse('2026-03-04T10:00:00+03:00');
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(SABIT_AN); });
afterEach(() => { vi.useRealTimers(); });

// 4129-2: toplantıya bağlı çizimler (yerleşim D). Dosyalar ve ağır kitaplıklar sahte: ekran yalnız hangi dosyayı hangi panelde açtığını gösterir.
const izler = vi.hoisted(() => ({
  okunan: [] as string[], model: [] as string[], sahne: null as Record<string, unknown> | null, yuklenen: [] as number[], kopyaModeli: [] as unknown[],
}));
vi.mock('../../ortak/veri/dosya-aktarimi.ts', () => ({
  ikiliOku: async (yol: string) => { izler.okunan.push(yol); return new Uint8Array([1]); },
  dosyaYukle: async (veri: Uint8Array) => { izler.yuklenen.push(veri.length); return 'a'.repeat(64); },
}));
// 4129-5: kopya üretimi sahte; ekran yalnız neyi hangi sırayla gönderdiğini gösterir (PDF içeriği kopya-pdf.test.ts'te).
vi.mock('./kopya-pdf.ts', () => ({
  notListesiModeli: (...a: unknown[]) => { izler.kopyaModeli.push(a); return { baslik: 'x', bolumler: [] }; },
  isaretliPdf: async () => new Uint8Array([1, 2, 3]),
}));
vi.mock('../../ortak/pdf/index.ts', () => ({ belgePdf: async () => new Uint8Array([9]) }));
vi.mock('../../ortak/cizim/pdf.ts', () => ({
  // Sayfa 640 nokta, tuval 320 piksel: ölçek 0,5; işaret sayfa noktasında saklanır (ekran pikselinin iki katı).
  pdfAc: async () => ({ numPages: 2, getPage: async () => ({ getViewport: () => ({ width: 640 }) }) }),
  pdfGoruntu: async () => ({ width: 320, height: 200, data: new Uint8ClampedArray(320 * 200 * 4) }),
}));
// Model kutusu 0..100 mm; 3B sahnenin aldığı özellikler (raptiyeler, raptiye koyma, kamera) izlenir.
vi.mock('../../ortak/cizim/model.ts', () => ({
  modelIsle: async (_d: unknown, _b: unknown, ad: string) => { izler.model.push(ad); return { V: { bbox: { mn: [0, 0, 0], mx: [100, 100, 100] } }, fa: 2 }; },
}));
vi.mock('../../ortak/cizim/Model3B.tsx', () => ({ Model3B: (o: Record<string, unknown>) => { izler.sahne = o; return <div role="img" aria-label="3B model sahnesi" />; } }));
// Tuval çizimi sahte: her çağrı boş işlevdir. İşaretçi konumu tuvalin kendi piksel ölçüsüyle okunur.
const sahteBaglam = new Proxy({}, { get: (_h, ad) => (ad === 'canvas' ? { width: 320, height: 200 } : () => undefined) });
HTMLCanvasElement.prototype.getContext = (() => sahteBaglam) as never;
// jsdom'da PointerEvent yok; fireEvent.pointer* konum taşısın diye MouseEvent üstüne kurulur.
if (typeof globalThis.PointerEvent === 'undefined') {
  class SahteIsaretci extends MouseEvent { readonly pointerId: number; constructor(tur: string, o: PointerEventInit = {}) { super(tur, o); this.pointerId = o.pointerId ?? 0; } }
  Object.defineProperty(window, 'PointerEvent', { value: SahteIsaretci, configurable: true });
}
HTMLCanvasElement.prototype.getBoundingClientRect = function (this: HTMLCanvasElement) { return { left: 0, top: 0, width: this.width, height: this.height } as DOMRect; };

const { ToplantiGorunumu } = await import('./ToplantiAyrinti.tsx');

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const SAAT = 3_600_000;
const toplanti = (t: Partial<Toplanti> = {}): Toplanti => ({
  gundemMaddeleri: [{ sira: 1, metin: 'ORN-Flanş toleransı', rfqMadde: null, rfq: null, yazabilir: false }],
  id: 7, baslik: 'ORN-Teknik gözden geçirme', tur: 'uretim', sablon: null, baslangic: new Date(Date.now() + SAAT).toISOString(), bitis: new Date(Date.now() + 2 * SAAT).toISOString(),
  yer: null, durum: 'planlandi', iptalNedeni: null, duzenleyen: { id: 1, ad: 'ORN-Düzenleyen' }, konuTuru: 'serbest', konu: null, ilgililer: [],
  katilimcilar: [], gundem: ['ORN-Flanş toleransı'], kararlar: [], notlar: [], aksiyonlar: [], izinler: { yaz: true, gorevAc: false }, surum: 1, ...t,
});
const cizim = (c: Partial<ToplantiCizimi>): ToplantiCizimi => ({
  id: 1, gundemSira: null, belgeId: 10, revizyonId: 100, ad: 'ORN-PRC-1042', revKodu: 'C', dosyaTuru: 'pdf', ekleyen: { id: 1, ad: 'ORN-Düzenleyen' },
  eklendi: '2026-12-02T06:30:00Z', yeniRevKodu: null, kopya: null, ...c,
});
const liste = (cizimler: ToplantiCizimi[], ek = true, kopyaYaz = false, kopyaKendiliginden = true): ToplantiCizimleriCevabi =>
  ({ durum: 'tamam', cizimler, izinler: { ekle: ek, kopyaYaz }, kopyaKendiliginden });

const ISLEMLER = ['sayfa.toplantilar', 'toplantilar.yaz', 'sayfa.cizimler'];
const isaretKaydi = (i: Partial<ToplantiIsaretiKaydi>): ToplantiIsaretiKaydi => ({
  id: 1, cizimId: 1, sayfa: 1, isaret: { tur: 'raptiye', x: 40, y: 60, renk: 'stop' }, not: 'ORN-Pah ölçüsü 0,5 yerine 1 mm olacak',
  yazan: { id: 1, ad: 'ORN-Düzenleyen' }, yazildi: '2026-12-02T06:40:00Z', surum: 1, degistirebilir: true, ...i,
});
const isaretListesi = (isaretler: ToplantiIsaretiKaydi[], yaz = true, raptiyeler3B: ToplantiRaptiye3B[] = []): ToplantiIsaretleriCevabi => ({
  durum: 'tamam', isaretler, raptiyeler3B, izinler: { yaz },
});
const UC = { nokta: [10, 5, 2], normal: [0, 0, 1], kamera: { konum: [80, 60, 90], hedef: [10, 5, 0] } } as ToplantiRaptiye3B['ucBoyut'];
const raptiye3B = (r: Partial<ToplantiRaptiye3B>): ToplantiRaptiye3B => ({
  id: 21, cizimId: 6, ucBoyut: UC, not: 'ORN-Ø8 delik derinliği 25 olsun', yazan: { id: 1, ad: 'ORN-Düzenleyen' }, yazildi: '2026-12-02T06:45:00Z',
  surum: 1, degistirebilir: true, ...r,
});

function ac(
  t: Toplanti, cizimCevabi: ToplantiCizimleriCevabi, secici?: CizimSeciciCevabi, isaretCevabi: ToplantiIsaretleriCevabi = isaretListesi([], false), islemler: string[] = ISLEMLER,
) {
  const gonderilen: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, init?: RequestInit) => {
    const u = new URL(adres, 'http://yerel'), yol = u.pathname.replace('/api', '');
    if (init?.method === 'POST') { gonderilen.push(`${yol} ${String(init.body)}`); return json(200, yol.includes('/isaretler') ? isaretCevabi : cizimCevabi); }
    if (yol === '/oturum') return json(200, { kullanici: { id: 1, ad: 'ORN-Düzenleyen', islemler } });
    if (yol.endsWith('/isaretler')) return json(200, isaretCevabi);
    if (yol.endsWith('/cizim-secici')) return json(200, secici ?? { oneriler: [], bulunanlar: [] });
    if (yol.endsWith('/cizimler')) return json(200, cizimCevabi);
    return json(200, { toplantilar: [], izinler: { yaz: true, eposta: false } });
  }));
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter><ToplantiGorunumu t={t} eposta={false} /></MemoryRouter></BildirimSaglayici></QueryClientProvider>);
  return gonderilen;
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); izler.okunan.length = 0; izler.model.length = 0; izler.sahne = null; izler.yuklenen.length = 0; izler.kopyaModeli.length = 0; });

describe('Toplantı çizimleri (4129-2)', () => {
  it('teknik resim ve 3B model yan yana açılır; dosya bağlanan revizyonun Çizim Merkezi ucundan okunur', async () => {
    ac(toplanti(), liste([cizim({ id: 1, gundemSira: 1 }), cizim({ id: 2, belgeId: 11, revizyonId: 110, ad: 'ORN-PRC-1042 model', dosyaTuru: 'step' })]));
    expect(await screen.findByRole('region', { name: 'Teknik resim' })).toBeTruthy();
    expect(screen.getByRole('region', { name: '3B model' })).toBeTruthy();
    expect(document.querySelector('.tc-top-cizim-yan')).not.toBeNull();
    await screen.findByRole('img', { name: '3B model sahnesi' });
    expect(izler.okunan.sort()).toEqual(['/cizimler/10/revizyonlar/100/dosya', '/cizimler/11/revizyonlar/110/dosya']);
    expect(izler.model).toEqual(['model.step']);
    // Madde adı ve revizyon çipte yazar.
    expect(screen.getByRole('button', { name: /ORN-PRC-1042 · Rev C · 1\. ORN-Flanş toleransı/ })).toBeTruthy();
  });

  it('tek türde çizim varsa tek panel; ikinci PDF seçilince o açılır; yeni revizyon rozeti görünür', async () => {
    ac(toplanti(), liste([cizim({ id: 1 }), cizim({ id: 3, belgeId: 12, revizyonId: 120, ad: 'ORN-PRC-2001', revKodu: 'A', yeniRevKodu: 'B' })]));
    await screen.findByRole('region', { name: 'Teknik resim' });
    expect(screen.queryByRole('region', { name: '3B model' })).toBeNull();
    expect(document.querySelector('.tc-top-cizim-tek')).not.toBeNull();
    expect(screen.getByText('Yeni: Rev B')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^ORN-PRC-2001 ·/ }));
    await waitFor(() => { expect(izler.okunan).toContain('/cizimler/12/revizyonlar/120/dosya'); });
    expect(screen.getByRole('button', { name: /^ORN-PRC-2001 ·/ }).getAttribute('aria-pressed')).toBe('true');
  });

  it('çizim işlemi olmayana yetkisiz cümlesi; "Çizim ekle" ve kaldırma yalnız sunucu izniyle', async () => {
    // Çizim Merkezi okuma işlemi yoksa çizim ucuna istek gitmez (uç işlem ister), cümle gösterilir.
    ac(toplanti(), liste([cizim({ id: 1 })]), undefined, undefined, ['sayfa.toplantilar', 'toplantilar.yaz']);
    expect(await screen.findByText(/Çizim Merkezi okuma yetkisi gerekir/)).toBeTruthy();
    await new Promise((r) => setTimeout(r, 50));
    expect(vi.mocked(fetch).mock.calls.some(([a]) => String(a).includes('/cizimler'))).toBe(false);
    expect(screen.queryByRole('button', { name: 'Çizim ekle' })).toBeNull();
    cleanup();
    ac(toplanti(), { durum: 'yetkisiz', cizimler: [], izinler: { ekle: false, kopyaYaz: false }, kopyaKendiliginden: false });
    expect(await screen.findByText(/Çizim Merkezi okuma yetkisi gerekir/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Çizim ekle' })).toBeNull();
    cleanup();
    ac(toplanti(), liste([cizim({ id: 1 })], false));
    await screen.findByRole('region', { name: 'Teknik resim' });
    expect(screen.queryByRole('button', { name: 'Çizim ekle' })).toBeNull();
    expect(screen.queryByRole('button', { name: /çizimini kaldır/ })).toBeNull();
  });

  it('dar ekranda da çizim eklenir: "Çizim ekle" sayfa menüsünde de yer alır, izin yoksa yoktur', async () => {
    ac(toplanti(), liste([]));
    await screen.findByRole('button', { name: 'Çizim ekle' });
    fireEvent.click(document.querySelector('[aria-haspopup]')!);
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Çizim ekle' }));
    expect(await screen.findByRole('dialog')).toBeTruthy();
    cleanup();
    ac(toplanti({ izinler: { yaz: false, gorevAc: false } }), liste([], false));
    await waitFor(() => { expect(document.querySelector('[aria-haspopup]')).toBeNull(); });
  });

  it('kaldır düğmesi onaydan sonra bağı kaldırır', async () => {
    const gonderilen = ac(toplanti(), liste([cizim({ id: 5 })]));
    fireEvent.click(await screen.findByRole('button', { name: 'ORN-PRC-1042 çizimini kaldır' }));
    expect(gonderilen).toEqual([]);
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Kaldır' }));
    await waitFor(() => { expect(gonderilen).toEqual(['/toplantilar/7/cizimler/5/kaldir undefined']); });
  });

  it('Çizim ekle: konunun önerisi ve arama; seçilen gündem maddesine bağlanır', async () => {
    const oneri = { belgeId: 20, revizyonId: 200, ad: 'ORN-Öneri', revKodu: 'D', dosyaTuru: 'pdf' as const };
    const gonderilen = ac(toplanti(), liste([]), { oneriler: [oneri], bulunanlar: [] });
    fireEvent.click(await screen.findByRole('button', { name: 'Çizim ekle' }));
    const pencere = await screen.findByRole('dialog');
    fireEvent.change(within(pencere).getByLabelText('Gündem maddesi'), { target: { value: '1' } });
    fireEvent.click(await within(pencere).findByRole('button', { name: 'ORN-Öneri bağla' }));
    await waitFor(() => { expect(gonderilen).toEqual(['/toplantilar/7/cizimler {"belgeId":20,"revizyonId":200,"gundemSira":1}']); });
    // Bağlama tekrar korumalıdır: istek kimliği başlıkta gider (yeniden denemede aynı bağ iki kez kurulmaz).
    const post = vi.mocked(fetch).mock.calls.find(([, init]) => init?.method === 'POST');
    expect(new Headers(post?.[1]?.headers).get(ISTEK_KIMLIGI_BASLIGI)).toMatch(/.+/);
  });
});

describe('Toplantı çizim işaretleri (4129-3)', () => {
  const pdf = cizim({ id: 5, gundemSira: 1 });
  const katman = async () => {
    const k = await screen.findByRole('img', { name: /^İşaretler:/ });
    await waitFor(() => { expect(k.closest('[hidden]')).toBeNull(); });
    return k;
  };

  it('araçlar yalnız sunucu yazma izniyle görünür; izin yoksa işaret ve notlar okunur, değiştirilemez', async () => {
    ac(toplanti(), liste([pdf]), undefined, isaretListesi([isaretKaydi({ degistirebilir: false })], false));
    await katman();
    expect(await screen.findAllByText('ORN-Pah ölçüsü 0,5 yerine 1 mm olacak')).not.toHaveLength(0);
    expect(screen.queryByRole('toolbar', { name: 'İşaret araçları' })).toBeNull();
    expect(screen.queryByRole('button', { name: /notunu değiştir|işaretini sil/ })).toBeNull();
    cleanup();
    ac(toplanti(), liste([pdf]), undefined, isaretListesi([isaretKaydi({})], true));
    expect(await screen.findByRole('toolbar', { name: 'İşaret araçları' })).toBeTruthy();
    expect((await screen.findAllByRole('button', { name: 'Raptiye 1 notunu değiştir' })).length).toBeGreaterThan(0);
  });

  it('raptiye tıklanan noktaya konur, not penceresi açılır; kaydedince sayfa, işaret ve not tek istekle gider', async () => {
    const gonderilen = ac(toplanti(), liste([pdf]), undefined, isaretListesi([], true));
    const k = await katman();
    fireEvent.click(await screen.findByRole('button', { name: 'Raptiye' }));
    fireEvent.pointerDown(k, { clientX: 120, clientY: 80, pointerId: 1 });
    const pencere = await screen.findByRole('dialog', { name: 'Raptiye notu' });
    expect(gonderilen).toEqual([]);
    fireEvent.change(within(pencere).getByLabelText('Not'), { target: { value: '  ORN-Delik konumu kontrol  ' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => {
      expect(gonderilen).toEqual(['/toplantilar/7/cizimler/5/isaretler {"sayfa":1,"isaret":{"tur":"raptiye","x":240,"y":160,"renk":"stop"},"not":"ORN-Delik konumu kontrol"}']);
    });
    const post = vi.mocked(fetch).mock.calls.find(([, init]) => init?.method === 'POST');
    expect(new Headers(post?.[1]?.headers).get(ISTEK_KIMLIGI_BASLIGI)).toMatch(/.+/);
  });

  it('ok sürüklenerek çizilir ve notsuz kaydedilir; seçilen renk gider; çok kısa ok gönderilmez', async () => {
    const gonderilen = ac(toplanti(), liste([pdf]), undefined, isaretListesi([], true));
    const k = await katman();
    fireEvent.click(await screen.findByRole('button', { name: 'Ok' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Mavi' }));
    fireEvent.pointerDown(k, { clientX: 10, clientY: 10, pointerId: 1 });
    fireEvent.pointerMove(k, { clientX: 11, clientY: 11, pointerId: 1 });
    fireEvent.pointerUp(k, { clientX: 11, clientY: 11, pointerId: 1 });
    expect(gonderilen).toEqual([]);
    fireEvent.pointerDown(k, { clientX: 10, clientY: 10, pointerId: 1 });
    fireEvent.pointerMove(k, { clientX: 90, clientY: 50, pointerId: 1 });
    fireEvent.pointerUp(k, { clientX: 90, clientY: 50, pointerId: 1 });
    await waitFor(() => {
      expect(gonderilen).toEqual(['/toplantilar/7/cizimler/5/isaretler {"sayfa":1,"isaret":{"tur":"ok","x0":20,"y0":20,"x1":180,"y1":100,"renk":"done"},"not":null}']);
    });
  });

  it('nottan karar: karar penceresi çizim, sayfa ve notla dolu açılır ve çizimin gündem maddesine yazılır', async () => {
    const gonderilen = ac(toplanti(), liste([pdf]), undefined, isaretListesi([isaretKaydi({})], true));
    await katman();
    fireEvent.click((await screen.findAllByRole('button', { name: 'Raptiye 1 notundan karar' }))[0]!);
    const pencere = await screen.findByRole('dialog', { name: /^Karar ekle · 1\. ORN-Flanş toleransı/ });
    expect((within(pencere).getByLabelText(/Karar/) as HTMLTextAreaElement).value).toBe('ORN-PRC-1042 Rev C, s.1 Raptiye 1: ORN-Pah ölçüsü 0,5 yerine 1 mm olacak');
    fireEvent.click(within(pencere).getByRole('button', { name: 'Ekle' }));
    await waitFor(() => { expect(gonderilen[0]).toMatch(/^\/toplantilar\/7\/kararlar .*"gundemSira":1/); });
    cleanup();
    ac(toplanti(), liste([pdf]), undefined, isaretListesi([isaretKaydi({})], true));
    await katman();
    fireEvent.click((await screen.findAllByRole('button', { name: 'Raptiye 1 notundan aksiyon' }))[0]!);
    const aksiyon = await screen.findByRole('dialog', { name: /^Aksiyon ekle · 1\./ });
    expect((within(aksiyon).getByLabelText(/Aksiyon/) as HTMLInputElement).value).toMatch(/^ORN-PRC-1042 Rev C, s\.1 Raptiye 1: ORN-Pah/);
  });

  it('nottan karar ve aksiyon yalnız tutanak yazılabilirken; notsuz işarette yoktur', async () => {
    ac(toplanti({ durum: 'iptal' }), liste([pdf]), undefined, isaretListesi([isaretKaydi({})], false));
    await katman();
    await screen.findAllByText('ORN-Pah ölçüsü 0,5 yerine 1 mm olacak');
    expect(screen.queryByRole('button', { name: /notundan karar/ })).toBeNull();
    cleanup();
    ac(toplanti(), liste([pdf]), undefined, isaretListesi([isaretKaydi({ not: null })], true));
    await katman();
    await screen.findAllByText('Not yok');
    expect(screen.queryByRole('button', { name: /notundan karar/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /notundan aksiyon/ })).toBeNull();
  });

  it('not satırı seçilince resim görünür yere kaydırılır', async () => {
    const kaydir = vi.fn();
    HTMLElement.prototype.scrollIntoView = kaydir;
    ac(toplanti(), liste([pdf]), undefined, isaretListesi([isaretKaydi({})], true));
    await katman();
    fireEvent.click((await screen.findAllByText('ORN-Pah ölçüsü 0,5 yerine 1 mm olacak'))[0]!);
    await waitFor(() => { expect(kaydir).toHaveBeenCalledWith({ block: 'nearest', behavior: 'smooth' }); });
    expect(kaydir.mock.contexts[0]).toBe(document.getElementById('tc-top-pdf-5'));
  });

  it('işaret onaydan sonra silinir; değiştirme sürümle gider', async () => {
    const gonderilen = ac(toplanti(), liste([pdf]), undefined, isaretListesi([isaretKaydi({ id: 9, surum: 3 })], true));
    await katman();
    fireEvent.click((await screen.findAllByRole('button', { name: 'Raptiye 1 işaretini sil' }))[0]!);
    expect(gonderilen).toEqual([]);
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Sil' }));
    await waitFor(() => { expect(gonderilen).toEqual(['/toplantilar/7/cizimler/5/isaretler/9/sil {"surum":3}']); });
    fireEvent.click((await screen.findAllByRole('button', { name: 'Raptiye 1 notunu değiştir' }))[0]!);
    const pencere = await screen.findByRole('dialog', { name: 'Notu değiştir' });
    fireEvent.change(within(pencere).getByLabelText('Not'), { target: { value: 'ORN-Yeni not' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(gonderilen[1]).toBe('/toplantilar/7/cizimler/5/isaretler/9/degistir {"isaret":{"tur":"raptiye","x":40,"y":60,"renk":"stop"},"not":"ORN-Yeni not","surum":3}'); });
  });
});

describe('Toplantı 3B raptiyeleri (4129-4)', () => {
  const model = cizim({ id: 6, gundemSira: 1, belgeId: 11, revizyonId: 110, ad: 'ORN-PRC-1042 model', dosyaTuru: 'step' });
  const sahne = async () => {
    await screen.findByRole('img', { name: '3B model sahnesi' });
    await waitFor(() => { expect(izler.sahne).not.toBeNull(); });
    return izler.sahne as { raptiyeler: { id: number; no: number }[]; raptiyeKoy?: (r: unknown) => void; raptiyeSec: (id: number) => void; kamera: unknown };
  };

  it('yazma izniyle modele raptiye konur: not penceresi açılır, yer, yüzey yönü, kamera ve not tek istekle gider; kutu dışı nokta yok sayılır', async () => {
    const gonderilen = ac(toplanti(), liste([model]), undefined, isaretListesi([], true));
    const s = await sahne();
    expect(typeof s.raptiyeKoy).toBe('function');
    act(() => { s.raptiyeKoy!({ nokta: [500, 5, 2], normal: [0, 0, 1], kamera: { konum: [1, 1, 1], hedef: [0, 0, 0] } }); });
    expect(screen.queryByRole('dialog')).toBeNull();
    act(() => { s.raptiyeKoy!({ nokta: [10, 5, 2], normal: [0, 0, 1], kamera: { konum: [80, 60, 90], hedef: [10, 5, 0] } }); });
    const pencere = await screen.findByRole('dialog', { name: '3B raptiye notu' });
    fireEvent.change(within(pencere).getByLabelText('Not'), { target: { value: 'ORN-Ø8 delik derinliği 25 olsun' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => {
      expect(gonderilen).toEqual([`/toplantilar/7/cizimler/6/isaretler ${JSON.stringify({ ucBoyut: UC, not: 'ORN-Ø8 delik derinliği 25 olsun' })}`]);
    });
  });

  it('izin yoksa raptiye konmaz; raptiyeler modelde ve 3B notlarında okunur, değiştirilemez', async () => {
    ac(toplanti(), liste([model]), undefined, isaretListesi([], false, [raptiye3B({ degistirebilir: false })]));
    const s = await sahne();
    expect(s.raptiyeKoy).toBeUndefined();
    await screen.findAllByText('ORN-Ø8 delik derinliği 25 olsun');
    await waitFor(() => { expect((izler.sahne as { raptiyeler: unknown[] }).raptiyeler).toEqual([{ id: 21, no: 1, nokta: UC.nokta, normal: UC.normal, kamera: UC.kamera }]); });
    expect(screen.queryByRole('button', { name: /notunu değiştir|işaretini sil/ })).toBeNull();
  });

  it('nota ya da modeldeki raptiyeye tıklayınca model raptiyenin konduğu açıya döner', async () => {
    const kaydir = vi.fn();
    HTMLElement.prototype.scrollIntoView = kaydir;
    ac(toplanti(), liste([model]), undefined, isaretListesi([], true, [raptiye3B({}), raptiye3B({ id: 22, ucBoyut: { ...UC, kamera: { konum: [0, 0, 200], hedef: [0, 0, 0] } } })]));
    await sahne();
    expect(izler.sahne?.kamera).toBeNull();
    fireEvent.click((await screen.findAllByText('ORN-Ø8 delik derinliği 25 olsun'))[0]!);
    await waitFor(() => { expect(izler.sahne?.kamera).toEqual(UC.kamera); });
    expect(kaydir.mock.contexts[0]).toBe(document.getElementById('tc-top-3b-6'));
    act(() => { (izler.sahne as { raptiyeSec: (id: number) => void }).raptiyeSec(22); });
    await waitFor(() => { expect(izler.sahne?.kamera).toEqual({ konum: [0, 0, 200], hedef: [0, 0, 0] }); });
  });

  it('3B nottan karar: metin çizim, revizyon ve raptiye numarasıyla dolu, çizimin gündem maddesine yazılır', async () => {
    const gonderilen = ac(toplanti(), liste([model]), undefined, isaretListesi([], true, [raptiye3B({})]));
    await sahne();
    fireEvent.click((await screen.findAllByRole('button', { name: '3B raptiye 1 notundan karar' }))[0]!);
    const pencere = await screen.findByRole('dialog', { name: /^Karar ekle · 1\. ORN-Flanş toleransı/ });
    expect((within(pencere).getByLabelText(/Karar/) as HTMLTextAreaElement).value).toBe('ORN-PRC-1042 model Rev C, 3B raptiye 1: ORN-Ø8 delik derinliği 25 olsun');
    fireEvent.click(within(pencere).getByRole('button', { name: 'Ekle' }));
    await waitFor(() => { expect(gonderilen[0]).toMatch(/^\/toplantilar\/7\/kararlar .*"gundemSira":1/); });
  });

  it('3B raptiye onaydan sonra silinir; not değiştirme yeri ve sürümüyle gider', async () => {
    const gonderilen = ac(toplanti(), liste([model]), undefined, isaretListesi([], true, [raptiye3B({ surum: 4 })]));
    await sahne();
    fireEvent.click((await screen.findAllByRole('button', { name: '3B raptiye 1 işaretini sil' }))[0]!);
    expect(gonderilen).toEqual([]);
    const onay = await screen.findByRole('dialog');
    expect(within(onay).getByText('3B raptiye 1 ve notu silinir.')).toBeTruthy();
    fireEvent.click(within(onay).getByRole('button', { name: 'Sil' }));
    await waitFor(() => { expect(gonderilen).toEqual(['/toplantilar/7/cizimler/6/isaretler/21/sil {"surum":4}']); });
    fireEvent.click((await screen.findAllByRole('button', { name: '3B raptiye 1 notunu değiştir' }))[0]!);
    const pencere = await screen.findByRole('dialog', { name: 'Notu değiştir' });
    fireEvent.change(within(pencere).getByLabelText('Not'), { target: { value: 'ORN-Yeni not' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(gonderilen[1]).toBe(`/toplantilar/7/cizimler/6/isaretler/21/degistir ${JSON.stringify({ ucBoyut: UC, not: 'ORN-Yeni not', surum: 4 })}`); });
  });
});

describe('Toplantı işaretli kopyaları (4129-5)', () => {
  const kopyaAc = (t: Toplanti, cevap: ToplantiCizimleriCevabi, o: { hata?: boolean; sonra?: ToplantiCizimleriCevabi; islemler?: string[] } = {}) => {
    const kopyalar: { yol: string; govde: string; kimlik: string | undefined }[] = [];
    let cizimCevabi = cevap;
    vi.stubGlobal('fetch', vi.fn(async (adres: string, init?: RequestInit) => {
      const yol = new URL(adres, 'http://yerel').pathname.replace('/api', '');
      if (init?.method === 'POST' && yol.endsWith('/kopya')) {
        kopyalar.push({ yol, govde: String(init.body), kimlik: (init.headers as Record<string, string> | undefined)?.[ISTEK_KIMLIGI_BASLIGI] });
        if (o.hata === true && kopyalar.length === 1) return json(409, { kod: 'CAKISMA', mesaj: 'ORN-sunucu reddi' });
        if (o.sonra) cizimCevabi = o.sonra;
        return json(200, { cizimId: 1, klasorId: 77, dosyaAdi: 'ORN.pdf', surumSirasi: kopyalar.length });
      }
      if (yol === '/oturum') return json(200, { kullanici: { id: 1, ad: 'ORN-Düzenleyen', islemler: o.islemler ?? [...ISLEMLER, 'sayfa.ortak-dosyalar'] } });
      if (yol.endsWith('/isaretler')) return json(200, isaretListesi([isaretKaydi({})], false));
      if (yol.endsWith('/cizimler')) return json(200, cizimCevabi);
      return json(200, { toplantilar: [], izinler: { yaz: true, eposta: false } });
    }));
    const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter><ToplantiGorunumu t={t} eposta={false} /></MemoryRouter></BildirimSaglayici></QueryClientProvider>);
    return kopyalar;
  };
  const YAPILDI = { durum: 'yapildi' as const, baslangic: '2026-12-02T07:00:00Z', bitis: '2026-12-02T08:00:00Z' };
  const KOPYA = { klasorId: 77, dosyaAdi: 'ORN-PRC-1042 Rev C - Genel - 2026-12-02 ORN-Teknik gözden geçirme (işaretli).pdf', yazildi: '2026-12-02T08:01:00Z' };

  it('yapılmış toplantıda yazılmamış kopya bir kez üretilir, yüklenir ve gönderilir; sonra Ortak Dosyalar bağlantısı görünür', async () => {
    const kopyalar = kopyaAc(toplanti(YAPILDI), liste([cizim({ id: 1 })], false, true), { sonra: liste([cizim({ id: 1, kopya: KOPYA })], false, true) });
    const baglanti = await screen.findByRole('link', { name: "Ortak Dosyalar'da aç" });
    expect(baglanti.getAttribute('href')).toBe('/ortak-dosyalar?klasor=77');
    expect(kopyalar.map((k) => k.yol)).toEqual(['/toplantilar/7/cizimler/1/kopya']);
    expect(JSON.parse(kopyalar[0]!.govde)).toEqual({ ozet: 'a'.repeat(64) });
    // PDF çizimde özgün dosya okunur, işaretli PDF yüklenir (sahte isaretliPdf 3 bayt).
    expect(izler.okunan).toContain('/cizimler/10/revizyonlar/100/dosya');
    expect(izler.yuklenen).toEqual([3]);
    expect(izler.kopyaModeli).toHaveLength(1);
  });

  it('3B modelin kopyası yalnız not listesidir; model dosyası kopyaya okunmaz', async () => {
    const kopyalar = kopyaAc(toplanti(YAPILDI), liste([cizim({ id: 6, belgeId: 11, revizyonId: 110, ad: 'ORN-model', dosyaTuru: 'stl' })], false, true));
    await waitFor(() => { expect(kopyalar).toHaveLength(1); });
    expect(izler.yuklenen).toEqual([1]);
  });

  it('kopyası yazılmış çizimde gönderim yok; yazma izni yoksa gönderim ve düğme yok', async () => {
    let kopyalar = kopyaAc(toplanti(YAPILDI), liste([cizim({ id: 1, kopya: KOPYA })], false, true));
    expect(await screen.findByRole('link', { name: "Ortak Dosyalar'da aç" })).toBeTruthy();
    expect(kopyalar).toHaveLength(0);
    cleanup();
    // Ortak Dosyalar sayfası açılamayan kişiye bağlantı değil, yazıldı bilgisi gösterilir.
    kopyaAc(toplanti(YAPILDI), liste([cizim({ id: 1, kopya: KOPYA })], false, false), { islemler: ISLEMLER });
    expect(await screen.findByText("Ortak Dosyalar'a yazıldı")).toBeTruthy();
    expect(screen.queryByRole('link', { name: "Ortak Dosyalar'da aç" })).toBeNull();
    cleanup();
    kopyalar = kopyaAc(toplanti(YAPILDI), liste([cizim({ id: 1 })], false, false));
    expect(await screen.findByText('Henüz yazılmadı')).toBeTruthy();
    await act(async () => { await new Promise((r) => { setTimeout(r, 20); }); });
    expect(kopyalar).toHaveLength(0);
    expect(screen.queryByRole('button', { name: /işaretli kopyasını/ })).toBeNull();
  });

  it('açık toplantıda kopya bölümü yok ve gönderim yapılmaz', async () => {
    const kopyalar = kopyaAc(toplanti(), liste([cizim({ id: 1 })], true, false));
    await screen.findByRole('region', { name: 'Teknik resim' });
    expect(screen.queryByRole('region', { name: 'İşaretli kopyalar' })).toBeNull();
    expect(kopyalar).toHaveLength(0);
  });

  it('özellikten önce kapanmış toplantı açılınca hiçbir şey gönderilmez; "Kopyayı yaz" yalnız o çizimi yazar', async () => {
    const ikisi = (kopya: typeof KOPYA | null) => liste([cizim({ id: 1, kopya }), cizim({ id: 6, belgeId: 11, revizyonId: 110, ad: 'ORN-model', dosyaTuru: 'stl' })], false, true, false);
    const kopyalar = kopyaAc(toplanti(YAPILDI), ikisi(null), { sonra: ikisi(KOPYA) });
    const dugme = await screen.findByRole('button', { name: 'ORN-PRC-1042 işaretli kopyasını yaz' });
    expect(within(screen.getByRole('region', { name: 'İşaretli kopyalar' })).getAllByText('Yazılmadı')).toHaveLength(2);
    await act(async () => { await new Promise((r) => { setTimeout(r, 20); }); });
    expect(kopyalar).toHaveLength(0);
    expect(izler.yuklenen).toHaveLength(0);
    fireEvent.click(dugme);
    expect(await screen.findByRole('link', { name: "Ortak Dosyalar'da aç" })).toBeTruthy();
    expect(kopyalar.map((k) => k.yol)).toEqual(['/toplantilar/7/cizimler/1/kopya']);
    expect(screen.getByRole('button', { name: 'ORN-model işaretli kopyasını yaz' })).toBeTruthy();
  });

  it('gönderim reddedilirse hata görünür; yeniden dene aynı istek kimliğiyle ve yüklenmiş dosyayla gider', async () => {
    const kopyalar = kopyaAc(toplanti(YAPILDI), liste([cizim({ id: 1 })], false, true), { hata: true });
    expect((await screen.findByRole('alert')).textContent).toContain('ORN-sunucu reddi');
    fireEvent.click(screen.getByRole('button', { name: 'ORN-PRC-1042 işaretli kopyasını yeniden yaz' }));
    await waitFor(() => { expect(kopyalar).toHaveLength(2); });
    expect(kopyalar[1]!.kimlik).toBe(kopyalar[0]!.kimlik);
    expect(kopyalar[0]!.kimlik).toBeTruthy();
    expect(izler.yuklenen).toHaveLength(1);
  });
});
