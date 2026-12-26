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
const sekme = (ad: RegExp) => within(screen.getByRole('navigation', { name: 'Açılır sekmeler' })).getByRole('button', { name: ad });

// Sırası sonradan düzeltilen ekran, tarayıcıda araya giren çizimle bir an başka işi gösterir. Sıfır süreli zamanlayıcı geciktirilir ki o çizim
// jsdom'da da araya girsin.
const sifirSureyiGeciktir = () => {
  const asil = globalThis.setTimeout;
  vi.stubGlobal('setTimeout', (f: () => void, ms?: number, ...a: unknown[]) => asil(f, ms === 0 ? 80 : ms, ...a));
};

// Ekranda 61, üçü de listede; 61 ve 62 `durum`da. `yenile`: sunucu listeyi yeni sırayla verir; `ilkCizimde` yeni listenin ilk çiziminde koşar.
async function ac(durum: 'running' | 'queued') {
  const sonuclar = new Map(durum === 'queued' ? [] : [61, 62].map((n) => [n, durum as string]));
  const istekler = sunucuKur({ ...OPERATOR, istasyon: 'IST-1' }, { belgeler: {
    pkgs: paketler([61, 62, 63]).map((p) => ({ kimlik: p.id, surum: 1, govde: p })), kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }, { kimlik: 'reasons', surum: 1, govde: { v: [{ code: 'D-01', l: 'Malzeme bekleniyor', i: 'truck', cat: 'u' }] } }, { kimlik: 'scraps', surum: 1, govde: { v: [{ code: 'TK', l: 'Takım kırılması' }] } }],
    results: durum === 'queued' ? [] : [61, 62].map((n) => ({ kimlik: `tmi-ie-${String(n)}`, surum: 1, govde: { id: `tmi-ie-${String(n)}`, no: `UE-DENEME-${String(n)}`, state: durum, good: 3, scrap: 0, meas: {}, pins: [], at: Date.now() } })),
  } });
  const asil = globalThis.fetch;
  const ayrilan: string[] = [];
  let yeni: readonly number[] | null = null, iletiler: unknown[] = [], oteki: number | null = null;
  const cevap = (g: unknown) => new Response(JSON.stringify(g), { status: 200 });
  vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => {
    const a = String(adres);
    if (a.includes('/arkon/iletiler') && (istek?.method ?? 'GET') === 'GET') { const l = iletiler; iletiler = []; return cevap({ son: 5, iletiler: l }); }
    if (oteki !== null && /\/arkon\/belgeler\/results(\?|$)/.test(a)) return cevap({ belgeler: [...sonuclar].map(([n, d]) => sonuc(n, d, 9)) });
    if (oteki !== null && a.includes(`/arkon/belgeler/results/tmi-ie-${String(oteki)}`) && (istek?.method ?? 'GET') === 'GET') return cevap({ belge: sonuc(oteki, sonuclar.get(oteki)!, 9) });
    const ayir = istek?.method === 'POST' ? /\/uretim-emirleri\/(\d+)\/hatali$/.exec(a) : null;
    if (ayir) { ayrilan.push(ayir[1]!); return cevap({ kayitId: 3, hedefEmir: { id: 98, emirNo: 'UE-DENEME-61-K1' }, kolAcildi: true, uyari: null, karantinaLotu: null, saglamLotu: null }); }
    if (yeni !== null && /\/arkon\/belgeler\/pkgs(\?|$)/.test(a)) return cevap({ belgeler: paketler(yeni).map((p) => ({ kimlik: p.id, surum: 9, govde: p })) });
    return asil(adres, istek);
  });
  const sonuc = (n: number, d: string, surum: number) => ({ kimlik: `tmi-ie-${String(n)}`, surum, govde: { id: `tmi-ie-${String(n)}`, no: `UE-DENEME-${String(n)}`, state: d, good: 3, scrap: 0, meas: {}, pins: [], at: Date.now() } });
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
  // Öteki cihaz işin durumunu değiştirir.
  const otekiCihaz = (n: number, d: string) => { sonuclar.set(n, d); oteki = n; iletiler = [{ type: '$db', store: 'results', id: `tmi-ie-${String(n)}` }]; };
  return { yenile, kayitlar, otekiCihaz, ayrilan };
}
const baslik = () => screen.getByRole('button', { name: /^Aktif iş: / }).getAttribute('aria-label');

