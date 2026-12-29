import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { HataliCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { arkonAc, OPERATOR, sunucuKur, type Istek } from '../test-ortak.tsx';
import { CAKISMA_OLAYI } from '../../../../../../arkon/web/src/data/cakisma.ts';

// 4870 T2: "Şimdi" satırından görev yapma ve tek ileti yeri. Paket, ölçü ve adlar uydurmadır.

afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.localStorage.clear(); window.sessionStorage.clear(); });

const TESIS = { wcs: [{ id: 'TAL', name: 'Deneme merkez' }], sts: [{ id: 'IST-1', name: 'Deneme tezgah', wc: 'TAL', t: 'cnc' }], mcs: [] };
const PLAN = [{ id: 1, nom: 'Ø20', tol: '±0.05', min: 19.95, max: 20.05, tool: 'Kumpas', m: 'man', x: 0, y: 0 }, { id: 2, nom: 'Ø8', tol: '±0.1', min: 7.9, max: 8.1, tool: 'Kumpas', m: 'man', x: 0, y: 0 }];
const paket = (id: number, ek: object = {}) => ({
  id: `tmi-ie-${String(id)}`, no: `UE-DENEME-${String(id)}`, opType: 'cnc', st: {}, partNo: 'DN-1', part: 'Deneme parça', rev: 'A', op: 'Op 10 · Torna', machine: 'IST-1',
  target: 20, cycle: 30, due: '', priority: 'normal', material: '', note: '', files: [], primary: '', plan: [], steps: [], tmi: { emirId: id, isEmriId: id, hatali: 0, saglam: 3 },
  status: 'published', version: 1, dirty: false, createdAt: 1, updatedAt: 2, publishedAt: 2, by: 'Deneme', ...ek,
});
const ac = (paketler: ReturnType<typeof paket>[], ek: Record<string, unknown> = {}): Istek[] => {
  const istekler = sunucuKur({ ...OPERATOR, istasyon: 'IST-1' }, { belgeler: {
    pkgs: paketler.map((p) => ({ kimlik: p.id, surum: 1, govde: p })),
    results: paketler.map((p, i) => ({ kimlik: p.id, surum: 1, govde: { id: p.id, no: p.no, state: i === 0 ? 'running' : 'queued', good: 3, scrap: 0, meas: {}, pins: [], at: Date.now(), ...(i === 0 ? ek : {}) } })),
    kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }, { kimlik: 'scraps', surum: 1, govde: { v: [{ code: 'TK', l: 'Takım kırılması' }] } }],
  } });
  arkonAc('/uretim-terminali');
  return istekler;
};
const satir = () => document.querySelector<HTMLElement>('.tc-ay1-simdi');
const sayi = () => document.querySelector('.tc-ie-sayi > b')?.textContent;
const geriAl = () => document.querySelector<HTMLElement>('.tc-ie-sayac .tc-ie-geri');
const uyar = (msg: string) => { act(() => { window.dispatchEvent(new CustomEvent(CAKISMA_OLAYI, { detail: { msg } })); }); };
const artiBas = async () => {
  await waitFor(() => { expect(sayi()).toBe('3'); }, { timeout: 10000 });
  fireEvent.click(await waitFor(() => { const b = screen.getByRole('button', { name: 'İyi +1' }) as HTMLButtonElement; expect(b.disabled).toBe(false); return b; }, { timeout: 10000 }));
  await waitFor(() => { expect(sayi()).toBe('4'); expect(geriAl()).not.toBeNull(); }, { timeout: 5000 });
};

describe('Şimdi satırından sınır dışı parça (4870 T2)', () => {
  it('"Parçayı ayır" ölçüyü yazan Hatalı penceresini açar; ayrılınca aynı parçanın iki ölçüsü de kapanır ve satır kalkar', async () => {
    const olcum = (v: number) => ({ v, ok: false, who: 'op', cnt: 3, at: Date.now() - 1000 });
    const istekler = ac([paket(61, { plan: PLAN })], { meas: { 1: olcum(20.3), 2: olcum(8.4) } });
    const asil = globalThis.fetch;
    let gonderim = 0;
    vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => {
      if (!String(adres).endsWith('/uretim-emirleri/61/hatali')) return asil(adres, istek);
      gonderim++;
      return new Response(JSON.stringify({ kayitId: 3, hedefEmir: { id: 98, emirNo: 'UE-DENEME-61-K1' }, kolAcildi: true, uyari: null, karantinaLotu: null, saglamLotu: null } satisfies HataliCevabi), { status: 200 });
    });
    await waitFor(() => { expect(satir()?.textContent).toContain('Ölçü sınır dışı · Ø20'); }, { timeout: 10000 });
    // Kalan görevler "+N" ile aynı düğmelerle açılır.
    fireEvent.click(within(satir()!).getByRole('button', { name: /görev daha/ }));
    const liste = await screen.findByRole('dialog', { name: /^Yapılacaklar/ });
    expect(liste.textContent).toContain('Ölçü sınır dışı · Ø8');
    fireEvent.click(within(liste).getAllByRole('button', { name: 'Parçayı ayır' })[0]!);
    const p = within(await screen.findByRole('dialog', { name: 'Hatalı parça' }));
    expect(p.getByText(/Ø20: 20,3/)).toBeTruthy();
    expect((p.getByRole('textbox', { name: 'Not' }) as HTMLInputElement).value).toContain('Ø20: 20,3');
    expect(screen.queryByRole('dialog', { name: /^Yapılacaklar/ })).toBeNull();
    fireEvent.click(p.getByRole('radio', { name: /Takım kırılması/ }));
    fireEvent.click(p.getByRole('button', { name: /Kaliteye ayır/ }));
    await waitFor(() => { expect(gonderim).toBe(1); }, { timeout: 8000 });
    await waitFor(() => { expect(satir()?.textContent ?? '').not.toContain('sınır dışı'); }, { timeout: 8000 });
    type Belge = { olcuIzleri?: Record<string, { ad: string; v: number; neden: string }> };
    const izler = () => Object.values(istekler.filter((i) => i.yol === '/arkon/belgeler/results/tmi-ie-61/yaz').map((i) => (i.govde as { govde: Belge }).govde).at(-1)?.olcuIzleri ?? {});
    await waitFor(() => { expect(izler().map((x) => [x.ad, x.v, x.neden])).toEqual([['Ø20', 20.3, 'ayrildi'], ['Ø8', 8.4, 'ayrildi']]); }, { timeout: 8000 });
  }, 40000);
});

