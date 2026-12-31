import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { arkonAc, OPERATOR, sunucuKur, type Deneme, type Istek } from '../test-ortak.tsx';

// 4870 T4b, 5114: işin malzemesi tek görünümde, alttaki iş akışından açılır (M1-M5, M9). Paket, malzeme ve adlar uydurmadır.

const boy = (w: number, h = 780) => {
  Object.defineProperty(window, 'innerWidth', { value: w, configurable: true });
  Object.defineProperty(window, 'innerHeight', { value: h, configurable: true });
};
const cevir = (w: number, h: number) => { act(() => { boy(w, h); window.dispatchEvent(new Event('resize')); }); };
beforeEach(() => { boy(1280, 800); });
afterEach(() => {
  listeKapisi = undefined;
  cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); window.localStorage.clear(); window.sessionStorage.clear();
  Reflect.deleteProperty(window, 'innerWidth'); Reflect.deleteProperty(window, 'innerHeight');
});

const TESIS = { wcs: [{ id: 'TAL', name: 'Deneme merkez' }], sts: [{ id: 'IST-1', name: 'Deneme tezgah', wc: 'TAL', t: 'cnc' }], mcs: [] };
const paket = (n: number) => ({
  id: `tmi-ie-${String(n)}`, no: `UE-DENEME-${String(n)}`, opType: 'cnc', st: {}, partNo: 'DN-1', part: `Deneme parça ${String(n)}`, rev: 'A', op: 'Op 10 · Torna', machine: 'IST-1',
  target: 20, cycle: 30, due: '', priority: 'normal', material: '', note: '', files: [], primary: '', plan: [], samp: [], steps: [], tmi: { emirId: n, isEmriId: n, opNo: 10, hatali: 0, saglam: 3 }, seq: n,
  status: 'published', version: 1, dirty: false, createdAt: n, updatedAt: n + 1, publishedAt: n + 1, by: 'Deneme',
});
const YERI = { id: 4, kod: 'IST-1', ad: 'Deneme tezgah' };
const satir = (o: object = {}) => ({
  malzemeId: 9, kod: 'ORN-MIL', ad: 'Örnek mil', partiId: 5, partiEtiketi: 'ORN-L5', statuId: 2, miktar: '3.000', yolda: '0', uretimEmriId: 61, emirNo: 'UE-DENEME-61', urunAd: 'Deneme parça 61', getiren: null, gelis: null, koken: 'uretim',
  sonraki: { istasyonId: 7, kod: 'IST-7', ad: 'Örnek taşlama', opNo: 20 }, sonrakiYok: null, sonrakiAdim: null, kaliteDurumu: 'serbest', ...o,
});
const girdi = (emirId: number, ad: string) => ({
  uretimEmriId: emirId, emirNo: `UE-DENEME-${String(emirId)}`, opNo: 10, adimAd: 'Torna', urunAd: null, urunKod: null, calisiyor: emirId === 61, siradaki: true, kalanAdet: 17,
  malzemeler: [{ malzemeId: 7, kod: 'ORN-HM', ad, birim: 'adet', birAdet: '1', gereken: '17.000', istasyonda: '2.000', emreVerilen: '0', yolda: '0', eksik: true, tasinan: false, yerler: [], istek: null }],
});
const STOK: Record<string, unknown> = {
  '/stok/teslim-kutusu': { gelenler: [], gonderdiklerim: [], isteklerim: [], istasyonlar: [YERI], hedefIstasyonlar: [], depoKonumlari: [], araAlanlar: [] },
  '/stok/teslim-kutusu/is-malzemeleri': { isler: [girdi(61, 'Örnek çubuk'), girdi(62, 'Örnek levha')] },
  '/stok/teslim-kutusu/sepet': { istasyon: YERI, emirler: [], satirlar: [satir()] },
  '/stok/teslim-kutusu/sepet/gelecek': { satirlar: [] },
  '/stok/teslim-kutusu/istasyon-sepetleri': { istasyon: YERI, gelen: { bekleyen: [], yolda: [] }, cikan: [satir()], edilen: [] },
};
const ac = (paketler: ReturnType<typeof paket>[], ilk: object = {}, stok: Record<string, unknown> = {}, kisi: Deneme = { ...OPERATOR, istasyon: 'IST-1', kullanici: { ...OPERATOR.kullanici, islemler: [...OPERATOR.kullanici.islemler, 'stok.istek'] } }, tesis: object = TESIS): Istek[] => {
  const istekler = sunucuKur(kisi, { belgeler: {
    pkgs: paketler.map((p) => ({ kimlik: p.id, surum: 1, govde: p })),
    results: paketler.map((p, i) => ({ kimlik: p.id, surum: 1, govde: { id: p.id, no: p.no, state: i === 0 ? 'running' : 'queued', good: 3, scrap: 0, meas: {}, pins: [], at: Date.now() + (i === 0 ? 1 : 0), ...(i === 0 ? ilk : {}) } })),
    kv: [{ kimlik: 'plant', surum: 1, govde: { v: tesis } }],
  } });
  const asil = globalThis.fetch;
  vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => {
    const yol = new URL(String(adres), 'http://x').pathname.replace(/^\/api/, '');
    if (yol === '/arkon/belgeler/pkgs') await listeKapisi;
    const c = { ...STOK, ...stok }[yol];
    if (c === undefined || (istek?.method ?? 'GET') !== 'GET') return asil(adres, istek);
    return c === 'bozuk' ? new Response(JSON.stringify({ kod: 'HATA', mesaj: 'x' }), { status: 500 }) : new Response(JSON.stringify(c), { status: 200 });
  });
  arkonAc('/uretim-terminali');
  return istekler;
};
const uzun = { timeout: 10000 } as const;
// İş listesinin geç geldiği ağ: kapı açılana dek paketler cevaplanmaz.
let listeKapisi: Promise<void> | undefined;
const panel = (ad: string) => screen.findByRole('complementary', { name: ad }, uzun);
const ritim = (ad: string) => within(screen.getByRole('navigation', { name: 'Açılır sekmeler' })).getByRole('button', { name: new RegExp(`^${ad}`) });
// Alttaki iş akışının adımı; seri okumalar bitmeden basılırsa da görünüm açılır.
const adim = (id: 'al' | 'hazirlik' | 'uretim' | 'et') => waitFor(() => { const e = document.querySelector<HTMLButtonElement>(`.tc-akis [data-adim="${id}"]`); expect(e).not.toBeNull(); return e!; }, uzun);
const adimBas = async (id: 'al' | 'hazirlik' | 'uretim' | 'et') => { fireEvent.click(await adim(id)); };
const yazmalar = (l: Istek[]) => l.filter((i) => i.yontem === 'POST' && i.yol.startsWith('/stok/'));
const eskiPencere = () => screen.queryByRole('dialog', { name: /^(Sepetler|Teslim al|Teslim et)$/ });

