import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, createEvent, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { json, rrAc, sunucuKur, YONETICI } from '../test-ortak.tsx';
import { adimOrnegi, revizyonOrnegi, rotaDurumu } from './test-veri.ts';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); try { localStorage.clear(); } catch { /* test ortamında depo yoksa */ } });

// 4631, 4688: yatay hattın üstünde operasyon seçimi (açılır liste); istasyon ve süreler panelin temel satırında. Delete siler, Alt+sağ ok gezer.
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
  const secDugmesi = (b: HTMLElement) => within(serit(b)).getByRole('button', { name: 'Operasyon ekle' });
  const listeAc = (b: HTMLElement) => { fireEvent.click(secDugmesi(b)); return screen.getByRole('dialog', { name: 'Adım ekle' }); };
  const listeYok = () => { expect(screen.queryByRole('dialog', { name: 'Adım ekle' })).toBeNull(); };
  const panel = (b: HTMLElement) => within(b).getByRole('complementary', { name: 'Düzenleme paneli' });

  it('düzenlerken şerit durur, hızlı satır yoktur; listeden seçilen operasyon seçili adımın ardına eklenir ve seçilir, liste kapanır', async () => {
    const k = kur();
    const bolge = await ac();
    expect(within(bolge).queryByRole('group', { name: /hızlı düzenleme/ })).toBeNull();
    expect(serit(bolge).textContent).toContain('OP 30 ardına');
    fireEvent.click(within(hat(bolge)).getByRole('button', { name: 'OP 10 Tornalama' }));
    expect(within(bolge).queryByRole('group', { name: /hızlı düzenleme/ })).toBeNull();
    expect(serit(bolge).textContent).toContain('OP 10 ardına');
    // Kaydırmalı çip şeridi yok: operasyonlar yalnız açılan listededir. Liste eklenecek yeri söyler, dal seçeneği "+"dadır.
    expect(within(serit(bolge)).queryByRole('button', { name: /Tornalama/ })).toBeNull();
    const l = listeAc(bolge);
    expect(secDugmesi(bolge).getAttribute('aria-expanded')).toBe('true');
    expect(l.textContent).toContain('Eklenecek yer: OP 10 ardına');
    expect(within(l).queryByRole('region', { name: 'Dal' })).toBeNull();
    fireEvent.click(within(l).getByRole('button', { name: /Tornalama/ }));
    listeYok();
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
  it('listeden satır bir adım kartının üstüne sürüklenip bırakılınca o adımın ardına eklenir', async () => {
    const k = kur();
    const bolge = await ac();
    const l = listeAc(bolge);
    const satir = within(l).getByRole('button', { name: /Tornalama/ });
    expect(l.classList.contains('tc-rr1-ekle-suruk')).toBe(false);
    let suruklerken = false;
    const kart = within(hat(bolge)).getByRole('button', { name: 'OP 20 Tornalama' });
    kart.addEventListener('dragover', () => { suruklerken = l.classList.contains('tc-rr1-ekle-suruk'); }, { once: true });
    expect(await surukle(satir, kart)).toBe(true);
    // Sürüklerken liste hattı örtmez, bırakınca kapanır.
    expect(suruklerken).toBe(true);
    listeYok();
    await waitFor(() => { expect(k.govde).not.toBeNull(); }, BEKLE);
    expect(k.govde?.adimlar.map((x) => x.opNo)).toEqual([10, 20, null, 30]);
  }, 30000);

  it('sürükleme iptal edilirse (hatta bırakılmazsa) liste yeniden görünür ve açık kalır, rota değişmez', async () => {
    kur();
    const bolge = await ac();
    const l = listeAc(bolge);
    const satir = within(l).getByRole('button', { name: /Tornalama/ });
    const dataTransfer = { setData: () => undefined, getData: () => '', effectAllowed: 'copy', dropEffect: 'none' };
    fireEvent.dragStart(satir, { dataTransfer });
    await waitFor(() => { expect(l.classList.contains('tc-rr1-ekle-suruk')).toBe(true); }, BEKLE);
    fireEvent.dragEnd(satir, { dataTransfer });
    expect(screen.getByRole('dialog', { name: 'Adım ekle' })).toBe(l);
    expect(l.classList.contains('tc-rr1-ekle-suruk')).toBe(false);
    expect(within(hat(bolge)).getAllByRole('button', { name: /Tornalama$/ })).toHaveLength(3);
  }, 30000);

  it('liste klavyeyle gezilir: arama odaklı açılır, ok satıra iner, Enter ilk uyanı ekler, Esc kapatıp odağı düğmeye verir', async () => {
    const k = kur();
    const d = rotaDurumu([revizyonOrnegi('72', 'B', 'taslak', 4, UC())]);
    sunucuKur(YONETICI, {
      durum: { ...d, opdefs: [...(d.opdefs ?? []),
        { id: '24', code: 'CNK', abbr: 'ZN', name: 'Çinko kaplama', group: 'kaplama', groupName: 'Kaplama', stationId: null, setup: null, cycle: null, aktif: true },
        { id: '25', code: 'CNN', abbr: 'ZNN', name: 'Çinko nikel kaplama', group: 'kaplama', groupName: 'Kaplama', stationId: null, setup: null, cycle: null, aktif: true }] },
      yazmalar: { 'POST /rota/revizyonlar/72/kaydet': (g) => { k.govde = g as Govde; return json(200, { id: 72, durum: 'taslak', surum: 5 }); } },
    });
    const bolge = await ac();
    fireEvent.click(within(hat(bolge)).getByRole('button', { name: 'OP 10 Tornalama' }));
    let l = listeAc(bolge);
    let ara = within(l).getByRole('searchbox', { name: 'Operasyon ara' });
    expect(document.activeElement).toBe(ara);
    // Boş aramada Enter bir şey eklemez.
    fireEvent.keyDown(ara, { key: 'Enter' });
    expect(screen.getByRole('dialog', { name: 'Adım ekle' })).toBe(l);
    fireEvent.change(ara, { target: { value: 'ÇİNKO' } });
    const satirlar = () => [...l.querySelectorAll<HTMLElement>('.tc-rr1-tile')];
    expect(satirlar().map((x) => x.querySelector('b')?.textContent)).toEqual(['Çinko kaplama', 'Çinko nikel kaplama']);
    fireEvent.keyDown(ara, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(satirlar()[0]);
    fireEvent.keyDown(satirlar()[0]!, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(satirlar()[1]);
    fireEvent.keyDown(satirlar()[1]!, { key: 'ArrowUp' });
    fireEvent.keyDown(satirlar()[0]!, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(ara);
    // Listede gezerken Delete arkadaki seçili adımı silmez.
    fireEvent.keyDown(satirlar()[0]!, { key: 'Delete' });
    expect(within(hat(bolge)).getByRole('button', { name: 'OP 10 Tornalama' })).toBeTruthy();
    fireEvent.keyDown(ara, { key: 'Escape' });
    listeYok();
    expect(document.activeElement).toBe(secDugmesi(bolge));
    l = listeAc(bolge);
    ara = within(l).getByRole('searchbox', { name: 'Operasyon ara' });
    fireEvent.change(ara, { target: { value: 'çinko nik' } });
    fireEvent.keyDown(ara, { key: 'Enter' });
    listeYok();
    expect(within(hat(bolge)).getByRole('button', { name: /Çinko nikel kaplama$/ }).getAttribute('aria-pressed')).toBe('true');
    await waitFor(() => { expect(k.govde).not.toBeNull(); }, BEKLE);
    expect(k.govde?.adimlar.map((x) => x.opNo)).toEqual([10, null, 20, 30]);
  }, 30000);

  it('düğmeye yeniden ya da dışarı basınca liste kapanır; "+" listesiyle aynı anda açık kalmaz', async () => {
    kur();
    const bolge = await ac();
    listeAc(bolge);
    fireEvent.pointerDown(secDugmesi(bolge));
    fireEvent.click(secDugmesi(bolge));
    listeYok();
    listeAc(bolge);
    const arti = within(hat(bolge)).getByRole('button', { name: 'OP 10 ardına adım ekle' });
    fireEvent.pointerDown(arti);
    listeYok();
    fireEvent.click(arti);
    expect(screen.getAllByRole('dialog', { name: 'Adım ekle' })).toHaveLength(1);
    expect(within(screen.getByRole('dialog', { name: 'Adım ekle' })).getByRole('region', { name: 'Dal' })).toBeTruthy();
  }, 30000);

  it('onay bekleyen revizyonda şerit ve Adım işlemleri menüsü yoktur, nedeni yazar', async () => {
    sunucuKur(YONETICI, { durum: rotaDurumu([revizyonOrnegi('71', 'A', 'yururlukte', 3), revizyonOrnegi('72', 'B', 'onay', 4, UC())]) });
    rrAc('/recete-rota/schema');
    const bolge = await screen.findByRole('region', { name: 'Ürün ve rotalar' });
    await waitFor(() => { expect(bolge.querySelector('.tc-rr1-hatli')).not.toBeNull(); });
    expect(within(bolge).queryByRole('group', { name: 'Operasyonlar' })).toBeNull();
    expect(within(bolge).getByText(/^Rev B onay bekliyor; onaylanana/)).toBeTruthy();
    fireEvent.click(within(hat(bolge)).getByRole('button', { name: 'OP 10 Tornalama' }));
    expect(within(panel(bolge)).queryByRole('button', { name: 'Adım işlemleri' })).toBeNull();
  }, 30000);

  it('katalogda operasyon yoksa şerit bunu söyler', async () => {
    sunucuKur(YONETICI, { durum: { ...rotaDurumu([revizyonOrnegi('72', 'B', 'taslak', 4, UC())]), opdefs: [] } });
    const bolge = await ac();
    expect(listeAc(bolge).textContent).toContain('Katalogda operasyon yok.');
  }, 30000);
});