describe('Şimdi satırı: ilgisiz ölçü ve hazırlık maddesi (4870 T2)', () => {
  it('düz "Hatalı" ve vazgeçilen pencere hiçbir ölçüyü kapatmaz; "Parçayı ayır" yalnız seçilen ölçünün parçasını kapatır', async () => {
    const olcum = (v: number, cnt: number) => ({ v, ok: false, who: 'op', cnt, at: Date.now() - 10_000 + cnt * 1000 });
    ac([paket(66, { plan: PLAN })], { meas: { 1: olcum(20.3, 1), 2: olcum(8.4, 2) } });
    const asil = globalThis.fetch;
    let gonderim = 0;
    vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => {
      if (!String(adres).endsWith('/uretim-emirleri/66/hatali')) return asil(adres, istek);
      gonderim++;
      return new Response(JSON.stringify({ kayitId: gonderim, hedefEmir: { id: 98, emirNo: 'UE-DENEME-66-K1' }, kolAcildi: false, uyari: null, karantinaLotu: null, saglamLotu: null } satisfies HataliCevabi), { status: 200 });
    });
    const pencere = async () => within(await screen.findByRole('dialog', { name: 'Hatalı parça' }));
    const ayir = async (kacinci: number) => {
      const p = await pencere();
      fireEvent.click(p.getByRole('radio', { name: /Takım kırılması/ }));
      fireEvent.click(p.getByRole('button', { name: /Kaliteye ayır/ }));
      await waitFor(() => { expect(gonderim).toBe(kacinci); expect(screen.queryByRole('dialog', { name: 'Hatalı parça' })).toBeNull(); }, { timeout: 8000 });
      await new Promise((r) => setTimeout(r, 300));
    };
    const acikGorevler = async () => {
      const cok = within(satir()!).queryByRole('button', { name: /görev daha/ });
      if (!cok) return satir()!.textContent ?? '';
      fireEvent.click(cok);
      const l = await screen.findByRole('dialog', { name: /^Yapılacaklar/ });
      return l.textContent ?? '';
    };
    const ilkDugme = () => within(document.querySelector<HTMLElement>('[role="dialog"]') ?? satir()!).getAllByRole('button', { name: 'Parçayı ayır' })[0]!;
    await waitFor(() => { expect(satir()?.textContent).toContain('Ölçü sınır dışı · Ø20'); }, { timeout: 10000 });
    fireEvent.click(within(satir()!).getByRole('button', { name: 'Parçayı ayır' }));
    fireEvent.click((await pencere()).getByRole('button', { name: 'Vazgeç' }));
    fireEvent.click(await waitFor(() => { const b = screen.getByRole('button', { name: /^Hatalı$/ }) as HTMLButtonElement; expect(b.disabled).toBe(false); return b; }, { timeout: 10000 }));
    expect((await pencere()).queryByText(/Ø20: 20,3/)).toBeNull();
    await ayir(1);
    const acik = await acikGorevler();
    expect([acik.includes('sınır dışı · Ø20'), acik.includes('sınır dışı · Ø8')]).toEqual([true, true]);
    fireEvent.click(ilkDugme());
    expect((await pencere()).getAllByText(/Ø20: 20,3/).length).toBeGreaterThan(0);
    await ayir(2);
    await waitFor(() => { expect(satir()?.textContent).toContain('sınır dışı · Ø8'); }, { timeout: 5000 });
    expect(await acikGorevler()).not.toContain('sınır dışı · Ø20');
  }, 40000);

  it('hazırlık maddesinde "Yapıldı"nın cevabı gelmeden basılan Geri al kaybolmaz: cevaptan sonra gider, madde satıra döner', async () => {
    ac([paket(67)], { state: 'queued' });
    const asil = globalThis.fetch;
    const adim = (tamam: boolean) => [{ id: 1, sira: 1, ad: 'ORN aparatı bağla', aciklama: null, tamam, asama: 'on_hazirlik', zorunlu: true }];
    const giden: unknown[] = [];
    let birak: (r: Response) => void = () => undefined;
    vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => {
      if (String(adres).endsWith('/uretim-emirleri/67/adimlar/1/tamamla')) {
        const g = JSON.parse(String(istek?.body)) as { tamam: boolean };
        giden.push(g);
        return giden.length === 1 ? new Promise<Response>((r) => { birak = r; }) : new Response(JSON.stringify({ adimlar: adim(g.tamam) }), { status: 200 });
      }
      if (/\/uretim-emirleri\/67(\?isEmriId=\d+)?$/.test(String(adres))) return new Response(JSON.stringify({ adimlar: adim(false) }), { status: 200 });
      return asil(adres, istek);
    });
    fireEvent.click(await waitFor(() => { expect(satir()?.textContent).toContain('ORN aparatı bağla'); return within(satir()!).getByRole('button', { name: 'Yapıldı' }); }, { timeout: 10000 }));
    await waitFor(() => { expect(giden).toEqual([{ tamam: true, isEmriId: 67 }]); });
    expect(satir()?.textContent ?? '').not.toContain('ORN aparatı bağla');
    fireEvent.click((await screen.findAllByRole('button', { name: /^Geri al/, hidden: true }))[0]!);
    await waitFor(() => { expect(satir()?.textContent).toContain('ORN aparatı bağla'); });
    expect(giden).toHaveLength(1);
    await act(async () => { birak(new Response(JSON.stringify({ adimlar: adim(true) }), { status: 200 })); await Promise.resolve(); });
    await waitFor(() => { expect(giden).toEqual([{ tamam: true, isEmriId: 67 }, { tamam: false, isEmriId: 67 }]); });
    await new Promise((r) => setTimeout(r, 300));
    expect(satir()?.textContent).toContain('ORN aparatı bağla');
  }, 40000);
});

