import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HataliCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { arkonAc, OPERATOR, sunucuKur, type Deneme, type Istek } from '../test-ortak.tsx';

// 4870 T3a: dört sekmede yarım kalan ölçü, okutma, Geri al, kısa ileti ve kaydırma. Paket, ölçü ve adlar uydurmadır.

const boy = (w: number, h = 780) => {
  Object.defineProperty(window, 'innerWidth', { value: w, configurable: true });
  Object.defineProperty(window, 'innerHeight', { value: h, configurable: true });
};
const cevir = (w: number, h: number) => { act(() => { boy(w, h); window.dispatchEvent(new Event('resize')); }); };
beforeEach(() => { boy(360); });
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
const sekme = (ad: string) => within(screen.getByRole('navigation', { name: 'Terminal görünümleri' })).getByRole('button', { name: new RegExp(`^${ad}`) });
const git = async (ad: string) => { fireEvent.click(await waitFor(() => sekme(ad), { timeout: 10000 })); };
const kutu = () => screen.getByLabelText('Ölçülen değer') as HTMLInputElement;
// Ölçü sırası gelmemiş işte satır elle açılır.
const olcuAc = async (nom = 'Ø20') => {
  await git('Resim ve ölçü');
  const satir = await waitFor(() => { const b = [...document.querySelectorAll<HTMLElement>('.tc-ay1-olculer-satir')].find((x) => x.querySelector('b')?.textContent === nom); expect(b).toBeTruthy(); return b!; }, { timeout: 10000 });
  if (satir.getAttribute('aria-expanded') !== 'true') fireEvent.click(satir);
  await waitFor(() => { kutu(); }, { timeout: 5000 });
};
const yaz = (v: string) => { fireEvent.change(kutu(), { target: { value: v } }); };
const olcumler = (l: Istek[]) => l.filter((i) => /\/belgeler\/results\/.*\/yaz$/.test(i.yol)).map((i) => (i.govde as { govde: { meas?: Record<string, { v: number }> } }).govde.meas ?? {});

describe('yarım kalan ölçü (C5, E3, E8)', () => {
  it('sekme değişince, tablet dikten yataya ve geriye dönünce yazılan değer durur; hiçbir şey kaydedilmez', async () => {
    boy(820, 1180);
    const istekler = ac([paket(61)]);
    await olcuAc();
    yaz('20,0');
    await git('Sıradaki');
    expect(screen.queryByLabelText('Ölçülen değer')).toBeNull();
    await git('Resim ve ölçü');
    expect(kutu().value).toBe('20,0');
    cevir(1180, 820);
    expect(document.querySelector('.tc-ay1-genis')).not.toBeNull();
    await waitFor(() => { expect(kutu().value).toBe('20,0'); }, { timeout: 5000 });
    cevir(820, 1180);
    await waitFor(() => { expect(sekme('Resim ve ölçü').getAttribute('aria-current')).toBe('page'); expect(kutu().value).toBe('20,0'); }, { timeout: 5000 });
    expect(olcumler(istekler).every((m) => Object.keys(m).length === 0)).toBe(true);
  }, 40000);

  it('başka işe geçince yarım değer o işe taşınmaz; geri dönünce kendi işinde durur', async () => {
    ac([paket(61), paket(62)]);
    await olcuAc();
    yaz('20,0');
    const gec = async (no: number) => {
      await git('Sıradaki');
      fireEvent.click((await screen.findAllByText(new RegExp(`UE-DENEME-${String(no)}`), { selector: '.tc-ay1-gorunum *' }, { timeout: 5000 }))[0]!);
      const dugme = await screen.findByRole('button', { name: /Bu işe geç/ }, { timeout: 5000 });
      fireEvent.click(dugme);
      const devam = await screen.findByRole('button', { name: 'Devam etsin, geç' }, { timeout: 5000 }).catch(() => null);
      if (devam) fireEvent.click(devam);
      await waitFor(() => { expect(sekme('İşim').getAttribute('aria-current')).toBe('page'); expect(screen.getByRole('button', { name: new RegExp(`^Aktif iş: Deneme parça ${String(no)}`) })).toBeTruthy(); }, { timeout: 8000 });
      await git('Resim ve ölçü');
      await waitFor(() => { expect(document.querySelector('.tc-ay1-resim-isi')?.textContent).toContain(`UE-DENEME-${String(no)}`); }, { timeout: 5000 });
    };
    await gec(62);
    expect(screen.queryByLabelText('Ölçülen değer')).toBeNull();
    await olcuAc();
    expect(kutu().value).toBe('');
    await gec(61);
    expect(kutu().value).toBe('20,0');
  }, 60000);

  it('aynı tablette kişi değişince yarım ölçü öteki kişiye geçmez, eski kişiye de geri gelmez (C21)', async () => {
    const kisi: Deneme = { ...OPERATOR, istasyon: 'IST-1' };
    const istekler = ac([paket(61)], {}, kisi);
    const kisiOl = async (id: number, ad: string) => {
      const once = istekler.filter((i) => i.yol.endsWith('/arkon/ben')).length;
      kisi.kullanici = { ...kisi.kullanici, id, ad };
      act(() => { window.dispatchEvent(new Event('visibilitychange')); });
      await waitFor(() => { expect(istekler.filter((i) => i.yol.endsWith('/arkon/ben')).length).toBeGreaterThan(once); }, { timeout: 5000 });
    };
    await olcuAc();
    yaz('20,0');
    await kisiOl(4, 'Deneme Operator 2');
    await waitFor(() => { expect((screen.queryByLabelText('Ölçülen değer') as HTMLInputElement | null)?.value ?? '').toBe(''); }, { timeout: 5000 });
    await kisiOl(3, 'Deneme Operator');
    await olcuAc();
    expect(kutu().value).toBe('');
    expect(olcumler(istekler).every((m) => Object.keys(m).length === 0)).toBe(true);
  }, 40000);
});

