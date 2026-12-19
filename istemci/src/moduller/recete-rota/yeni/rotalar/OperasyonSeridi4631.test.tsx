import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, createEvent, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { json, rrAc, sunucuKur, YONETICI } from '../test-ortak.tsx';
import { adimOrnegi, revizyonOrnegi, rotaDurumu } from './test-veri.ts';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); try { localStorage.clear(); } catch { /* test ortamında depo yoksa */ } });

// 4631: yatay hattın üstünde tek şeritlik operasyon paleti; istasyon ve süreler panelin temel satırında. Delete siler, Alt+sağ ok gezer.
// Veriler uydurmadır.
const BEKLE = { timeout: 4000 };
type GovdeAdim = { opNo: number | null; dal: string | null; islemSuresiDk: number | null; hazirlikDk: number | null; ayarDk: number | null };
type Govde = { adimlar: GovdeAdim[] };
const UC = () => [
  adimOrnegi(),
  adimOrnegi({ id: 'o20', seq: 20, opNo: 20, ins: [] }),
  adimOrnegi({ id: 'o30', seq: 30, opNo: 30, stationId: null, fasonId: '7', setup: null, proc: null, cycle: null, terminGun: 3, ins: [] }),
];
const kur = (adimlar = UC()) => {
  const k: { govde: Govde | null } = { govde: null };
  sunucuKur(YONETICI, {
    durum: rotaDurumu([revizyonOrnegi('71', 'A', 'yururlukte', 3), revizyonOrnegi('72', 'B', 'taslak', 4, adimlar)]),
    yazmalar: { 'POST /rota/revizyonlar/72/kaydet': (g) => { k.govde = g as Govde; return json(200, { id: 72, durum: 'taslak', surum: 5 }); } },
  });
  return k;
};
const ac = async () => {
  rrAc('/recete-rota/schema');
  const bolge = await screen.findByRole('region', { name: 'Ürün ve rotalar' });
  await waitFor(() => { expect(bolge.querySelector('.tc-rr1-hatli')).not.toBeNull(); });
  fireEvent.click(within(bolge).getByRole('button', { name: 'Düzenle' }));
  return bolge;
};
const hat = (b: HTMLElement) => within(b).getByRole('group', { name: 'Yatay hat' });
// jsdom DataTransfer taşımaz: sürükleme verisi elle taşınır (CalismaAlani3248 kalıbı). Paletten sürükleme durumu bir tik sonra
// açılır (tarayıcı sürüklemeyi başlatsın diye), bırakma yeri ondan sonra kabul eder.
const surukle = async (kaynak: HTMLElement, hedef: HTMLElement) => {
  const veri = new Map<string, string>();
  const dataTransfer = { setData: (t: string, v: string) => { veri.set(t, v); }, getData: (t: string) => veri.get(t) ?? '', effectAllowed: 'all', dropEffect: 'copy' };
  fireEvent.dragStart(kaynak, { dataTransfer });
  await act(async () => { await new Promise((r) => { setTimeout(r, 10); }); });
  const ust = createEvent.dragOver(hedef, { dataTransfer });
  fireEvent(hedef, ust);
  const kabul = ust.defaultPrevented;
  if (kabul) fireEvent.drop(hedef, { dataTransfer });
  fireEvent.dragEnd(kaynak, { dataTransfer });
  return kabul;
};

