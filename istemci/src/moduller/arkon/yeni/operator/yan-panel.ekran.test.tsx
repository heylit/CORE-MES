import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { arkonAc, OPERATOR, sunucuKur, type Deneme, type Istek } from '../test-ortak.tsx';

// 4870 T3b: geniş ekranda sağda açık duran panel (C2, C10, C18-C21). Paket, ölçü ve adlar uydurmadır.

const boy = (w: number, h = 780) => {
  Object.defineProperty(window, 'innerWidth', { value: w, configurable: true });
  Object.defineProperty(window, 'innerHeight', { value: h, configurable: true });
};
const cevir = (w: number, h: number) => { act(() => { boy(w, h); window.dispatchEvent(new Event('resize')); }); };
beforeEach(() => { boy(1280, 800); });
afterEach(() => {
  cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); window.localStorage.clear(); window.sessionStorage.clear();
  Reflect.deleteProperty(window, 'innerWidth'); Reflect.deleteProperty(window, 'innerHeight');
});

const TESIS = { wcs: [{ id: 'TAL', name: 'Deneme merkez' }], sts: [{ id: 'IST-1', name: 'Deneme tezgah', wc: 'TAL', t: 'cnc' }], mcs: [] };
const PLAN = [{ id: 1, nom: 'Ø20', tol: '±0.05', min: 19.95, max: 20.05, tool: 'Kumpas', m: 'man', x: 0, y: 0 }, { id: 2, nom: 'Ø8', tol: '±0.1', min: 7.9, max: 8.1, tool: 'Kumpas', m: 'man', x: 0, y: 0 }];
const OPERATOR_OLCER = [{ id: 'n1', when: 'every', n: 5, who: ['op'], items: [1, 2] }];
const paket = (n: number, ek: object = {}) => ({
  id: `tmi-ie-${String(n)}`, no: `UE-DENEME-${String(n)}`, opType: 'cnc', st: {}, partNo: 'DN-1', part: `Deneme parça ${String(n)}`, rev: 'A', op: 'Op 10 · Torna', machine: 'IST-1',
  target: 20, cycle: 30, due: '', priority: 'normal', material: '', note: '', files: [], primary: '', plan: PLAN, samp: OPERATOR_OLCER, steps: [], tmi: { emirId: n, isEmriId: n, hatali: 0, saglam: 3 }, seq: n,
  status: 'published', version: 1, dirty: false, createdAt: n, updatedAt: n + 1, publishedAt: n + 1, by: 'Deneme', ...ek,
});
const ac = (paketler: ReturnType<typeof paket>[], ilk: Record<string, unknown> = {}, kisi: Deneme = { ...OPERATOR, istasyon: 'IST-1' }): Istek[] => {
  const istekler = sunucuKur(kisi, { belgeler: {
    pkgs: paketler.map((p) => ({ kimlik: p.id, surum: 1, govde: p })),
    results: paketler.map((p, i) => ({ kimlik: p.id, surum: 1, govde: { id: p.id, no: p.no, state: i === 0 ? 'running' : 'queued', good: 3, scrap: 0, meas: {}, pins: [], at: Date.now() + (i === 0 ? 1 : 0), ...(i === 0 ? ilk : {}) } })),
    gauges: [{ kimlik: 'g1', surum: 1, govde: { id: 'g1', no: 'K-01', type: 'Kumpas', last: Date.now(), interval: 365 } }],
    kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }, { kimlik: 'scraps', surum: 1, govde: { v: [{ code: 'TK', l: 'Takım kırılması' }] } }],
  } });
  arkonAc('/uretim-terminali');
  return istekler;
};
const panel = (ad?: string) => screen.queryByRole('complementary', ad ? { name: ad } : undefined);
const ritim = (ad: string) => within(screen.getByRole('navigation', { name: 'Açılır sekmeler' })).getByRole('button', { name: new RegExp(`^${ad}`) });
const panelGelsin = (ad: string) => waitFor(() => { const p = panel(ad); expect(p).not.toBeNull(); return p!; }, { timeout: 10000 });
const kutular = () => screen.queryAllByLabelText('Ölçülen değer') as HTMLInputElement[];
const olcuAc = async (nom = 'Ø20') => {
  const satir = await waitFor(() => { const b = [...document.querySelectorAll<HTMLElement>('.tc-ay1-olculer-satir')].find((x) => x.querySelector('b')?.textContent === nom); expect(b).toBeTruthy(); return b!; }, { timeout: 10000 });
  if (satir.getAttribute('aria-expanded') !== 'true') fireEvent.click(satir);
  await waitFor(() => { expect(kutular()).toHaveLength(1); }, { timeout: 5000 });
};