describe('ölçü kutusunda okutma (E4)', () => {
  // Okuyucu tuşları kutuya da düşer: her tuşta hem olay hem değer.
  const okut = (kod: string) => {
    const k = kutu();
    k.focus();
    for (const c of kod) { fireEvent.keyDown(k, { key: c }); fireEvent.change(k, { target: { value: k.value + c } }); }
    fireEvent.keyDown(k, { key: 'Enter' });
  };
  it('okutulan malzeme kartı ölçü olarak yazılmaz; kutu yarım değerine döner ve kart işlenir', async () => {
    const istekler = ac([paket(61)]);
    await olcuAc();
    yaz('20,0');
    await new Promise((r) => setTimeout(r, 300));
    okut('RP:4');
    expect(kutu().value).toBe('20,0');
    expect(document.querySelector('.tc-olcu-soru')).toBeNull();
    // Kart ölçü kutusunda kaybolmaz: terminal onu okutma olarak işler ve sonucunu söyler.
    expect((await screen.findAllByText(/Bu kart bu istasyondaki işlerin kartı değil/, undefined, { timeout: 8000 })).length).toBeGreaterThan(0);
    expect(olcumler(istekler).every((m) => Object.keys(m).length === 0)).toBe(true);
  }, 40000);
});

describe('kısa ileti, Geri al ve kaydırma', () => {
  const ayirCevabi = (n: number, uyari: string | null = null) => {
    const asil = globalThis.fetch;
    vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => (String(adres).endsWith(`/uretim-emirleri/${String(n)}/hatali`)
      ? new Response(JSON.stringify({ kayitId: 3, hedefEmir: { id: 98, emirNo: `UE-DENEME-${String(n)}-K1` }, kolAcildi: true, uyari, karantinaLotu: null, saglamLotu: null } satisfies HataliCevabi), { status: 200 })
      : asil(adres, istek)));
  };
  it('C16: telefonda ayırma kartı "1 adet kaliteye ayrıldı", tamamı Bildirim\'de; resim listesinden ayrılan ölçünün görevi kalkar', async () => {
    const olcum = { v: 20.3, ok: false, who: 'op', cnt: 3, at: Date.now() - 1000 };
    ac([paket(61)], { meas: { 1: olcum } });
    ayirCevabi(61);
    await waitFor(() => { expect(document.querySelector('.tc-ay1-simdi')?.textContent).toContain('Ölçü sınır dışı · Ø20'); }, { timeout: 10000 });
    await olcuAc();
    fireEvent.change(await screen.findByRole('combobox'), { target: { value: 'g1' } });
    yaz('20,4');
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await new Promise((r) => setTimeout(r, 600));
    fireEvent.click(screen.getByRole('button', { name: 'Doğru, parçayı ayır' }));
    const p = within(await screen.findByRole('dialog', { name: 'Hatalı parça' }));
    fireEvent.click(p.getByRole('radio', { name: /Takım kırılması/ }));
    fireEvent.click(p.getByRole('button', { name: /Kaliteye ayır/ }));
    const kart = await waitFor(() => { const e = document.querySelector('.tc-ay1-yuzen-kart .tc-ay1-yuzen-metin'); expect(e?.textContent).toBe('1 adet kaliteye ayrıldı'); return e!; }, { timeout: 8000 });
    expect(kart).toBeTruthy();
    await git('İşim');
    await waitFor(() => { expect(document.querySelector('.tc-ay1-simdi')?.textContent ?? '').not.toContain('sınır dışı · Ø20'); }, { timeout: 8000 });
    await git('Bildirim');
    expect((await screen.findByRole('table', { name: 'İşin bildirimleri' })).textContent).toMatch(/kaliteye ayrıldı · kol UE-DENEME-61-K1 · karar kalitede/);
  }, 40000);

  it('C14: Bildirim\'de Geri al yalnız listededir; öteki sekmelerde yalnız çubuğun üstünde', async () => {
    ac([paket(61, { plan: [] })]);
    fireEvent.click(await waitFor(() => { const b = within(screen.getByRole('group', { name: 'İş eylemleri' })).getByRole('button', { name: 'İyi +1' }) as HTMLButtonElement; expect(b.disabled).toBe(false); return b; }, { timeout: 10000 }));
    await screen.findByRole('button', { name: /^Geri al/ }, { timeout: 5000 });
    for (const ad of ['Sıradaki', 'Resim ve ölçü', 'Bildirim']) { await git(ad); expect(screen.getAllByRole('button', { name: /^Geri al/ }), ad).toHaveLength(1); }
    expect(document.querySelector('.tc-ay1-alt > .tc-ay1-geri-al')).toBeNull();
  }, 40000);

  it.each([['duraklamış', 'paused', false], ['çalışan', 'running', true]] as const)('C11: Çağır üst çubuktayken ileti kartının yeri alttaki alandır, alttaki çubuktayken üst çubuktur; hiç iki yer olmaz (%s işte)', async (_ad, state, ustte) => {
    ac([paket(61)], { state });
    const kabukta = () => [...document.querySelectorAll('.tc-ay1-yuzen-yuva')].map((e) => !!e.closest('.tc-ay1-alt'));
    await screen.findByRole('button', { name: ustte ? 'Durdur' : 'Sorun bildir' }, { timeout: 10000 });
    expect([kabukta(), !!screen.queryByRole('button', { name: 'Çağır' })]).toEqual([[ustte], ustte]);
    for (const ad of ['Resim ve ölçü', 'Sıradaki', 'Bildirim']) { await git(ad); expect([ad, kabukta(), !!screen.queryByRole('button', { name: 'Çağır' })]).toEqual([ad, [true], true]); }
  }, 40000);

  it('görünüm değişince sayfa başından açılır', async () => {
    ac([paket(61)]);
    await git('Sıradaki');
    const ust = document.querySelector('.tc-ay1-gorunum')!.parentElement!;
    ust.scrollTop = 200;
    await git('Bildirim');
    expect(ust.scrollTop).toBe(0);
  }, 40000);
});