describe('tek ileti yeri ve Geri al (4870 T2)', () => {
  it('uyarı gelince Geri al yerinde kalır ve son sayımı geri alır; uyarı terminalin üst çubuğundaki karttadır', async () => {
    ac([paket(62)]);
    await artiBas();
    uyar('ORN uyarı');
    const kart = await waitFor(() => { const e = document.querySelector<HTMLElement>('.tc-ay1-yuzen-kart[aria-label="ORN uyarı"]'); expect(e).not.toBeNull(); return e!; });
    expect(kart.closest('.tc-ay1-kabukta')).not.toBeNull();
    fireEvent.click(geriAl()!);
    await waitFor(() => { expect(sayi()).toBe('3'); }, { timeout: 5000 });
    expect(geriAl()).toBeNull();
  }, 40000);

  it('ekrandaki iş değişince önceki işin Geri al\'ı kalkar; öteki işin sayısı değişmez', async () => {
    ac([paket(63), paket(64)]);
    await artiBas();
    fireEvent.click(within(await screen.findByRole('navigation', { name: 'Açılır sekmeler' })).getByRole('button', { name: /^Sıradaki/ }));
    const p = await screen.findByRole('dialog', { name: /^İş ayrıntısı/ }, { timeout: 10000 });
    fireEvent.click(await waitFor(() => { const tr = within(p).getAllByRole('row').find((r) => /UE-DENEME-64/.test(r.textContent ?? '')); expect(tr).toBeTruthy(); return tr!; }, { timeout: 10000 }));
    fireEvent.click(within(p).getByRole('button', { name: 'Bu işe geç' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Devam etsin, geç' }));
    await waitFor(() => { expect(screen.getByRole('region', { name: 'Aktif iş emri', hidden: true }).textContent).toContain('UE-DENEME-64'); }, { timeout: 10000 });
    await waitFor(() => { expect(geriAl()).toBeNull(); });
    expect(screen.queryAllByRole('button', { name: /^Geri al/, hidden: true })).toEqual([]);
    expect(sayi()).toBe('3');
  }, 40000);

  it('"Şimdi" satırının yazdığı ölçüm sırası ayrıca ileti olmaz', async () => {
    ac([paket(65, { plan: PLAN, samp: [{ id: 's1', who: ['op'], items: [1], when: 'every', n: 1 }] })]);
    await waitFor(() => { expect(satir()?.textContent).toContain('Ölçüm sırası sende'); }, { timeout: 10000 });
    await new Promise((r) => setTimeout(r, 600));
    expect([...document.querySelectorAll('.tc-ay1-yuzen-kart')].map((e) => e.getAttribute('aria-label')).filter((m) => /Ölçüm sırası|Zamanı geldi|Numune zamanı/.test(m ?? ''))).toEqual([]);
  }, 40000);
});
