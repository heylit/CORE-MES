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
  target: 20, cycle: 30, due: '', priority: 'normal', material: '', note: '', files: [{ kind: 'pdf', name: 'orn.pdf', size: 3, bytes: { $ta: 'u8', b: 'JVBE' } }], primary: '', plan: [], samp: [], steps: [], seq: i + 1,
  tmi: { emirId: n, isEmriId: n, opNo: 10, kuyruk: { sira: i + 1, kisi: 'Deneme Hazırlık', zaman: '2026-03-04T07:00:00Z' } },
  status: 'published', version: 1, dirty: false, createdAt: n, updatedAt: n + 1, publishedAt: n + 1, by: 'Deneme',
}));
const uzun = { timeout: 10000 } as const;
const sirada = () => [...document.querySelectorAll('.tc-ay1-is')].map((x) => /UE-DENEME-\d+/.exec(x.textContent ?? '')?.[0]);
const ekrandaki = (n: number) => screen.findByRole('button', { name: new RegExp(`^Aktif iş: Deneme parça ${String(n)}`) }, uzun);
const sekme = (ad: RegExp) => within(screen.getByRole('navigation', { name: 'Açılır sekmeler' })).getByRole('button', { name: ad });

// Sırası sonradan düzeltilen ekran, tarayıcıda araya giren çizimle bir an başka işi gösterir. Sıfır süreli zamanlayıcı geciktirilir ki o çizim
// jsdom'da da araya girsin.
const sifirSureyiGeciktir = () => {
  const asil = globalThis.setTimeout;
  vi.stubGlobal('setTimeout', (f: () => void, ms?: number, ...a: unknown[]) => asil(f, ms === 0 ? 80 : ms, ...a));
};

// Ekranda 61, üçü de listede; 61 ve 62 `durum`da. `yenile`: sunucu listeyi yeni sırayla verir; `ilkCizimde` yeni listenin ilk çiziminde koşar.
async function ac(durum: 'running' | 'queued') {
  const istekler = sunucuKur({ ...OPERATOR, istasyon: 'IST-1' }, { belgeler: {
    pkgs: paketler([61, 62, 63]).map((p) => ({ kimlik: p.id, surum: 1, govde: p })), kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }],
    results: durum === 'queued' ? [] : [61, 62].map((n) => ({ kimlik: `tmi-ie-${String(n)}`, surum: 1, govde: { id: `tmi-ie-${String(n)}`, no: `UE-DENEME-${String(n)}`, state: durum, good: 3, scrap: 0, meas: {}, pins: [], at: Date.now() } })),
  } });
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
  fireEvent.click(sekme(/^Sıradaki/));
  await screen.findByRole('complementary', { name: 'Sıradaki' }, uzun);
  await waitFor(() => { expect(sirada()).toHaveLength(3); }, uzun);
  sifirSureyiGeciktir();
  const yenile = async (nolar: readonly number[], ilkCizimde: () => void = () => undefined) => {
    const sira = nolar.map((n) => `UE-DENEME-${String(n)}`).join();
    let bitti = false;
    const g = new MutationObserver(() => { if (bitti || (/Deneme parça 61/.test(baslik() ?? '') && sirada().join() !== sira)) return; bitti = true; ilkCizimde(); });
    g.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
    yeni = nolar; iletiler = [{ type: '$db', store: 'pkgs', id: '', plan: true }];
    await waitFor(() => { expect(bitti).toBe(true); }, { timeout: 15000 });
    g.disconnect();
    await act(async () => { await new Promise((r) => { setTimeout(r, 150); }); });
  };
  const kayitlar = (tur: 'counts' | 'events') => istekler.filter((i) => i.yol === `/arkon/kayitlar/${tur}/ekle`)
    .flatMap((i) => (i.govde as { satirlar: { pkgId?: string; delta?: number; state?: string }[] }).satirlar);
  return { yenile, kayitlar };
}
const baslik = () => screen.getByRole('button', { name: /^Aktif iş: / }).getAttribute('aria-label');

describe('5133: liste yeni sırayla çizilirken basılan düğme ekrandaki işindir', () => {
  for (const [ad, dugme, delta] of [['İyi +1', /İyi \+1/, 1], ['İyi −1', /eksi bir/, -1]] as const) {
    it(`${ad} ekrandaki işe yazılır; ekran bir an bile başka işi göstermez`, async () => {
      const { yenile, kayitlar } = await ac('running');
      let gorunen: string | null = null;
      await yenile([62, 61, 63], () => { gorunen = baslik(); fireEvent.click(screen.getAllByRole('button', { name: dugme })[0]!); });
      await waitFor(() => { expect(kayitlar('counts')).toHaveLength(1); }, uzun);
      expect(kayitlar('counts').map((x) => [x.pkgId, x.delta])).toEqual([['tmi-ie-61', delta]]);
      expect(gorunen).toMatch(/Deneme parça 61/);
    }, 40000);
  }

  it('o anda açılan panel işinindir, kapanmaz', async () => {
    const { yenile } = await ac('queued');
    await yenile([62, 61, 63], () => { fireEvent.click(sekme(/^Rota/)); });
    await ekrandaki(61);
    expect(screen.queryByRole('complementary', { name: 'Rota' })).not.toBeNull();
  }, 40000);

  it('"Çalışan iş ne olsun?" açıkken sıra değişse de seçilen işe geçilir', async () => {
    const { yenile } = await ac('running');
    fireEvent.click(within(screen.getByRole('complementary', { name: 'Sıradaki' })).getAllByText(/UE-DENEME-63/)[0]!);
    fireEvent.click(await screen.findByRole('button', { name: 'Bu işe geç' }, uzun));
    const pencere = await screen.findByRole('dialog', { name: 'Çalışan iş ne olsun?' }, uzun);
    await yenile([63, 61, 62]);
    fireEvent.click(within(pencere).getByRole('button', { name: 'Devam etsin, geç' }));
    await ekrandaki(63);
  }, 40000);
});
