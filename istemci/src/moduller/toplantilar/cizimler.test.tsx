import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { CizimSeciciCevabi, Toplanti, ToplantiCizimi, ToplantiCizimleriCevabi } from '#paylasilan/sozlesme/toplantilar.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';

// 4129-2: toplantıya bağlı çizimler (yerleşim D). Dosyalar ve ağır kitaplıklar sahte: ekran yalnız hangi dosyayı hangi panelde açtığını gösterir.
const izler = vi.hoisted(() => ({ okunan: [] as string[], model: [] as string[] }));
vi.mock('../../ortak/veri/dosya-aktarimi.ts', () => ({ ikiliOku: async (yol: string) => { izler.okunan.push(yol); return new Uint8Array([1]); } }));
vi.mock('../../ortak/cizim/pdf.ts', () => ({
  pdfAc: async () => ({ numPages: 2, getPage: async () => ({ getViewport: () => ({ width: 600 }) }) }),
  pdfGoruntu: async () => ({ width: 10, height: 10, data: new Uint8ClampedArray(400) }),
}));
vi.mock('../../ortak/cizim/model.ts', () => ({ modelIsle: async (_d: unknown, _b: unknown, ad: string) => { izler.model.push(ad); return { V: {}, fa: 2 }; } }));
vi.mock('../../ortak/cizim/Model3B.tsx', () => ({ Model3B: () => <div role="img" aria-label="3B model sahnesi" /> }));
HTMLCanvasElement.prototype.getContext = (() => ({ putImageData: () => undefined })) as never;

const { ToplantiGorunumu } = await import('./ToplantiAyrinti.tsx');

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const SAAT = 3_600_000;
const toplanti = (t: Partial<Toplanti> = {}): Toplanti => ({
  gundemMaddeleri: [{ sira: 1, metin: 'ORN-Flanş toleransı', rfqMadde: null, rfq: null, yazabilir: false }],
  id: 7, baslik: 'ORN-Teknik gözden geçirme', tur: 'uretim', sablon: null, baslangic: new Date(Date.now() + SAAT).toISOString(), bitis: new Date(Date.now() + 2 * SAAT).toISOString(),
  yer: null, durum: 'planlandi', iptalNedeni: null, duzenleyen: { id: 1, ad: 'ORN-Düzenleyen' }, konuTuru: 'serbest', konu: null,
  katilimcilar: [], gundem: ['ORN-Flanş toleransı'], kararlar: [], notlar: [], aksiyonlar: [], izinler: { yaz: true, gorevAc: false }, surum: 1, ...t,
});
const cizim = (c: Partial<ToplantiCizimi>): ToplantiCizimi => ({
  id: 1, gundemSira: null, belgeId: 10, revizyonId: 100, ad: 'ORN-PRC-1042', revKodu: 'C', dosyaTuru: 'pdf', ekleyen: { id: 1, ad: 'ORN-Düzenleyen' },
  eklendi: '2026-12-02T06:30:00Z', yeniRevKodu: null, ...c,
});
const liste = (cizimler: ToplantiCizimi[], ek = true): ToplantiCizimleriCevabi => ({ durum: 'tamam', cizimler, izinler: { ekle: ek } });

const ISLEMLER = ['sayfa.toplantilar', 'toplantilar.yaz', 'sayfa.cizimler'];

function ac(t: Toplanti, cizimCevabi: ToplantiCizimleriCevabi, secici?: CizimSeciciCevabi, islemler: string[] = ISLEMLER) {
  const gonderilen: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, init?: RequestInit) => {
    const u = new URL(adres, 'http://yerel'), yol = u.pathname.replace('/api', '');
    if (init?.method === 'POST') { gonderilen.push(`${yol} ${String(init.body)}`); return json(200, cizimCevabi); }
    if (yol === '/oturum') return json(200, { kullanici: { id: 1, ad: 'ORN-Düzenleyen', islemler } });
    if (yol.endsWith('/cizim-secici')) return json(200, secici ?? { oneriler: [], bulunanlar: [] });
    if (yol.endsWith('/cizimler')) return json(200, cizimCevabi);
    return json(200, { toplantilar: [], izinler: { yaz: true, eposta: false } });
  }));
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter><ToplantiGorunumu t={t} eposta={false} /></MemoryRouter></BildirimSaglayici></QueryClientProvider>);
  return gonderilen;
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); izler.okunan.length = 0; izler.model.length = 0; });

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
    ac(toplanti(), liste([cizim({ id: 1 })]), undefined, ['sayfa.toplantilar', 'toplantilar.yaz']);
    expect(await screen.findByText(/Çizim Merkezi okuma yetkisi gerekir/)).toBeTruthy();
    await new Promise((r) => setTimeout(r, 50));
    expect(vi.mocked(fetch).mock.calls.some(([a]) => String(a).includes('/cizimler'))).toBe(false);
    expect(screen.queryByRole('button', { name: 'Çizim ekle' })).toBeNull();
    cleanup();
    ac(toplanti(), { durum: 'yetkisiz', cizimler: [], izinler: { ekle: false } });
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
