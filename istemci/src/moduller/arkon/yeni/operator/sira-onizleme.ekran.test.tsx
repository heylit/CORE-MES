import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { arkonAc, OPERATOR, sunucuKur } from '../test-ortak.tsx';

const boy = (w: number, h: number) => {
  Object.defineProperty(window, 'innerWidth', { value: w, configurable: true });
  Object.defineProperty(window, 'innerHeight', { value: h, configurable: true });
};
beforeEach(() => { boy(1280, 800); });
afterEach(() => {
  cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); window.localStorage.clear(); window.sessionStorage.clear();
  Reflect.deleteProperty(window, 'innerWidth'); Reflect.deleteProperty(window, 'innerHeight');
});

const TESIS = { wcs: [{ id: 'TAL', name: 'Deneme merkez' }], sts: [{ id: 'IST-1', name: 'Deneme tezgah', wc: 'TAL', t: 'cnc' }], mcs: [] };
// Kuyruktaki yeri dizideki yeridir.
const paketler = (nolar: readonly number[]) => nolar.map((n, i) => ({
  id: `tmi-ie-${String(n)}`, no: `UE-DENEME-${String(n)}`, opType: 'cnc', st: {}, partNo: 'DN-1', part: `Deneme parça ${String(n)}`, rev: 'A', op: 'Op 10 · Torna', machine: 'IST-1',
  target: 20, cycle: 30, due: '', priority: 'normal', material: '', note: '', files: [], primary: '', plan: [], samp: [], steps: [], seq: i + 1,
  tmi: { emirId: n, isEmriId: n, opNo: 10, kuyruk: { sira: i + 1, kisi: 'Deneme Hazırlık', zaman: '2026-03-04T07:00:00Z' } },
  status: 'published', version: 1, dirty: false, createdAt: n, updatedAt: n + 1, publishedAt: n + 1, by: 'Deneme',
}));
const uzun = { timeout: 10000 } as const;
const sirada = () => [...document.querySelectorAll('.tc-ay1-is')].map((x) => /UE-DENEME-\d+/.exec(x.textContent ?? '')?.[0]);
const ekrandaki = (n: number) => screen.findByRole('button', { name: new RegExp(`^Aktif iş: Deneme parça ${String(n)}`) }, uzun);
const gecDugmesi = () => screen.queryByRole('button', { name: 'Bu işe geç' });

// Üç başlamamış iş; ekranda 61, önizlemede 63. `yenile`: sunucu listeyi bu işlerle ve bu sırayla yeniden verir.
async function onizle() {
  sunucuKur({ ...OPERATOR, istasyon: 'IST-1' }, { belgeler: { pkgs: paketler([61, 62, 63]).map((p) => ({ kimlik: p.id, surum: 1, govde: p })), kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }] } });
  const asil = globalThis.fetch;
  let yeni: readonly number[] | null = null, iletiler: unknown[] = [];
  const cevap = (g: unknown) => new Response(JSON.stringify(g), { status: 200 });
  vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => {
    const a = String(adres);
    if (a.includes('/arkon/iletiler') && (istek?.method ?? 'GET') === 'GET') { const l = iletiler; iletiler = []; return cevap({ son: 5, iletiler: l }); }
    if (yeni !== null && /\/arkon\/belgeler\/pkgs(\?|$)/.test(a)) return cevap({ belgeler: paketler(yeni).map((p) => ({ kimlik: p.id, surum: 9, govde: p })) });
    return asil(adres, istek);
  });
  arkonAc('/uretim-terminali');
  await ekrandaki(61);
  fireEvent.click(within(screen.getByRole('navigation', { name: 'Açılır sekmeler' })).getByRole('button', { name: /^Sıradaki/ }));
  const liste = within(await screen.findByRole('complementary', { name: 'Sıradaki' }, uzun));
  fireEvent.click((await liste.findAllByText(/UE-DENEME-63/, undefined, uzun))[0]!);
  await waitFor(() => { expect(gecDugmesi()).not.toBeNull(); }, uzun);
  return async (nolar: readonly number[]) => {
    yeni = nolar; iletiler = [{ type: '$db', store: 'pkgs', id: '', plan: true }];
    await waitFor(() => { expect(sirada()).toEqual(nolar.map((n) => `UE-DENEME-${String(n)}`)); }, { timeout: 15000 });
    // Sıra numarası listeden bir tur sonra yazılır (setTimeout 0).
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
  };
}

describe('5084: Sıradaki önizlemesi liste yenilenince kapanmaz', () => {
  it('sıra değişince ekrandaki iş ve önizleme yerinde kalır; "Bu işe geç" önizlenen işe geçer ve önizlemeyi kapatır', async () => {
    const yenile = await onizle();
    await yenile([62, 61, 63]);
    await ekrandaki(61);
    fireEvent.click(gecDugmesi()!);
    await ekrandaki(63);
    await waitFor(() => { expect(gecDugmesi()).toBeNull(); });
  }, 40000);

  it('ekrandaki iş listeden düşüp yerine başka iş gelince önizleme kalır; önizlenen iş ekrana gelince kapanır, geri açılmaz', async () => {
    const yenile = await onizle();
    await yenile([62, 63]);
    await ekrandaki(62);
    expect(gecDugmesi()).not.toBeNull();
    await yenile([63]);
    await ekrandaki(63);
    expect(gecDugmesi()).toBeNull();
    // İş düşüp geri gelince eski önizleme kendiliğinden açılmaz.
    await yenile([62]);
    await yenile([62, 63]);
    await ekrandaki(62);
    expect(gecDugmesi()).toBeNull();
  }, 40000);
});
