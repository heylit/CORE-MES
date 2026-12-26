import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { arkonAc, OPERATOR, sunucuKur, YONETICI, type Deneme, type Istek } from '../test-ortak.tsx';
import { MakineSecimi, type SecilecekMakine } from './MakineSecimi.tsx';

// 4693: terminalde bir iş tek makineye yazılır; makine telefonda da seçilir. Paket, makine ve emir adları uydurmadır.
const telefon = () => {
  Object.defineProperty(window, 'innerWidth', { value: 360, configurable: true });
  Object.defineProperty(window, 'innerHeight', { value: 780, configurable: true });
};
afterEach(() => {
  cleanup(); vi.unstubAllGlobals(); window.localStorage.clear(); window.sessionStorage.clear();
  Reflect.deleteProperty(window, 'innerWidth'); Reflect.deleteProperty(window, 'innerHeight');
});

const ISTASYONLU: Deneme = { ...OPERATOR, istasyon: 'IST-1' };
const PAKET = {
  id: 'ie-ornek-1', no: 'IE-ORNEK-1', opType: 'cnc', st: {}, partNo: 'DN-1', part: 'Deneme parça', rev: 'A', op: 'Op 10 · Torna', machine: 'IST-1',
  target: 20, cycle: 30, due: '', priority: 'normal', material: '', note: '', files: [], primary: '',
  plan: [], steps: [{ id: 's1', t: 'Bağla', d: '', r: true }],
  status: 'published', version: 1, dirty: false, createdAt: 1, updatedAt: 2, publishedAt: 2, by: 'Deneme', mc: 'MK-1',
};
const TESIS = {
  wcs: [{ id: 'TAL', name: 'Deneme merkez' }], sts: [{ id: 'IST-1', name: 'Deneme tezgah', wc: 'TAL', t: 'cnc' }],
  mcs: [1, 2, 3].map((n) => ({ id: `MK-${n}`, name: `Deneme makine ${n}`, st: 'IST-1' })),
};
const kur = (kim: Deneme, ...paketler: object[]): Istek[] => sunucuKur(kim, { belgeler: {
  pkgs: (paketler.length ? paketler : [PAKET]).map((p) => ({ kimlik: (p as { id: string }).id, surum: 1, govde: p })), kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }],
} });
const baslatmalar = (l: Istek[]) => l.filter((i) => i.yol === '/arkon/kayitlar/events/ekle')
  .flatMap((i) => (i.govde as { satirlar?: { state?: string; mc?: unknown; mcs?: unknown }[] }).satirlar ?? []).filter((e) => e.state === 'running');
const baslat = () => { fireEvent.click(within(screen.getByRole('group', { name: 'İş durumu' })).getByRole('button', { name: /Başlat/ })); };
const serit = (ad: string) => screen.findByRole('button', { name: ad }, { timeout: 10000 });
// Tesis ayarı dosya içinde önbellektedir: sonraki testlerde kutu iş gelmeden çizilir ve "Makine seçilmedi" yazar. Önce iş beklenir.
const kutu = async (baslik: string) => { await screen.findAllByText(PAKET.no, undefined, { timeout: 10000 }); return screen.findByTitle(baslik, undefined, { timeout: 10000 }); };
const makine = (p: HTMLElement, kod: string) => within(p).getByRole('radio', { name: new RegExp(kod) });
const secili = (p: HTMLElement) => within(p).queryAllByRole('radio', { checked: true }).map((x) => /MK-\d/.exec(x.textContent ?? '')?.[0]);