describe('4631 operasyon şeridi ve temel satır', () => {
  const serit = (b: HTMLElement) => within(b).getByRole('group', { name: 'Operasyonlar' });
  const panel = (b: HTMLElement) => within(b).getByRole('complementary', { name: 'Düzenleme paneli' });

  it('düzenlerken şerit durur, hızlı satır yoktur; çipe dokununca operasyon seçili adımın ardına eklenir ve seçilir', async () => {
    const k = kur();
    const bolge = await ac();
    expect(within(bolge).queryByRole('group', { name: /hızlı düzenleme/ })).toBeNull();
    expect(serit(bolge).textContent).toContain('OP 30 ardına');
    fireEvent.click(within(hat(bolge)).getByRole('button', { name: 'OP 10 Tornalama' }));
    expect(within(bolge).queryByRole('group', { name: /hızlı düzenleme/ })).toBeNull();
    expect(serit(bolge).textContent).toContain('OP 10 ardına');
    fireEvent.click(within(serit(bolge)).getByRole('button', { name: /Tornalama/ }));
    const kartlar = () => within(hat(bolge)).getAllByRole('button', { name: /Tornalama$/ });
    await waitFor(() => { expect(kartlar()).toHaveLength(4); }, BEKLE);
    // Yeni adım OP 10'un hemen ardındadır ve seçili gelir (numarası kayıtta verilir).
    expect(kartlar()[1]?.getAttribute('aria-pressed')).toBe('true');
    await waitFor(() => { expect(k.govde).not.toBeNull(); }, BEKLE);
    expect(k.govde?.adimlar.map((x) => x.opNo)).toEqual([10, null, 20, 30]);
  }, 30000);

  it('işlem süresi panelin temel satırından kaydedilir; hazırlık ve ayar değişmez', async () => {
    const k = kur();
    const bolge = await ac();
    fireEvent.click(within(hat(bolge)).getByRole('button', { name: 'OP 10 Tornalama' }));
    const temel = panel(bolge).querySelector<HTMLElement>('[data-parca="temel-satir"]');
    if (!temel) throw new Error('temel satır yok');
    expect(within(temel).getByLabelText('İstasyon')).toBeTruthy();
    const islem = within(temel).getByLabelText('İşlem / adet') as HTMLInputElement;
    expect(islem.value).toBe('5');
    fireEvent.change(islem, { target: { value: '7' } });
    fireEvent.keyDown(islem, { key: 'Enter' });
    fireEvent.blur(islem);
    await waitFor(() => { expect(k.govde).not.toBeNull(); }, BEKLE);
    expect(k.govde?.adimlar[0]).toMatchObject({ opNo: 10, islemSuresiDk: 7, hazirlikDk: 0, ayarDk: 30 });
  }, 30000);

  it('fason adımda temel satırda istasyon yoktur; Delete seçili adımı siler, Geri al geri getirir; Alt+sağ ok sonraki adımı seçer', async () => {
    kur();
    const bolge = await ac();
    fireEvent.click(within(hat(bolge)).getByRole('button', { name: 'OP 30 Tornalama' }));
    const temel = panel(bolge).querySelector<HTMLElement>('[data-parca="temel-satir"]');
    expect(temel && within(temel).queryByLabelText('İstasyon')).toBeNull();
    const kart10 = within(hat(bolge)).getByRole('button', { name: 'OP 10 Tornalama' });
    fireEvent.click(kart10);
    fireEvent.keyDown(kart10, { key: 'ArrowRight', altKey: true });
    expect(within(hat(bolge)).getByRole('button', { name: 'OP 20 Tornalama' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.keyDown(within(hat(bolge)).getByRole('button', { name: 'OP 20 Tornalama' }), { key: 'Delete' });
    const kartlar = () => within(hat(bolge)).getAllByRole('button', { name: /^OP \d+ Tornalama$/ });
    expect(kartlar()).toHaveLength(2);
    expect(await screen.findByText(/OP 20 Tornalama silindi\./, undefined, BEKLE)).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: 'Geri al' }).at(-1) as HTMLElement);
    await waitFor(() => { expect(kartlar()).toHaveLength(3); }, BEKLE);
  }, 30000);

  it('Giren ve Yan ürün ekleme düğmeleri yalnız seçili adımdadır', async () => {
    kur();
    const bolge = await ac();
    expect(within(hat(bolge)).queryAllByRole('button', { name: 'Giren' })).toHaveLength(0);
    fireEvent.click(within(hat(bolge)).getByRole('button', { name: 'OP 20 Tornalama' }));
    expect(within(hat(bolge)).getAllByRole('button', { name: 'Giren' })).toHaveLength(1);
    expect(within(hat(bolge)).getAllByRole('button', { name: 'Yan ürün' })).toHaveLength(1);
  }, 30000);

  it('Alt+Shift+ok adımı yalnız kendi şeridinde taşır; dal adımı ana hatta geçmez', async () => {
    const k = kur([
      adimOrnegi(),
      adimOrnegi({ id: 'o20', seq: 20, opNo: 20, ins: [] }),
      adimOrnegi({ id: 'o30', seq: 30, opNo: 30, ins: [] }),
      adimOrnegi({ id: 'o40', seq: 40, opNo: 40, ins: [], dal: 'A' }),
      adimOrnegi({ id: 'o50', seq: 50, opNo: 50, ins: [], birlesen: ['A'] }),
    ]);
    const bolge = await ac();
    // Dalın tek adımı: şeridinde komşusu yok, taşınmaz (ana hattaki OP 50'nin yerine geçmez). Çatal (OP 30) yerinde kalır.
    // Listede bir önceki adım ana hattaki OP 30'dur; şeritten çıkıp onun önüne geçerse çatal değişir ve onay penceresi açılır.
    const dal = within(hat(bolge)).getByRole('button', { name: 'OP 40 Tornalama' });
    fireEvent.click(dal);
    fireEvent.keyDown(dal, { key: 'ArrowLeft', altKey: true, shiftKey: true });
    fireEvent.keyDown(dal, { key: 'ArrowRight', altKey: true, shiftKey: true });
    expect(within(bolge).queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
    const kart10 = within(hat(bolge)).getByRole('button', { name: 'OP 10 Tornalama' });
    fireEvent.click(kart10);
    fireEvent.keyDown(kart10, { key: 'ArrowRight', altKey: true, shiftKey: true });
    await waitFor(() => { expect(k.govde).not.toBeNull(); }, BEKLE);
    const l = k.govde?.adimlar ?? [];
    const ana = l.filter((x) => x.dal === null).map((x) => x.opNo);
    expect(ana.indexOf(10)).toBe(ana.indexOf(20) + 1);
    expect(l.filter((x) => x.dal === 'A').map((x) => x.opNo)).toEqual([40]);
    // Bütün sıra: yalnız OP 10 ile OP 20 yer değiştirdi; dal adımı OP 40 yerinde.
    expect(l.map((x) => x.opNo)).toEqual([20, 10, 30, 40, 50]);
    expect(within(bolge).queryByRole('dialog')).toBeNull();
  }, 30000);
  it('paletten çip bir adım kartının üstüne sürüklenip bırakılınca o adımın ardına eklenir', async () => {
    const k = kur();
    const bolge = await ac();
    const cip = within(serit(bolge)).getByRole('button', { name: /Tornalama/ });
    expect(await surukle(cip, within(hat(bolge)).getByRole('button', { name: 'OP 20 Tornalama' }))).toBe(true);
    await waitFor(() => { expect(k.govde).not.toBeNull(); }, BEKLE);
    expect(k.govde?.adimlar.map((x) => x.opNo)).toEqual([10, 20, null, 30]);
  }, 30000);

  it('düzenleme kapalıyken şerit ve Adım işlemleri menüsü yoktur', async () => {
    kur();
    rrAc('/recete-rota/schema');
    const bolge = await screen.findByRole('region', { name: 'Ürün ve rotalar' });
    await waitFor(() => { expect(bolge.querySelector('.tc-rr1-hatli')).not.toBeNull(); });
    expect(within(bolge).queryByRole('group', { name: 'Operasyonlar' })).toBeNull();
    fireEvent.click(within(hat(bolge)).getByRole('button', { name: 'OP 10 Tornalama' }));
    expect(within(panel(bolge)).queryByRole('button', { name: 'Adım işlemleri' })).toBeNull();
  }, 30000);

  it('katalogda operasyon yoksa şerit bunu söyler', async () => {
    sunucuKur(YONETICI, { durum: { ...rotaDurumu([revizyonOrnegi('72', 'B', 'taslak', 4, UC())]), opdefs: [] } });
    const bolge = await ac();
    expect(serit(bolge).textContent).toContain('Katalogda operasyon yok.');
  }, 30000);
});