describe('5133: liste yeni sırayla çizilirken basılan düğme ekrandaki işindir', () => {
  for (const [ad, dugme, delta] of [['İyi +1', /İyi \+1/, 1], ['İyi −1', /eksi bir/, -1]] as const) {
    it(`${ad} ekrandaki işe yazılır; ekran bir an bile başka işi göstermez`, async () => {
      const { yenile, kayitlar } = await ac('running');
      let gorunen: string | null = null;
      if (delta < 0) {
        fireEvent.click(screen.getByRole('button', { name: 'Düzelt' }));
        await waitFor(() => { expect(document.querySelector('[data-duzelt]:not(:has([data-kilitli]))')).not.toBeNull(); });
      }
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

  it('"Çalışan iş ne olsun?" açıkken seçilen iş listeden kalkarsa adı pencerede kalır, geçilmez ve söylenir', async () => {
    const { yenile } = await ac('running');
    fireEvent.click(within(screen.getByRole('complementary', { name: 'Sıradaki' })).getAllByText(/UE-DENEME-63/)[0]!);
    fireEvent.click(await screen.findByRole('button', { name: 'Bu işe geç' }, uzun));
    const pencere = await screen.findByRole('dialog', { name: 'Çalışan iş ne olsun?' }, uzun);
    await yenile([62, 61]);
    expect(pencere.textContent).toContain('UE-DENEME-63 işine geçiyorsun');
    fireEvent.click(within(pencere).getByRole('button', { name: 'Devam etsin, geç' }));
    expect((await screen.findAllByText(/artık listede değil/, undefined, uzun)).length).toBeGreaterThan(0);
    await ekrandaki(61);
  }, 40000);

  it('açık "Neden durdu?" penceresinden seçilen neden ekrandaki işi durdurur', async () => {
    const { yenile, kayitlar } = await ac('running');
    const durdur = screen.getAllByRole('button', { name: /Durdur/ })[0]!;
    fireEvent.click(durdur); fireEvent.click(durdur);
    await screen.findByRole('dialog', { name: 'Neden durdu?' }, uzun);
    await waitFor(() => { expect(document.querySelector('.tc-ay1-neden:not([data-kilitli])')).not.toBeNull(); }, uzun);
    await yenile([62, 61, 63], () => { fireEvent.click(within(screen.getByRole('dialog', { name: 'Neden durdu?' })).getByRole('button', { name: /Malzeme bekleniyor/ })); });
    await waitFor(() => { expect(kayitlar('events').filter((x) => x.state).map((x) => [x.pkgId, x.state])).toEqual([['tmi-ie-61', 'stopped']]); }, uzun);
  }, 40000);

  it('açık "Hatalı parça" penceresinden ayrılan parça ekrandaki işindir', async () => {
    const { yenile, ayrilan } = await ac('running');
    fireEvent.click((await screen.findAllByRole('button', { name: /^Hatalı$/ }, uzun))[0]!);
    const pencere = () => within(screen.getByRole('dialog', { name: 'Hatalı parça' }));
    await screen.findByRole('dialog', { name: 'Hatalı parça' }, uzun);
    fireEvent.click(pencere().getAllByRole('radio').at(-1)!);
    await yenile([62, 61, 63], () => { fireEvent.click(pencere().getByRole('button', { name: /Kaliteye ayır/ })); });
    await waitFor(() => { expect(ayrilan).toEqual(['61']); }, uzun);
  }, 40000);
});

describe('5200: art arda okunan listenin cevapları ters gelince', () => {
  // Ekranda 61, hedef 20. Buradan sonra paket listesi okumaları bekletilir: `bekleyen[i](hedef, sürüm, işler)` i. okumanın cevabını verir.
  // `agKes`: sonraki paket okuması ağ hatası alır (ekran cihazdaki kopyayı okur); `sonuclariTut` ile o okumanın sonuç isteği de bekler.
  async function acVeTut() {
    sunucuKur({ ...OPERATOR, istasyon: 'IST-1' }, { belgeler: {
      pkgs: paketler([61, 62]).map((p) => ({ kimlik: p.id, surum: 1, govde: p })), kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }],
    } });
    const asil = globalThis.fetch;
    const bekleyen: ((hedef: number, surum: number, isler?: readonly number[]) => void)[] = [];
    const tutulanSonuclar: (() => void)[] = [];
    let tut = false, kes = false, sonuclariTut = false, kesilen = 0, iletiler: unknown[] = [];
    const cevap = (g: unknown) => new Response(JSON.stringify(g), { status: 200 });
    vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => {
      const a = String(adres);
      if (a.includes('/arkon/iletiler') && (istek?.method ?? 'GET') === 'GET') { const l = iletiler; iletiler = []; return cevap({ son: 5, iletiler: l }); }
      if (kes && /\/arkon\/belgeler\/pkgs(\?|$)/.test(a)) { kes = false; kesilen++; throw new TypeError('Failed to fetch'); }
      if (tut && /\/arkon\/belgeler\/pkgs(\?|$)/.test(a)) {
        return new Promise<Response>((r) => {
          bekleyen.push((target, surum, isler = [61, 62]) => r(cevap({ belgeler: paketler(isler).map((p) => ({ kimlik: p.id, surum, govde: { ...p, target } })) })));
        });
      }
      if (sonuclariTut && kesilen > 0 && /\/arkon\/belgeler\/results(\?|$)/.test(a)) {
        sonuclariTut = false;
        await new Promise<void>((r) => { tutulanSonuclar.push(r); });
      }
      return asil(adres, istek);
    });
    arkonAc('/uretim-terminali');
    await ekrandaki(61);
    const hedefler = () => [7, 9, 20].filter((n) => document.querySelector('.tc-ay')!.textContent!.includes(`${String(n)} adet`));
    await waitFor(() => { expect(hedefler()).toEqual([20]); }, uzun);
    tut = true;
    const LISTE = { type: '$db', store: 'pkgs', id: '', plan: true };
    return {
      bekleyen, tutulanSonuclar, hedefler,
      oku: async (n: number, ileti: unknown = LISTE) => { iletiler = [ileti]; await waitFor(() => { expect(bekleyen).toHaveLength(n); }, { timeout: 15000 }); },
      kesikOku: async (g: { sonuclariTut: boolean }) => {
        kes = true; ({ sonuclariTut } = g); iletiler = [LISTE];
        await waitFor(() => { expect(kesilen).toBe(1); }, { timeout: 15000 });
        await dur(500);
      },
    };
  }
  const dur = (ms: number, once: () => void = () => undefined) => act(async () => { once(); await new Promise((r) => { setTimeout(r, ms); }); });

  // İki okuma da başlar; ikincinin (hedef 7) cevabı önce, birincinin (hedef 9) cevabı sonra gelir. Birincinin listesinde 62 henüz yoktur.
  it('sonradan başlayan okuma ekranda kalır; geç gelen eski liste hedefi geri almaz, yeni iş iletisi yine söylenir', async () => {
    const e = await acVeTut();
    await e.oku(1, { type: 'pkg', id: 'tmi-ie-62', no: 'UE-DENEME-62', rev: 'A', version: 1, machine: 'IST-1' });
    await e.oku(2);
    await dur(300, () => { e.bekleyen[1]!(7, 9); });
    await waitFor(() => { expect(e.hedefler()).toEqual([7]); }, uzun);
    expect(screen.queryByText(/Yeni iş paketi: UE-DENEME-62/)).toBeNull();
    await dur(500, () => { e.bekleyen[0]!(9, 8, [61]); });
    expect(e.hedefler()).toEqual([7]);
    expect(screen.getAllByText(/Yeni iş paketi: UE-DENEME-62/).length).toBeGreaterThan(0);
  }, 60000);

  it('sonraki okuma ağ hatasıyla cihaz kopyasına düşerse sunucunun geç gelen cevabı atılmaz', async () => {
    const e = await acVeTut();
    await e.oku(1);
    await e.kesikOku({ sonuclariTut: false });
    expect(e.hedefler()).toEqual([20]);
    await dur(500, () => { e.bekleyen[0]!(9, 9); });
    expect(e.hedefler()).toEqual([9]);
  }, 60000);

  it('cihaz kopyasının okuması sürerken sunucunun cevabı yazılırsa kopya üstüne yazılmaz', async () => {
    const e = await acVeTut();
    await e.oku(1);
    await e.kesikOku({ sonuclariTut: true });
    expect(e.tutulanSonuclar).toHaveLength(1);
    await dur(500, () => { e.bekleyen[0]!(9, 9); });
    expect(e.hedefler()).toEqual([9]);
    await dur(500, () => { e.tutulanSonuclar[0]!(); });
    expect(e.hedefler()).toEqual([9]);
  }, 60000);
});