describe('4693 iş başına tek makine', () => {
  it('ikinci makine birincinin yerine geçer; başlatma yalnız onu taşır', async () => {
    const istekler = kur(ISTASYONLU);
    arkonAc('/uretim-terminali');
    fireEvent.click(await kutu('Makine · dokununca seçilir'));
    const p = await screen.findByRole('dialog', { name: 'İstasyon ve makine' });
    fireEvent.click(makine(p, 'MK-3'));
    expect(secili(p)).toEqual(['MK-3']);
    fireEvent.click(makine(p, 'MK-2'));
    expect(secili(p)).toEqual(['MK-2']);
    fireEvent.click(within(p).getByRole('button', { name: /Kapat/ }));
    expect((await kutu('Makine · dokununca seçilir')).textContent).toMatch(/MK-2/);
    fireEvent.click(within(screen.getByRole('group', { name: 'İş durumu' })).getByRole('button', { name: /Başlat/ }));
    await waitFor(() => { expect(baslatmalar(istekler)).toHaveLength(1); }, { timeout: 10000 });
    expect(baslatmalar(istekler)[0]).toMatchObject({ mc: 'MK-2', mcs: ['MK-2'] });
  }, 40000);

  it('seçim yokken sunucunun bildirdiği çalışılan makine yazar, planın makinesi değil; iki makinede kalmış eski iş ikisini de yazar', async () => {
    kur(ISTASYONLU, { ...PAKET, tmi: { calisilanMakineler: ['MK-3'] } });
    arkonAc('/uretim-terminali');
    expect((await kutu('Makine · dokununca seçilir')).textContent).toMatch(/MK-3/);
    cleanup();
    kur(ISTASYONLU, { ...PAKET, tmi: { calisilanMakineler: ['MK-2', 'MK-3'] } });
    arkonAc('/uretim-terminali');
    const k = await kutu('Makine · dokununca seçilir');
    expect(k.textContent).toMatch(/MK-2, MK-3/);
    fireEvent.click(k);
    expect(within(await screen.findByRole('dialog', { name: 'İstasyon ve makine' })).getAllByText(/MK-2 ve MK-3 makinelerinde çalıştı; birini seçin/).length).toBeGreaterThan(0);
  }, 40000);

  it('ayrılmış makine kilitlidir ve nedenini yazar; çalışan işte liste kapalıdır', () => {
    const sec = vi.fn();
    const m = (id: string, ek: Partial<SecilecekMakine> = {}): SecilecekMakine => ({ id, ad: `Deneme ${id}`, secili: false, plan: false, emirDisi: false, kilit: null, ...ek });
    const liste = [m('MK-1', { secili: true, plan: true }), m('MK-2', { kilit: 'Başka işe ayrılmış: UE-9 op 10' }), m('MK-3')];
    const ciz = (engel: string | null) => <MakineSecimi makineler={liste} engel={engel} ozet="İş MK-1 makinesine yazılır" sec={sec} birak={() => undefined} />;
    const { rerender } = render(ciz(null));
    fireEvent.click(screen.getByRole('radio', { name: /Başka işe ayrılmış: UE-9 op 10/ }));
    fireEvent.click(screen.getByRole('radio', { name: /MK-3/ }));
    expect(sec.mock.calls).toEqual([['MK-3']]);
    rerender(ciz('Çalışan işte makine değişmez'));
    expect(screen.getAllByRole('radio').every((x) => (x as HTMLButtonElement).disabled)).toBe(true);
    expect(screen.getByRole('status').textContent).toBe('Çalışan işte makine değişmez');
    expect(screen.queryByRole('button', { name: 'Seçimi bırak' })).toBeNull();
  });

  it('4693 D2: emirde seçili makineler önde, öteki makine "Emirde seçili değil" etiketli ve seçilebilir', async () => {
    kur(ISTASYONLU, { ...PAKET, mc: 'MK-2', tmi: { emirId: 77, isEmriId: 770, adayMakineleri: ['MK-3'] } });
    arkonAc('/uretim-terminali');
    fireEvent.click(await kutu('Makine · dokununca seçilir'));
    const p = await screen.findByRole('dialog', { name: 'İstasyon ve makine' });
    const satirlar = within(p).getAllByRole('radio');
    expect(satirlar.map((x) => /MK-\d/.exec(x.textContent ?? '')?.[0])).toEqual(['MK-2', 'MK-3', 'MK-1']);
    expect(satirlar.map((x) => x.textContent?.includes('Emirde seçili değil'))).toEqual([false, false, true]);
    fireEvent.click(makine(p, 'MK-1'));
    expect(secili(p)).toEqual(['MK-1']);
  }, 40000);

  it('telefonda operatör şeritten makine seçer; şerit seçileni yazar', async () => {
    telefon();
    kur(ISTASYONLU);
    arkonAc('/uretim-terminali');
    fireEvent.click(await serit('Makine MK-1, değiştir'));
    const p = await screen.findByRole('dialog', { name: 'İstasyon ve makine' });
    fireEvent.click(makine(p, 'MK-2'));
    expect(await serit('Makine MK-2, değiştir')).toBeTruthy();
  }, 40000);

  for (const [ad, dar] of [['geniş ekranda', false], ['telefonda', true]] as const) {
    it(`${ad} istasyon yetkilisi de işin makinesini seçer; cihazın istasyonu ayrı düğmedir`, async () => {
      if (dar) telefon();
      window.localStorage.setItem('arkon:station', JSON.stringify('IST-1'));
      kur(YONETICI);
      arkonAc('/uretim-terminali');
      fireEvent.click(await (dar ? serit('Makine MK-1, değiştir') : kutu('Makine · dokununca seçilir')));
      const p = await screen.findByRole('dialog', { name: 'İşin makinesi' });
      fireEvent.click(makine(p, 'MK-2'));
      expect(secili(p)).toEqual(['MK-2']);
      fireEvent.click(within(p).getByRole('button', { name: 'Cihazın istasyonu' }));
      expect(await screen.findByRole('dialog', { name: 'Cihazın istasyonu' })).toBeTruthy();
    }, 40000);

    it(`${ad} eski makine bağı silinir; iş planın makinesiyle gelir, seçim yalnız o iş içindir, bırakınca plana döner`, async () => {
      if (dar) telefon();
      window.localStorage.setItem('arkon:station', JSON.stringify('IST-1'));
      window.localStorage.setItem('arkon:machine', JSON.stringify('MK-2'));
      const istekler = kur(ISTASYONLU);
      arkonAc('/uretim-terminali');
      const yer = () => (dar ? screen.findByRole('button', { name: /^Makine MK-.*, değiştir$/ }, { timeout: 10000 }) : kutu('Makine · dokununca seçilir'));
      expect((await yer()).textContent).toMatch(/MK-1/);
      expect(window.localStorage.getItem('arkon:machine')).toBeNull();
      expect(await screen.findByText("MK-1'de başlayacak")).toBeTruthy();
      fireEvent.click(await yer());
      const p = await screen.findByRole('dialog', { name: 'İstasyon ve makine' });
      expect(secili(p)).toEqual([]);
      expect(makine(p, 'MK-1').textContent).toMatch(/Plan/);
      fireEvent.click(makine(p, 'MK-3'));
      expect(secili(p)).toEqual(['MK-3']);
      fireEvent.click(within(p).getByRole('button', { name: 'Seçimi bırak' }));
      expect(secili(p)).toEqual([]);
      fireEvent.click(makine(p, 'MK-3'));
      fireEvent.click(within(p).getByRole('button', { name: /Kapat/ }));
      expect((await yer()).textContent).toMatch(/MK-3/);
      expect(screen.getByText("MK-3'te başlayacak")).toBeTruthy();
      if (dar) return;
      baslat();
      await waitFor(() => { expect(baslatmalar(istekler)).toHaveLength(1); }, { timeout: 10000 });
      expect(baslatmalar(istekler)[0]).toMatchObject({ mcs: ['MK-3'] });
    }, 40000);
  }
});

