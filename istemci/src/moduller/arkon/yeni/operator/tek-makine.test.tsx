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
    const m = (id: string, ek: Partial<SecilecekMakine> = {}): SecilecekMakine => ({ id, ad: `Deneme ${id}`, secili: false, plan: false, cihaz: false, emirDisi: false, kilit: null, ...ek });
    const liste = [m('MK-1', { secili: true, plan: true }), m('MK-2', { kilit: 'Başka işe ayrılmış: UE-9 op 10' }), m('MK-3')];
    const ciz = (engel: string | null) => <MakineSecimi makineler={liste} engel={engel} ozet="İş MK-1 makinesine yazılır" cihazaBagli={false} sec={sec} birak={() => undefined} />;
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
    it(`${ad} istasyon yetkilisi de işin makinesini seçer; cihazı bağlamak ayrı düğmedir`, async () => {
      if (dar) telefon();
      window.localStorage.setItem('arkon:station', JSON.stringify('IST-1'));
      kur(YONETICI);
      arkonAc('/uretim-terminali');
      fireEvent.click(await (dar ? serit('Makine MK-1, değiştir') : kutu('Makine · dokununca seçilir')));
      const p = await screen.findByRole('dialog', { name: 'İşin makinesi' });
      fireEvent.click(makine(p, 'MK-2'));
      expect(secili(p)).toEqual(['MK-2']);
      expect(window.localStorage.getItem('arkon:machine')).toBeNull();
      fireEvent.click(within(p).getByRole('button', { name: 'Bu cihazı yere bağla' }));
      expect(await screen.findByRole('dialog', { name: 'Bu cihazı yere bağla' })).toBeTruthy();
    }, 40000);

    // Kullanıcı kararı 22.12 09:34Z (4693-2 a): bağlı makine hazır seçilidir, başka makine yalnız o işe geçerlidir.
    it(`${ad} makineye bağlı cihazda operatör yalnız o iş için başka makine seçer; bırakınca cihazın makinesine döner`, async () => {
      if (dar) telefon();
      window.localStorage.setItem('arkon:station', JSON.stringify('IST-1'));
      window.localStorage.setItem('arkon:machine', JSON.stringify('MK-2'));
      const istekler = kur(ISTASYONLU, { ...PAKET, mc: '' });
      arkonAc('/uretim-terminali');
      const yer = () => (dar ? screen.findByRole('button', { name: /^Makine .*, değiştir$/ }, { timeout: 10000 }) : kutu('Makine · dokununca seçilir'));
      expect((await yer()).textContent).toMatch(/MK-2/);
      fireEvent.click(await yer());
      const p = await screen.findByRole('dialog', { name: 'İstasyon ve makine' });
      expect(secili(p)).toEqual(['MK-2']);
      expect(makine(p, 'MK-2').textContent).toMatch(/Bu cihaz/);
      expect(within(p).queryByRole('button', { name: 'Seçimi bırak' })).toBeNull();
      fireEvent.click(makine(p, 'MK-3'));
      expect(secili(p)).toEqual(['MK-3']);
      fireEvent.click(within(p).getByRole('button', { name: 'Seçimi bırak' }));
      expect(secili(p)).toEqual(['MK-2']);
      fireEvent.click(makine(p, 'MK-3'));
      fireEvent.click(within(p).getByRole('button', { name: /Kapat/ }));
      expect((await yer()).textContent).toMatch(/MK-3/);
      expect(window.localStorage.getItem('arkon:machine')).toBe(JSON.stringify('MK-2'));
      if (dar) return;
      fireEvent.click(within(screen.getByRole('group', { name: 'İş durumu' })).getByRole('button', { name: /Başlat/ }));
      await waitFor(() => { expect(baslatmalar(istekler)).toHaveLength(1); }, { timeout: 10000 });
      expect(baslatmalar(istekler)[0]).toMatchObject({ mcs: ['MK-3'] });
    }, 40000);
  }
});