describe('sağdaki panel (C2, C10)', () => {
  it('ölçü planı olan işte Resim ve ölçü ile açık başlar; rıhtım görünümü değiştirir, pencere açılmaz', async () => {
    ac([paket(61)]);
    await panelGelsin('Resim ve ölçü');
    for (const [dugme, ad] of [['Sıradaki', 'Sıradaki'], ['Bildirim', 'Bildirim'], ['Resim ve ölçü', 'Resim ve ölçü']] as const) {
      fireEvent.click(ritim(dugme));
      await panelGelsin(ad);
      expect([dugme, ritim(dugme).getAttribute('aria-pressed'), screen.queryByRole('dialog')]).toEqual([dugme, 'true', null]);
    }
  }, 40000);

  it('resmi ve ölçü planı olmayan işte Sıradaki açılır; bu, cihazdaki seçimi değiştirmez', async () => {
    ac([paket(61, { plan: [], samp: [] })]);
    await panelGelsin('Sıradaki');
    expect(Object.entries(window.localStorage).filter(([k]) => k.includes('yanPanel'))).toEqual([]);
  }, 40000);

  it('kapatılınca kapalı kalır ve bugünkü pencere açılır; seçim cihazda hatırlanır', async () => {
    ac([paket(61)]);
    fireEvent.click(within(await panelGelsin('Resim ve ölçü')).getByRole('button', { name: 'Paneli kapat' }));
    expect(panel()).toBeNull();
    fireEvent.click(ritim('Sıradaki'));
    const pencere = await screen.findByRole('dialog', undefined, { timeout: 5000 });
    expect(panel()).toBeNull();
    fireEvent.click(within(pencere).getAllByRole('button', { name: 'Kapat' })[0]!);
    cleanup();
    ac([paket(61)]);
    const ac2 = await screen.findByRole('button', { name: 'Paneli aç' }, { timeout: 10000 });
    expect(panel()).toBeNull();
    fireEvent.click(ac2);
    await panelGelsin('Resim ve ölçü');
  }, 40000);

  it('dar kalan geniş ekranda panel yoktur, düğmesi de yoktur', async () => {
    boy(1024, 768);
    ac([paket(61)]);
    await waitFor(() => { ritim('Talimatlar'); }, { timeout: 10000 });
    expect([panel(), screen.queryByRole('button', { name: 'Paneli aç' })]).toEqual([null, null]);
  }, 40000);
});

