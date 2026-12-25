import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { arkonAc, sunucuKur, YONETICI } from '../test-ortak.tsx';
import { isinParcalari } from './toplu.ts';
import type { Pkg } from './tipler.ts';

// 4714: bölünmüş işin parçaları ayrı pakettir; sunucu kaydedilmemiş bütün paketi vermez. Tablo ve emir sayfası işin adresini açar. Adlar uydurmadır.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.localStorage.clear(); window.sessionStorage.clear(); });

const TESIS = { wcs: [{ id: 'TAL', name: 'ORN merkez' }], sts: [{ id: 'ORN-IST', name: 'ORN tezgah', wc: 'TAL', t: 'cnc' }], mcs: [] };
const paket = (id: string, tmi: object = {}, ek: object = {}): Pkg => ({
  id, no: `ORN-UE-${id}`, opType: 'cnc', st: {}, partNo: 'ORN-P', part: 'ORN parça', rev: 'A', op: 'Op 10', machine: 'ORN-IST', target: 10, cycle: 30, due: '', priority: 'normal',
  material: '', note: '', files: [], primary: null, plan: [], steps: [], status: 'draft', version: 0, dirty: true, createdAt: 1, updatedAt: 2, by: 'ORN', tmi: { emirId: 13, isEmriId: 13, opNo: 10, ...tmi }, ...ek,
} as unknown as Pkg);
const parca = (no: number, toplam = 2, ek: object = {}, tmi: object = {}) => paket(`tmi-ie-13-p${String(no)}`, { parca: { no, adet: 4 + no, toplam }, ...tmi }, ek);
const kur = (l: Pkg[], adres = '/arkon/hazirlik/tmi-ie-13', results: object[] = []) => {
  sunucuKur(YONETICI, {
    belgeler: { pkgs: l.map((p) => ({ kimlik: p.id, surum: 1, govde: p })), results: results.map((r) => ({ kimlik: (r as { id: string }).id, surum: 1, govde: r })), kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }] },
    uclar: { 'GET /adimli-emirler/hazirlik-ozeti': { emirler: [] } },
  });
  arkonAc(adres);
};
const adres = () => `${screen.getByTestId('adres').textContent ?? ''}${screen.getByTestId('adres-sorgu').textContent ?? ''}`;
const liste = () => screen.findByRole('region', { name: 'İşin parçaları' }, { timeout: 15000 });
const satirlar = (l: HTMLElement) => within(l).getAllByRole('listitem').map((x) => x.textContent);
const baslik = (no: string) => screen.findByRole('heading', { level: 1, name: new RegExp(`${no}\\s*Rev`) }, { timeout: 15000 });

describe('4714 bölünmüş işin parçaları', () => {
  it('işin parçaları numara sırasıyla; başka iş, bölmesi kaldırılmış açık iş ve tek paketli iş dışında', () => {
    const p = [parca(10, 3), parca(2, 3), parca(1, 3), paket('tmi-ie-130-p1'), paket('tmi-ie-13-px')];
    const kimlikler = (l: Pkg[], k: string) => isinParcalari(l, k).map((x) => x.id);
    const sirali = ['tmi-ie-13-p1', 'tmi-ie-13-p2', 'tmi-ie-13-p10'];
    expect(kimlikler(p, 'tmi-ie-13')).toEqual(sirali);
    expect(kimlikler(p, 'tmi-ie-13-p2')).toEqual(sirali);
    expect(kimlikler([...p, paket('tmi-ie-13', { bolunmus: true })], 'tmi-ie-13')).toEqual(sirali);
    expect(kimlikler([...p, paket('tmi-ie-13', { bitti: true })], 'tmi-ie-13')).toEqual(sirali);
    expect(kimlikler([...p, paket('tmi-ie-13')], 'tmi-ie-13')).toEqual([]);
    expect([kimlikler(p, 'tmi-ie-14'), kimlikler(p, 'tmi-ue-13')]).toEqual([[], []]);
  });

  it('yalnız parçaları olan işin adresi parçaları durumu ve açık notuyla listeler; seçilen parça aynı sekmede açılır, ötekine oradan geçilir', async () => {
    kur([parca(1), parca(2, 2, { status: 'published', dirty: false, version: 1 })], '/arkon/hazirlik/tmi-ie-13?sekme=docs', [{ id: 'tmi-ie-13-p2', state: 'queued', pins: [{ id: 'n1', status: 'open', text: 'ORN not', by: 'ORN', at: 1 }, { id: 'n2', status: 'done', text: 'ORN eski', by: 'ORN', at: 1 }] }]);
    const l = await liste();
    expect(screen.queryByText(/Paket bulunamadı/)).toBeNull();
    expect(satirlar(l)).toEqual(['Parça 1/2 · 5 adetORN-IST · Taslak', 'Parça 2/2 · 6 adetORN-IST · Terminalde · 1 açık resim notu']);
    fireEvent.click(within(l).getByRole('link', { name: 'Parça 2/2 · 6 adet' }));
    const h1 = await baslik('tmi-ie-13-p2');
    expect(h1.nextElementSibling?.textContent).toBe('Parça 2/2 · 6 adet · ORN parça · Op 10 · ORN-IST');
    expect(adres()).toBe('/arkon/hazirlik/tmi-ie-13-p2?sekme=docs');
    expect(await screen.findByText('Operatör notları · 1 açık')).toBeTruthy();
    const p2 = await liste();
    expect(within(p2).getAllByRole('link').map((x) => x.textContent)).toEqual(['Parça 1/2 · 5 adet']);
    expect(p2.querySelector('[aria-current="page"]')?.textContent).toBe('Parça 2/2 · 6 adet');
  }, 40000);

  it('bütün paketi de kayıtlı bölünmüş işte paket açılır ve parçalar üstünde listelenir', async () => {
    kur([paket('tmi-ie-13', { bolunmus: true }), parca(1), parca(2)]);
    await baslik('tmi-ie-13');
    expect(within(await liste()).getAllByRole('link').map((x) => x.getAttribute('href'))).toEqual(['/arkon/hazirlik/tmi-ie-13-p1', '/arkon/hazirlik/tmi-ie-13-p2']);
  }, 40000);

  it('biten bölünmüş işin parçaları da açılır', async () => {
    kur([1, 2].map((n) => parca(n, 2, { status: 'published', dirty: false, version: 1 }, { bitti: true })), undefined, [1, 2].map((n) => ({ id: `tmi-ie-13-p${String(n)}`, state: 'done' })));
    const l = await liste();
    expect(satirlar(l)).toEqual(['Parça 1/2 · 5 adetORN-IST · Tamamlandı', 'Parça 2/2 · 6 adetORN-IST · Tamamlandı']);
    fireEvent.click(within(l).getAllByRole('link')[0]!);
    await baslik('tmi-ie-13-p1');
  }, 40000);

  it('görülen tek parça doğrudan açılır, sekme korunur; bölünmemiş işte liste yoktur', async () => {
    kur([parca(1)], '/arkon/hazirlik/tmi-ie-13?sekme=steps');
    await baslik('tmi-ie-13-p1');
    await waitFor(() => { expect(adres()).toBe('/arkon/hazirlik/tmi-ie-13-p1?sekme=steps'); });
    expect(screen.queryByRole('region', { name: 'İşin parçaları' })).toBeNull();
    cleanup();
    kur([paket('tmi-ie-13')]);
    await baslik('tmi-ie-13');
    expect(screen.queryByRole('region', { name: 'İşin parçaları' })).toBeNull();
  }, 40000);
});