const oteyeGec = async () => {
  fireEvent.click(within(screen.getByRole('complementary', { name: 'Sıradaki' })).getAllByText(/UE-DENEME-62/)[0]!);
  fireEvent.click(await screen.findByRole('button', { name: 'Bu işe geç' }, uzun));
  const devam = await waitFor(() => { const b = screen.queryByRole('button', { name: 'Devam etsin, geç' }); expect(b !== null || /Deneme parça 62/.test(baslik() ?? '')).toBe(true); return b; }, uzun);
  if (devam) fireEvent.click(devam);
  await ekrandaki(62);
};
describe('5148: tuşun işi ekranda değişince', () => {
  it('çalışan öteki işe geçer geçmez basılan İyi +1 sayım yazmaz; kilit bitince o işe yazar', async () => {
    const { kayitlar } = await ac('running');
    fireEvent.click(within(screen.getByRole('complementary', { name: 'Sıradaki' })).getAllByText(/UE-DENEME-62/)[0]!);
    fireEvent.click(await screen.findByRole('button', { name: 'Bu işe geç' }, uzun));
    let basildi = 0;
    const g = new MutationObserver(() => { if (basildi > 0 || !/Deneme parça 62/.test(baslik() ?? '')) return; basildi++; fireEvent.click(screen.getByRole('button', { name: 'İyi +1' })); });
    g.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
    const soru = screen.queryByRole('dialog', { name: 'Çalışan iş ne olsun?' });
    if (soru) fireEvent.click(within(soru).getByRole('button', { name: 'Devam etsin, geç' }));
    await waitFor(() => { expect(basildi).toBe(1); }, uzun);
    g.disconnect();
    await waitFor(() => { expect(document.querySelector('.tc-ie-buyuk:not([data-kilitli])')).not.toBeNull(); }, uzun);
    expect(kayitlar('counts')).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'İyi +1' }));
    await waitFor(() => { expect(kayitlar('counts').map((x) => [x.pkgId, x.delta])).toEqual([['tmi-ie-62', 1]]); }, uzun);
  }, 40000);

  it('neden penceresi açıkken öteki cihaz işi duraklatırsa seçilen neden duruş yazmaz, söylenir', async () => {
    const { kayitlar, otekiCihaz } = await ac('running');
    fireEvent.click(screen.getByRole('button', { name: 'Durdur' }));
    await screen.findByRole('dialog', { name: 'Neden durdu?' }, uzun);
    otekiCihaz(61, 'paused');
    await waitFor(() => { expect(document.querySelector('.tc-ie-bant')?.getAttribute('data-durum')).not.toBe('calisiyor'); }, { timeout: 15000 });
    const neden = await waitFor(() => { const b = document.querySelector('.tc-ay1-neden:not([data-kilitli])'); expect(b).not.toBeNull(); return b!; }, uzun);
    fireEvent.click(neden);
    expect((await screen.findAllByText('Ekrandaki iş ya da durumu değişti; duruş yazılmadı', undefined, uzun)).length).toBeGreaterThan(0);
    await act(async () => { await new Promise((r) => { setTimeout(r, 300); }); });
    expect(kayitlar('events').filter((x) => x.state === 'stopped')).toEqual([]);
  }, 40000);

  it('Son parça toplu girişten yazılmaz, tek parçadan yazılır; öteki işe geçince silinir', async () => {
    await ac('running');
    const son = () => [...document.querySelectorAll('.tc-ie-olculer > div')].find((x) => x.querySelector('dt')?.textContent === 'Son parça')?.querySelector('dd')?.firstChild?.textContent;
    const iyi = () => document.querySelector('.tc-ie-sayi > b')?.textContent;
    const bekle = () => act(async () => { await new Promise((r) => { setTimeout(r, 700); }); });
    await bekle();
    fireEvent.click(screen.getByRole('button', { name: 'Toplu giriş' }));
    const p = within(await screen.findByRole('dialog', { name: 'Toplu giriş' }, uzun));
    fireEvent.change(p.getByLabelText('Toplu sağlam'), { target: { value: '10' } });
    fireEvent.click(p.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(iyi()).toBe('13'); }, uzun);
    expect(son()).toBe('—');
    await bekle();
    fireEvent.click(screen.getByRole('button', { name: 'İyi +1' }));
    await waitFor(() => { expect(iyi()).toBe('14'); }, uzun);
    expect(son()).toMatch(/^\d+:\d\d$/);
    await oteyeGec();
    expect(son()).toBe('—');
  }, 40000);
});