describe('panelde ölçü (C18, C19, C21)', () => {
  it('Ölç görevi paneldeki ölçüyü açar, pencere açmaz; panel kapalıyken pencere açılır', async () => {
    ac([paket(61, { samp: [{ id: 'n1', when: 'every', n: 1, who: ['op'], items: [1] }] })]);
    await panelGelsin('Resim ve ölçü');
    fireEvent.click(ritim('Sıradaki'));
    await panelGelsin('Sıradaki');
    fireEvent.click(await screen.findByRole('button', { name: /^Ölç$/ }, { timeout: 10000 }));
    const p = await panelGelsin('Resim ve ölçü');
    await waitFor(() => { expect(within(p).getAllByLabelText('Ölçülen değer')).toHaveLength(1); }, { timeout: 5000 });
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(within(p).getByRole('button', { name: 'Paneli kapat' }));
    fireEvent.click(await screen.findByRole('button', { name: /^Ölç$/ }, { timeout: 5000 }));
    expect(await screen.findByRole('dialog', { name: /UE-DENEME-61/ }, { timeout: 5000 })).toBeTruthy();
  }, 40000);

  it('başka işe bakılırken Ölç, ekrandaki işin ölçüsünü açar', async () => {
    ac([paket(61, { samp: [{ id: 'n1', when: 'every', n: 1, who: ['op'], items: [1] }] }), paket(62)]);
    await panelGelsin('Resim ve ölçü');
    fireEvent.click(ritim('Sıradaki'));
    const p = await panelGelsin('Sıradaki');
    fireEvent.click(await within(p).findByText('UE-DENEME-62', undefined, { timeout: 5000 }));
    await within(p).findAllByRole('button', { name: /Ekrandaki(ne|) ?.*dön/ }, { timeout: 5000 });
    fireEvent.click(await screen.findByRole('button', { name: /^Ölç$/ }, { timeout: 5000 }));
    const olcu = await panelGelsin('Resim ve ölçü');
    await waitFor(() => { expect(within(olcu).getAllByLabelText('Ölçülen değer')).toHaveLength(1); }, { timeout: 5000 });
  }, 40000);

  it('panelde ölçü yazılırken yeni ölçünün sırası gelirse yazılan ölçü yerinde kalır', async () => {
    ac([paket(61, { samp: [{ id: 'n1', when: 'every', n: 5, who: ['op'], items: [1] }, { id: 'n2', when: 'every', n: 1, who: ['op'], items: [2] }] })], { good: 4 });
    await panelGelsin('Resim ve ölçü');
    await olcuAc('Ø8');
    fireEvent.change(kutular()[0]!, { target: { value: '8,0' } });
    fireEvent.click(screen.getByRole('button', { name: /İyi \+1/ }));
    await screen.findAllByText(/Ölçüm sırası sende/, undefined, { timeout: 5000 });
    const acik = [...document.querySelectorAll('.tc-ay1-olculer-satir[aria-expanded="true"] b')].map((b) => b.textContent);
    expect([acik, kutular().map((k) => k.value)]).toEqual([['Ø8'], ['8,0']]);
  }, 40000);

  it('pencereye alınca panel çizilmez; giriş tek yerdedir ve yarım değer gidiş dönüşte durur', async () => {
    ac([paket(61)]);
    const p = await panelGelsin('Resim ve ölçü');
    await olcuAc();
    fireEvent.change(kutular()[0]!, { target: { value: '20,0' } });
    fireEvent.click(within(p).getByRole('button', { name: 'Pencerede aç' }));
    const pencere = await screen.findByRole('dialog', { name: /UE-DENEME-61/ }, { timeout: 5000 });
    expect(panel()).toBeNull();
    fireEvent.click(within(pencere).getAllByRole('button', { name: 'Kapat' })[0]!);
    await panelGelsin('Resim ve ölçü');
    await waitFor(() => { expect(kutular().map((k) => k.value)).toEqual(['20,0']); }, { timeout: 5000 });
  }, 40000);

  it('dike dönünce panelin görünümü sekme olur, geri dönünce panele gelir; yarım değer durur', async () => {
    ac([paket(61)]);
    await panelGelsin('Resim ve ölçü');
    await olcuAc();
    fireEvent.change(kutular()[0]!, { target: { value: '20,0' } });
    fireEvent.click(ritim('Sıradaki'));
    await panelGelsin('Sıradaki');
    cevir(820, 1180);
    const sekmeler = await screen.findByRole('navigation', { name: 'Terminal görünümleri' }, { timeout: 5000 });
    expect(within(sekmeler).getByRole('button', { name: /^Sıradaki/ }).getAttribute('aria-current')).toBe('page');
    fireEvent.click(within(sekmeler).getByRole('button', { name: /^Resim ve ölçü/ }));
    cevir(1280, 800);
    await panelGelsin('Resim ve ölçü');
    await waitFor(() => { expect(kutular().map((k) => k.value)).toEqual(['20,0']); }, { timeout: 5000 });
  }, 40000);

  it('uzak moddan dönünce panelin görünümü ve yarım değer durur', async () => {
    ac([paket(61)]);
    await panelGelsin('Resim ve ölçü');
    await olcuAc();
    fireEvent.change(kutular()[0]!, { target: { value: '20,0' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Uzak mod' })[0]!);
    const uzak = await screen.findByRole('dialog', { name: 'Uzak mod' }, { timeout: 5000 });
    fireEvent.pointerDown(uzak);
    fireEvent.click(uzak);
    await waitFor(() => { expect(screen.queryByRole('dialog', { name: 'Uzak mod' })).toBeNull(); }, { timeout: 5000 });
    await panelGelsin('Resim ve ölçü');
    await waitFor(() => { expect(kutular().map((k) => k.value)).toEqual(['20,0']); }, { timeout: 5000 });
  }, 40000);
});