describe('5172 makine belli değilken başlatma', () => {
  const MAKINESIZ = { ...PAKET, mc: '' };
  const soru = () => screen.findByRole('dialog', { name: 'Hangi makinede başlayacak?' }, { timeout: 10000 });

  it('çok makineli istasyonda sorulmadan başlamaz; seçilen makineyle tek kayıt gider', async () => {
    const istekler = kur(ISTASYONLU, MAKINESIZ);
    arkonAc('/uretim-terminali');
    expect(await screen.findByText('Başlatınca makine sorulur', undefined, { timeout: 10000 })).toBeTruthy();
    baslat(); baslat();
    const p = await soru();
    expect((within(p).getByRole('button', { name: 'Makine seç' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(makine(p, 'MK-2'));
    fireEvent.click(within(p).getByRole('button', { name: "MK-2'de başlat" }));
    await waitFor(() => { expect(baslatmalar(istekler)).toHaveLength(1); }, { timeout: 10000 });
    await new Promise((r) => setTimeout(r, 700));
    expect(baslatmalar(istekler)).toHaveLength(1);
    expect(baslatmalar(istekler)[0]).toMatchObject({ mc: 'MK-2', mcs: ['MK-2'] });
  }, 40000);

  it('Vazgeç başlatmaz', async () => {
    const istekler = kur(ISTASYONLU, MAKINESIZ);
    arkonAc('/uretim-terminali');
    await screen.findByText('Başlatınca makine sorulur', undefined, { timeout: 10000 });
    baslat();
    fireEvent.click(within(await soru()).getAllByRole('button', { name: /Vazgeç/ }).at(-1)!);
    await waitFor(() => { expect(screen.queryByRole('dialog', { name: 'Hangi makinede başlayacak?' })).toBeNull(); });
    await new Promise((r) => setTimeout(r, 700));
    expect(baslatmalar(istekler)).toHaveLength(0);
  }, 40000);

  it('Vazgeç yapılan seçimi de geri alır; sonraki Başlat yine sorar', async () => {
    const istekler = kur(ISTASYONLU, MAKINESIZ);
    arkonAc('/uretim-terminali');
    await screen.findByText('Başlatınca makine sorulur', undefined, { timeout: 10000 });
    baslat();
    const p = await soru();
    fireEvent.click(makine(p, 'MK-2'));
    fireEvent.click(within(p).getAllByRole('button', { name: /Vazgeç/ }).at(-1)!);
    expect(await screen.findByText('Başlatınca makine sorulur', undefined, { timeout: 10000 })).toBeTruthy();
    baslat();
    await soru();
    expect(baslatmalar(istekler)).toHaveLength(0);
  }, 40000);

  it('seçilen makine sonradan ayrılırsa planın makinesi yazmaz; Başlat nedeniyle başka makine sorar, seçilince başlatma sürer', async () => {
    const istekler = kur(ISTASYONLU, { ...PAKET, tmi: { emirId: 77, isEmriId: 770 } });
    let ayrildi = () => undefined as void;
    const kapi = new Promise<void>((r) => { ayrildi = r; });
    const asil = globalThis.fetch;
    vi.stubGlobal('fetch', async (a: string, i?: RequestInit) => {
      if (!String(a).includes('/arkon/makine-ayrimlari')) return asil(a, i);
      await kapi;
      return new Response(JSON.stringify({ planMakinesi: 'MK-1', ayrimlar: [{ mc: 'MK-3', emirNo: 'UE-ORNEK-9', opNo: 10, baslangic: '2026-12-25T06:00:00Z' }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    });
    arkonAc('/uretim-terminali');
    fireEvent.click(await screen.findByTitle('Makine · dokununca seçilir', undefined, { timeout: 10000 }));
    const yer = await screen.findByRole('dialog', { name: 'İstasyon ve makine' });
    fireEvent.click(makine(yer, 'MK-3'));
    fireEvent.click(within(yer).getByRole('button', { name: /Kapat/ }));
    expect(await screen.findByText("MK-3'te başlayacak")).toBeTruthy();
    ayrildi();
    expect(await screen.findByText("MK-3'te başlatılamaz", undefined, { timeout: 10000 })).toBeTruthy();
    expect(screen.queryByText(/MK-1'de/)).toBeNull();
    baslat();
    // Malzeme de sorulacağından makine "Başlamadan önce" sayfasındadır.
    const p = await screen.findByRole('dialog', { name: 'Başlamadan önce' }, { timeout: 10000 });
    expect(p.textContent).toContain("MK-3'te başlatılamaz; başka makine seç");
    expect(p.textContent).toContain('UE-ORNEK-9');
    expect(baslatmalar(istekler)).toHaveLength(0);
    fireEvent.click(makine(p, 'MK-2'));
    expect(p.textContent).toContain("MK-3'te başlatılamaz; başka makine seç");
    expect(within(p).getByRole('region', { name: 'Malzeme' })).toBeTruthy();
    expect((within(p).getByRole('button', { name: 'Malzemeyi seç' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("MK-2'de başlayacak")).toBeTruthy();
  }, 40000);

  it('insanlı işte makine sorulmaz', async () => {
    const istekler = kur(ISTASYONLU, { ...MAKINESIZ, opType: 'montaj' });
    arkonAc('/uretim-terminali');
    await screen.findAllByText(PAKET.no, undefined, { timeout: 10000 });
    expect(screen.queryByText('Başlatınca makine sorulur')).toBeNull();
    baslat();
    await waitFor(() => { expect(baslatmalar(istekler)).toHaveLength(1); }, { timeout: 10000 });
  }, 40000);
});

describe('5172 açılış ve yazılan makine', () => {
  const TMI = { ...PAKET, tmi: { emirId: 77, isEmriId: 770 } };
  const calisan = (govde: object, islerim: object[], ek: object[] = []) => sunucuKur(ISTASYONLU, {
    belgeler: {
      pkgs: [govde, ...ek].map((p) => ({ kimlik: (p as { id: string }).id, surum: 1, govde: p })), kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }],
      results: [{ kimlik: PAKET.id, surum: 1, govde: { machine: 'IST-1', id: PAKET.id, pkgId: PAKET.id, orderNo: PAKET.no, state: 'running', good: 3, scrap: 0, at: 1 } }],
    },
    uclar: { 'GET /arkon/islerim': { isler: islerim } },
  });
  const SIRADAKI = { ...PAKET, id: 'ie-ornek-2', no: 'IE-ORNEK-2', mc: 'MK-2', seq: 9, tmi: { emirId: 78, isEmriId: 780 } };
  const satir = (mc: string) => ({ emirId: 77, emirNo: PAKET.no, isEmriId: 770, opNo: 10, istasyon: 'IST-1', istasyonAd: '', mc, makineAd: null, giris: '2026-12-25T06:00:00Z' });

  it('yandaki tezgâhın çalışan işi kendiliğinden açılmaz: sıradaki iş ekranda, iş listesi açık', async () => {
    calisan(TMI, [], [SIRADAKI]);
    arkonAc('/uretim-terminali');
    expect(await screen.findByRole('heading', { name: /IE-ORNEK-2/ }, { timeout: 10000 })).toBeTruthy();
    expect((await screen.findAllByRole('row', { name: /IE-ORNEK-1/ }, { timeout: 10000 })).length).toBeGreaterThan(0);
    expect(screen.queryByRole('heading', { name: /IE-ORNEK-1/ })).toBeNull();
  }, 40000);

  it('kişinin kendi çalışan işi varsa o açılır', async () => {
    calisan(TMI, [satir('MK-1')], [SIRADAKI]);
    arkonAc('/uretim-terminali');
    expect(await screen.findByRole('heading', { name: /IE-ORNEK-1/ }, { timeout: 10000 })).toBeTruthy();
  }, 40000);

  it('sunucu işi ekranda yazandan başka makineye yazdıysa söylenir', async () => {
    window.localStorage.setItem('arkon:station', JSON.stringify('IST-1'));
    window.localStorage.setItem('arkon:lastState:IST-1', JSON.stringify({ no: PAKET.no, anahtar: PAKET.id, state: 'running', at: 1, mc: 'MK-1' }));
    calisan(TMI, [satir('MK-3')]);
    arkonAc('/uretim-terminali');
    expect((await screen.findAllByText(/İş MK-3'te başladı/, undefined, { timeout: 10000 })).length).toBeGreaterThan(0);
  }, 40000);

  // Duruştaki iş: makine değiştirilip ya da değiştirilmeden sürdürülür. `yeni` verilene kadar liste eski girişi gösterir.
  const durustan = async (makineSec: string | null, yeni: string, eski = 'MK-1') => {
    window.localStorage.setItem('arkon:station', JSON.stringify('IST-1'));
    window.localStorage.setItem('arkon:lastState:IST-1', JSON.stringify({ no: PAKET.no, anahtar: PAKET.id, state: 'stopped', at: Date.now() }));
    let giris = satir(eski);
    const uclar = { get 'GET /arkon/islerim'() { return { isler: [giris] }; } } as Record<string, unknown>;
    const istekler = sunucuKur(ISTASYONLU, {
      belgeler: {
        pkgs: [{ kimlik: PAKET.id, surum: 1, govde: { ...TMI, tmi: { ...TMI.tmi, calisilanMakineler: ['MK-1'] } } }], kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }],
        results: [{ kimlik: PAKET.id, surum: 1, govde: { machine: 'IST-1', id: PAKET.id, pkgId: PAKET.id, orderNo: PAKET.no, state: 'stopped', good: 3, scrap: 0, at: Date.now() } }],
      }, uclar,
    });
    arkonAc('/uretim-terminali');
    await screen.findByRole('heading', { name: /IE-ORNEK-1/ }, { timeout: 10000 });
    await waitFor(() => { expect(istekler.some((i) => i.yol === '/arkon/islerim')).toBe(true); }, { timeout: 10000 });
    await new Promise((r) => setTimeout(r, 300));
    if (makineSec !== null) {
      fireEvent.click(await screen.findByTitle('Makine · dokununca seçilir', undefined, { timeout: 10000 }));
      const p = await screen.findByRole('dialog', { name: 'İstasyon ve makine' });
      fireEvent.click(makine(p, makineSec));
      fireEvent.click(within(p).getByRole('button', { name: /Kapat/ }));
    }
    const gorulen: string[] = [];
    const goz = new MutationObserver(() => { const m = /İş MK-\d'[a-zçğışöü]+ başladı/.exec(document.body.textContent ?? '')?.[0]; if (m && !gorulen.includes(m)) gorulen.push(m); });
    goz.observe(document.body, { childList: true, subtree: true, characterData: true });
    fireEvent.click(within(screen.getByRole('group', { name: 'İş durumu' })).getAllByRole('button', { name: /Devam|Başlat|Üretim/ })[0]!);
    await waitFor(() => { expect(baslatmalar(istekler)).toHaveLength(1); }, { timeout: 10000 });
    await new Promise((r) => setTimeout(r, 700));
    const once = [...gorulen];
    giris = { ...satir(yeni), giris: '2026-12-25T07:00:00Z' };
    await new Promise((r) => setTimeout(r, 31_000));
    goz.disconnect();
    return { once, sonra: gorulen };
  };

  it('duruştaki işin makinesini operatör değiştirdiyse "plan değişti" denmez; ne eski ne yeni listeyle', async () => {
    expect(await durustan('MK-3', 'MK-3')).toEqual({ once: [], sonra: [] });
  }, 60000);

  it('seçim yapılmadan sürdürülen işte eski giriş fark sayılmaz; sunucu başka makineye yazdıysa yeni girişle söylenir', async () => {
    expect(await durustan(null, 'MK-2', 'MK-3')).toEqual({ once: [], sonra: ["İş MK-2'de başladı"] });
  }, 60000);

  it('geç gelen açılış cevabı operatörün başlattığı işi değiştirmez', async () => {
    calisan(TMI, [satir('MK-1')], [{ ...SIRADAKI, tmi: undefined }]);
    let birak = () => undefined as void;
    const kapi = new Promise<void>((r) => { birak = r; });
    const asil = globalThis.fetch;
    vi.stubGlobal('fetch', async (a: string, i?: RequestInit) => { if (String(a).includes('/arkon/islerim')) await kapi; return asil(a, i); });
    arkonAc('/uretim-terminali');
    await screen.findByRole('heading', { name: /IE-ORNEK-2/ }, { timeout: 10000 });
    baslat();
    await new Promise((r) => setTimeout(r, 500));
    birak();
    await new Promise((r) => setTimeout(r, 700));
    expect(screen.getAllByRole('heading', { name: /IE-ORNEK-2/ }).length).toBeGreaterThan(0);
    expect(screen.queryByRole('heading', { name: /IE-ORNEK-1/ })).toBeNull();
  }, 40000);

  it('adet penceresinde işin emri, adımı ve makinesi yazar', async () => {
    window.localStorage.setItem('arkon:lastState:IST-1', JSON.stringify({ no: PAKET.no, anahtar: PAKET.id, state: 'running', at: 1 }));
    calisan(TMI, []);
    arkonAc('/uretim-terminali');
    await screen.findByRole('heading', { name: /IE-ORNEK-1/ }, { timeout: 10000 });
    fireEvent.click(screen.getByRole('button', { name: /Toplu giriş/ }));
    const p = await screen.findByRole('dialog', { name: 'Toplu giriş' });
    expect(within(p).getByText('IE-ORNEK-1 · Op 10 · Torna · MK-1')).toBeTruthy();
  }, 40000);
});