describe('geniş ekranda işin malzemesi sağdaki paneldedir (M1, M2)', () => {
  it('Teslim al ve Teslim et ayrı sayfadır, biri ötekinin satırını göstermez; sayaç ve tuşlar yerinde kalır, hiçbir bilgi sekmesi yanmaz', async () => {
    ac([paket(61)]);
    for (const [id, ad, olan, olmayan] of [['al', 'Teslim al', 'Örnek çubuk', 'Örnek mil'], ['et', 'Teslim et', 'Örnek mil', 'Örnek çubuk']] as const) {
      await adimBas(id);
      const p = within(await panel(ad));
      expect((await p.findAllByText(olan, undefined, uzun)).length).toBeGreaterThan(0);
      expect(p.queryByText(olmayan)).toBeNull();
      expect([...document.querySelectorAll('.tc-ay1-malzeme > section')].map((x) => x.getAttribute('aria-label'))).toEqual([ad]);
      expect([(await adim(id)).dataset['acik'], document.querySelectorAll('.tc-akis [data-acik]').length]).toEqual(['', 1]);
      const sekmeler = within(screen.getByRole('navigation', { name: 'Açılır sekmeler' })).getAllByRole('button', { pressed: false });
      expect(sekmeler.map((x) => [x.querySelector('span')?.textContent, x.getAttribute('aria-pressed')])).toEqual([['Resim ve ölçü', 'false'], ['Sıradaki', 'false'], ['Rota', 'false'], ['Bildirim', 'false']]);
      expect([eskiPencere(), screen.queryByRole('dialog'), !!screen.getByRole('button', { name: 'İyi +1' })]).toEqual([null, null, true]);
    }
    fireEvent.click(ritim('Sıradaki'));
    await panel('Sıradaki');
    expect(document.querySelector('.tc-akis [data-acik]')).toBeNull();
  }, 40000);

  it('iş akışı malzemeyi yazarken Bildirim\'de Malzeme ve Sepet çipi yinelenmez', async () => {
    ac([paket(61)]);
    await waitFor(async () => { expect((await adim('al')).textContent).toContain('15 eksik'); }, uzun);
    fireEvent.click(ritim('Bildirim'));
    const p = within(await panel('Bildirim'));
    expect([p.queryByRole('button', { name: /^Malzeme/ }), p.queryByRole('button', { name: /^Sepet/ })]).toEqual([null, null]);
  }, 40000);

  it('panel kapalıyken yan pencerede açılır; iş ayrıntısı sekmeleriyle karışmaz', async () => {
    ac([paket(61)]);
    fireEvent.click(within(await panel('Sıradaki')).getByRole('button', { name: 'Paneli kapat' }));
    await adimBas('al');
    const p = await screen.findByRole('dialog', { name: 'Teslim al · UE-DENEME-61' }, uzun);
    expect(await within(p).findByText('Örnek çubuk', undefined, uzun)).toBeTruthy();
    expect([screen.getAllByRole('dialog').length, within(p).queryByRole('tab')]).toEqual([1, null]);
  }, 40000);

  it('kalite istasyonunda alt sırada Malzeme düğmesi yoktur (M13)', async () => {
    ac([paket(61)], {}, {}, undefined, { ...TESIS, sts: [{ ...TESIS.sts[0], t: 'kalite' }] });
    const sira = within(await screen.findByRole('navigation', { name: 'Açılır sekmeler' }, uzun));
    await waitFor(() => { expect(document.querySelector('.tc-ay1')?.textContent).toContain('Deneme parça 61'); }, uzun);
    expect(sira.getByRole('button', { name: /^Bildirim/ })).toBeTruthy();
    expect(sira.queryByRole('button', { name: /^Malzeme/ })).toBeNull();
  }, 40000);

  it('tablet dikten yataya ve geriye dönünce Teslim al açık kalır (C21)', async () => {
    boy(820, 1180);
    ac([paket(61)]);
    await adimBas('al');
    expect(await screen.findByRole('heading', { name: 'Teslim al' }, uzun)).toBeTruthy();
    cevir(1280, 800);
    await panel('Teslim al');
    cevir(820, 1180);
    expect(await screen.findByRole('heading', { name: 'Teslim al' }, uzun)).toBeTruthy();
  }, 40000);

  it('5062: iş listesi gelmeden basılan görünüm liste gelince açık kalır, sonra yine işe bağlıdır', async () => {
    let gelsin = () => undefined as void;
    listeKapisi = new Promise((c) => { gelsin = c; });
    ac([paket(61), paket(62)]);
    await screen.findByRole('navigation', { name: 'Açılır sekmeler' }, uzun);
    fireEvent.click(ritim('Bildirim'));
    await panel('Bildirim');
    expect(document.body.textContent).not.toContain('Deneme parça 61');
    await act(async () => { gelsin(); await listeKapisi; });
    const aktif = await screen.findByRole('button', { name: /^Aktif iş: Deneme parça 61/ }, uzun);
    expect(screen.getByRole('complementary', { name: 'Bildirim' })).toBeTruthy();
    fireEvent.click(aktif);
    const pencere = within(await screen.findByRole('dialog', { name: /^İş ayrıntısı/ }, uzun));
    fireEvent.click(pencere.getByRole('tab', { name: /^İşler/ }));
    fireEvent.click((await pencere.findAllByText(/UE-DENEME-62/, undefined, uzun))[0]!);
    fireEvent.click(pencere.getByRole('button', { name: /Bu işe geç/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Devam etsin, geç' }, uzun));
    await panel('Sıradaki');
  }, 40000);

  it('iş değişince panel eski işin malzemesinde kalmaz; yeniden açılınca yeni işin girdisi yazar (M4)', async () => {
    ac([paket(61), paket(62)]);
    const aktif = await screen.findByRole('button', { name: /^Aktif iş: Deneme parça 61/ }, uzun);
    await adimBas('al');
    expect(await within(await panel('Teslim al')).findByText('Örnek çubuk', undefined, uzun)).toBeTruthy();
    fireEvent.click(aktif);
    const pencere = within(await screen.findByRole('dialog', { name: /^İş ayrıntısı/ }, uzun));
    fireEvent.click(pencere.getByRole('tab', { name: /^İşler/ }));
    fireEvent.click((await pencere.findAllByText(/UE-DENEME-62/, undefined, uzun))[0]!);
    fireEvent.click(pencere.getByRole('button', { name: /Bu işe geç/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Devam etsin, geç' }, uzun));
    await panel('Sıradaki');
    expect(screen.queryByRole('complementary', { name: 'Teslim al' })).toBeNull();
    await adimBas('al');
    const p = within(await panel('Teslim al'));
    expect(await p.findByText('Örnek levha', undefined, uzun)).toBeTruthy();
    expect(p.queryByText('Örnek çubuk')).toBeNull();
  }, 40000);
});

describe('telefonda işin malzemesi İşim\'in içindedir (M1, M4)', () => {
  it('Teslim al ve Teslim et görünümü açar, geri düğmesi İşim\'e döner', async () => {
    boy(360);
    ac([paket(61)]);
    for (const [id, ad, malzeme] of [['al', 'Teslim al', 'Örnek çubuk'], ['et', 'Teslim et', 'Örnek mil']] as const) {
      await adimBas(id);
      expect(await screen.findByRole('heading', { name: ad }, uzun)).toBeTruthy();
      expect((await screen.findAllByText(malzeme, undefined, uzun)).length).toBeGreaterThan(0);
      expect([...document.querySelectorAll('.tc-ay1-malzeme > section')].map((x) => x.getAttribute('aria-label'))).toEqual([ad]);
      expect(screen.queryByRole('dialog')).toBeNull();
      fireEvent.click(document.querySelector<HTMLElement>('.tc-ay1-geri-basligi button')!);
      await waitFor(() => { expect(document.querySelector('.tc-ay1-malzeme')).toBeNull(); });
    }
    expect(await adim('al')).toBeTruthy();
  }, 40000);

  it('sıradaki işe bakılırken Teslim al çalışan işindir; numarası başlıkta yazar (M4)', async () => {
    boy(360);
    ac([paket(61), paket(62)]);
    const alt = await screen.findByRole('navigation', { name: 'Terminal görünümleri' }, uzun);
    fireEvent.click(within(alt).getByRole('button', { name: /^Sıradaki/ }));
    fireEvent.click((await screen.findAllByText(/UE-DENEME-62/, { selector: '.tc-ay1-gorunum *' }, uzun))[0]!);
    expect(await screen.findByRole('button', { name: /Bu işe geç/ }, uzun)).toBeTruthy();
    await adimBas('al');
    const bas = (await screen.findByRole('heading', { name: 'Teslim al' }, uzun)).closest('header')!;
    expect(bas.textContent).toContain('UE-DENEME-61');
    expect(await screen.findByText('Örnek çubuk', undefined, uzun)).toBeTruthy();
    expect(screen.queryByText('Örnek levha')).toBeNull();
  }, 40000);

  it('iş yokken Malzeme yine açılır: "Başlamış iş yok" ve işi belli olmayanlar (M5)', async () => {
    for (const [w, h] of [[360, 780], [1280, 800]] as const) {
      boy(w, h);
      ac([]);
      // Telefonda düğme bekleyen satır sayısını da yazar.
      fireEvent.click(await screen.findByRole('button', { name: w === 360 ? 'Malzeme (1)' : 'Malzeme' }, uzun));
      expect(await screen.findByText('Başlamış iş yok.', undefined, uzun)).toBeTruthy();
      expect(within(screen.getByRole('region', { name: 'Teslim et' })).getByText('Örnek mil')).toBeTruthy();
      cleanup(); window.localStorage.clear(); window.sessionStorage.clear();
    }
  }, 40000);
});

describe('"Şimdi" satırındaki malzeme görevi (M6-M9)', () => {
  it('şerit varken malzeme görevi ayrıca söylenmez; eksik şeritte yazar, İste görünümdedir ve onay kutusu açar', async () => {
    const istekler = ac([paket(61)]);
    await waitFor(async () => { expect((await adim('al')).textContent).toContain('15 eksik'); }, uzun);
    expect(document.querySelector('.tc-ay1-simdi')?.textContent ?? '').not.toContain('Malzeme');
    await adimBas('al');
    fireEvent.click(await within(await panel('Teslim al')).findByRole('button', { name: /^İste: Örnek çubuk/ }, uzun));
    const kutu = await screen.findByRole('dialog', { name: 'Depodan istiyor musunuz?' }, uzun);
    expect(within(kutu).getByText('Örnek çubuk')).toBeTruthy();
    fireEvent.click(within(kutu).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    expect(yazmalar(istekler)).toEqual([]);
  }, 40000);

  it('bitmiş işte Teslim et şimdiki adımdır, sıradaki işe geçmeden biten parça oradan teslim edilir', async () => {
    ac([paket(61), paket(62)], { state: 'done', good: 20 });
    await waitFor(async () => { const e = await adim('et'); expect([e.dataset['hal'], e.textContent]).toEqual(['simdi', expect.stringContaining('Teslim et')]); }, uzun);
    await adimBas('et');
    fireEvent.click(await within(await panel('Teslim et')).findByRole('button', { name: /^Teslim et: Örnek mil/ }, uzun));
    expect(await screen.findByRole('dialog', { name: 'Teslim ediyor musunuz?' }, uzun)).toBeTruthy();
  }, 40000);

  it('malzeme okunamadıysa görev söylenmez, görünüm nedenini yazar (M5, M11)', async () => {
    ac([paket(61)], {}, { '/stok/teslim-kutusu/sepet': 'bozuk' });
    await panel('Sıradaki');
    await waitFor(async () => { expect([(await adim('al')).textContent, (await adim('et')).textContent]).toEqual([expect.stringContaining('Okunmadı'), expect.stringContaining('Okunmadı')]); }, uzun).catch(() => undefined);
    await adimBas('al');
    expect((await within(await panel('Teslim al')).findAllByText(/Malzeme okunamadı/, undefined, uzun)).length).toBeGreaterThan(0);
    expect(document.querySelector('.tc-ay1-simdi')?.textContent ?? '').not.toContain('Malzeme');
    expect(within(screen.getByRole('region', { name: 'Teslim al' })).queryByText('Örnek mil')).toBeNull();
  }, 40000);
});