describe('öteki sekmede görev (C13, E3)', () => {
  const cubuk = () => screen.getByRole('group', { name: 'Şimdiki iş' });
  const gorevYazisi = () => cubuk().querySelector('.tc-ay1-mini-gorev')?.textContent ?? null;

  it('Resim\'deyken ölçüm sırası gelince sekme değişmez, yarım değer durur; çubuk görevi yazar', async () => {
    ac([paket(61, { samp: [{ id: 'n1', when: 'every', n: 4, who: ['op'], items: [1] }] })]);
    await olcuAc();
    yaz('20,0');
    expect(gorevYazisi()).toBeNull();
    fireEvent.click(await waitFor(() => { const b = within(cubuk()).getByRole('button', { name: 'İyi +1' }) as HTMLButtonElement; expect(b.disabled).toBe(false); return b; }, { timeout: 10000 }));
    await waitFor(() => { expect(gorevYazisi()).toMatch(/Ø20/); }, { timeout: 8000 });
    expect(sekme('Resim ve ölçü').getAttribute('aria-current')).toBe('page');
    expect(kutu().value).toBe('20,0');
  }, 40000);

  it('çubuk en öncelikli görevin adını ve İşim\'deki kadar "+N" yazar; İşim\'de çubuk yoktur', async () => {
    const olcum = (v: number) => ({ v, ok: false, who: 'op', cnt: 3, at: Date.now() - 1000 });
    ac([paket(61, { samp: [] })], { meas: { 1: olcum(20.3), 2: olcum(8.4) } });
    const daha = await screen.findByRole('button', { name: /görev daha/ }, { timeout: 10000 });
    const n = /\d+/.exec(daha.getAttribute('aria-label') ?? daha.textContent ?? '')?.[0];
    expect(Number(n)).toBeGreaterThan(0);
    expect(screen.queryByRole('group', { name: 'Şimdiki iş' })).toBeNull();
    await git('Bildirim');
    await waitFor(() => { expect(gorevYazisi()).toBe(`Ölçü sınır dışı · Ø20+${String(n)}`); }, { timeout: 10000 });
  }, 40000);

  it('E6: dosyası ve ölçü planı olmayan işte Resim sekmesi kalır, nedenini yazar', async () => {
    ac([paket(61, { plan: [], samp: [] })]);
    await git('Resim ve ölçü');
    expect(await screen.findByText(/resmi ve ölçü planı yok/, undefined, { timeout: 10000 })).toBeTruthy();
  }, 40000);

  it('E8: yarım toplu giriş tablet dikten yataya dönünce durur', async () => {
    boy(820, 1180);
    ac([paket(61, { plan: [], samp: [] })]);
    const pencere = () => screen.queryByRole('dialog', { name: 'Toplu giriş' });
    const saglam = () => within(pencere()!).getByLabelText('Toplu sağlam') as HTMLInputElement;
    fireEvent.click((await screen.findAllByRole('button', { name: 'Toplu giriş' }, { timeout: 10000 }))[0]!);
    fireEvent.change(await waitFor(() => saglam()), { target: { value: '7' } });
    cevir(1180, 820);
    await waitFor(() => { expect(document.querySelector('.tc-ay1-genis')).not.toBeNull(); expect(saglam().value).toBe('7'); }, { timeout: 5000 });
  }, 40000);

  it.each([['telefonda', 360, 780], ['geniş ekranda', 1280, 800]] as const)('kaydedilen toplu giriş geri gelmez: pencere boş açılır, aynı adet ikinci kez yazılamaz; kaydedilmeyen durur (5032, %s)', async (_ad, w, h) => {
    boy(w, h);
    const istekler = ac([paket(61, { plan: [], samp: [] })]);
    const iyiler = () => istekler.filter((i) => /\/belgeler\/results\/.*\/yaz$/.test(i.yol)).map((i) => (i.govde as { govde: { good?: number } }).govde.good);
    const pencere = () => screen.queryByRole('dialog', { name: 'Toplu giriş' });
    const pencereAc = async () => {
      // İşin kaydı okunana dek düğme kapalı çizilir; kapalı düğmeye basış yok sayılır.
      const dugme = await waitFor(() => {
        const d = screen.getAllByRole('button', { name: 'Toplu giriş' })[0] as HTMLButtonElement;
        expect(d.disabled).toBe(false);
        return d;
      }, { timeout: 10000 });
      fireEvent.click(dugme);
      return within(await screen.findByRole('dialog', { name: 'Toplu giriş' }));
    };
    const deger = (p: Awaited<ReturnType<typeof pencereAc>>) => (p.getByLabelText('Toplu sağlam') as HTMLInputElement).value;
    let p = await pencereAc();
    fireEvent.change(p.getByLabelText('Toplu sağlam'), { target: { value: '7' } });
    fireEvent.click(p.getByRole('button', { name: 'Kapat' }));
    p = await pencereAc();
    expect(deger(p)).toBe('7');
    fireEvent.click(p.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(pencere()).toBeNull(); });
    await waitFor(() => { expect(iyiler()).toContain(10); }, { timeout: 10000 });
    p = await pencereAc();
    expect([deger(p), (p.getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement).disabled]).toEqual(['', true]);
    expect(iyiler()).not.toContain(17);
  }, 40000);

  it('C11: geniş ekranda Çağır iş çalışırken de iş yokken de bir dokunuşta açılır', async () => {
    for (const isler of [[paket(61)], []]) {
      boy(1280, 800);
      ac(isler);
      fireEvent.click(await screen.findByRole('button', { name: 'Çağır' }, { timeout: 10000 }));
      expect(await screen.findByRole('dialog', { name: 'Kimi çağıralım?' }, { timeout: 5000 })).toBeTruthy();
      cleanup(); window.localStorage.clear(); window.sessionStorage.clear();
    }
  }, 40000);
});
