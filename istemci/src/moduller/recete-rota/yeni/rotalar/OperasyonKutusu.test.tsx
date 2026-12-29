import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, createEvent, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { json, rrAc, sunucuKur, YONETICI } from '../test-ortak.tsx';
import { adimOrnegi, revizyonOrnegi, rotaDurumu } from './test-veri.ts';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); try { localStorage.clear(); } catch { /* test ortamında depo yoksa */ } });

// Yatay hatta adım eklemenin tek yeri operasyon kutusudur (5358): yazınca arar, yanındaki düğme yeri söyler ve değiştirir. İstasyon ve süreler
// panelin temel satırındadır (4631). Delete siler, Alt+sağ ok gezer.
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

const kutu = (b: HTMLElement) => within(b).getByRole<HTMLInputElement>('combobox', { name: 'Operasyon ekle' });
const yer = (b: HTMLElement) => within(b).getByRole('button', { name: /^Nereye eklensin: / }).textContent;
const yerSec = (b: HTMLElement, ad: string) => {
  fireEvent.click(within(b).getByRole('button', { name: /^Nereye eklensin: / }));
  fireEvent.click(screen.getByRole('menuitem', { name: ad }));
};
const listeAc = (b: HTMLElement) => { fireEvent.focus(kutu(b)); return screen.getByRole('listbox', { name: 'Operasyonlar' }); };
const listeYok = () => { expect(screen.queryByRole('listbox', { name: 'Operasyonlar' })).toBeNull(); };
const yaz = (b: HTMLElement, v: string) => { kutu(b).focus(); fireEvent.change(kutu(b), { target: { value: v } }); };
const tus = (b: HTMLElement, key: string) => { fireEvent.keyDown(kutu(b), { key }); };
const adlar = () => screen.queryAllByRole('option').filter((x) => x.closest('[aria-label="Operasyonlar"]')).map((x) => x.querySelector('span')?.textContent);
const kaplamali = () => {
  const d = rotaDurumu([revizyonOrnegi('72', 'B', 'taslak', 4, UC())]);
  const kaplama = { group: 'kaplama', groupName: 'Kaplama', stationId: null, setup: null, cycle: null, aktif: true };
  return { ...d, opdefs: [...(d.opdefs ?? []), { id: '24', code: 'CNK', abbr: 'ZN', name: 'Çinko kaplama', ...kaplama }, { id: '25', code: 'CNN', abbr: 'ZNN', name: 'Çinko nikel kaplama', ...kaplama }] };
};

describe('5358 operasyon kutusu ve temel satır', () => {
  const panel = (b: HTMLElement) => within(b).getByRole('complementary', { name: 'Düzenleme paneli' });

  it('kutu tektir ve eklenecek yeri söyler; listeden seçilen operasyon seçili adımın ardına eklenir ve seçilir, liste kapanır', async () => {
    const k = kur();
    const bolge = await ac();
    expect(within(bolge).getAllByRole('combobox', { name: /ekle/ })).toHaveLength(1);
    expect(yer(bolge)).toBe('OP 30 ardına');
    fireEvent.click(within(hat(bolge)).getByRole('button', { name: 'OP 10 Tornalama' }));
    expect(yer(bolge)).toBe('OP 10 ardına');
    const l = listeAc(bolge);
    expect(kutu(bolge).getAttribute('aria-expanded')).toBe('true');
    // Listenin içinde ikinci bir arama alanı yoktur: aranan kutuya yazılır.
    expect(screen.queryByRole('searchbox')).toBeNull();
    fireEvent.click(within(l).getByRole('option', { name: /Tornalama/ }));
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
    expect(within(hat(bolge)).queryAllByRole('button', { name: /^(Giren|Yan ürün) ekle/ })).toHaveLength(0);
    fireEvent.click(within(hat(bolge)).getByRole('button', { name: 'OP 20 Tornalama' }));
    expect(within(hat(bolge)).getAllByRole('button', { name: /^(Giren|Yan ürün) ekle/ }).map((x) => x.getAttribute('aria-label')))
      .toEqual(['Giren ekle: OP 20', 'Yan ürün ekle: OP 20']);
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

  it('hatta taşınan karta, silinince komşu karta odak kalır: ikinci taşıma ve Ctrl+Z klavyeden işler', async () => {
    kur();
    const bolge = await ac();
    // Taşınan adımların numarası sıradan yazılır; kart kimliğiyle izlenir.
    const kartlar = () => [...hat(bolge).querySelectorAll<HTMLElement>('[data-hk]')].map((x) => x.dataset.hk);
    const odakta = (key: string, ek = {}) => { fireEvent.keyDown(document.activeElement ?? document.body, { key, ...ek }); };
    const kart10 = within(hat(bolge)).getByRole('button', { name: 'OP 10 Tornalama' });
    kart10.focus();
    fireEvent.click(kart10);
    odakta('ArrowRight', { altKey: true, shiftKey: true });
    await waitFor(() => { expect(kartlar()).toEqual(['o20', 'o10', 'o30']); }, BEKLE);
    odakta('ArrowRight', { altKey: true, shiftKey: true });
    await waitFor(() => { expect(kartlar()).toEqual(['o20', 'o30', 'o10']); }, BEKLE);
    // Son adım silinince odak önündekinedir.
    odakta('Delete');
    await waitFor(() => { expect(kartlar()).toEqual(['o20', 'o30']); }, BEKLE);
    expect((document.activeElement as HTMLElement).dataset.hk).toBe('o30');
    odakta('z', { ctrlKey: true });
    await waitFor(() => { expect(kartlar()).toEqual(['o20', 'o30', 'o10']); }, BEKLE);
    // Art arda geri alma da klavyeden işler: iki taşıma sırayla döner, yinele de öyle.
    odakta('z', { ctrlKey: true });
    await waitFor(() => { expect(kartlar()).toEqual(['o20', 'o10', 'o30']); }, BEKLE);
    odakta('z', { ctrlKey: true });
    await waitFor(() => { expect(kartlar()).toEqual(['o10', 'o20', 'o30']); }, BEKLE);
    odakta('y', { ctrlKey: true });
    await waitFor(() => { expect(kartlar()).toEqual(['o20', 'o10', 'o30']); }, BEKLE);
  }, 30000);

  it.each([['OP 10 Tornalama', 1, 'o20'], ['OP 30 Tornalama', 3, 'o30']])('%s ardına eklenen kart odaktayken geri alınınca odak onun sırasındaki ya da sondaki karta geçer: Ctrl+Y ile adım geri gelir', async (onceki, sira, odak) => {
    kur();
    const bolge = await ac();
    const kartlar = () => [...hat(bolge).querySelectorAll<HTMLElement>('[data-hk]')];
    const odakta = (key: string) => { fireEvent.keyDown(document.activeElement ?? document.body, { key, ctrlKey: true }); };
    fireEvent.click(within(hat(bolge)).getByRole('button', { name: onceki }));
    fireEvent.click(within(listeAc(bolge)).getByRole('option', { name: /Tornalama/ }));
    await waitFor(() => { expect(kartlar()).toHaveLength(4); }, BEKLE);
    kartlar()[sira]!.focus();
    odakta('z');
    await waitFor(() => { expect(kartlar().map((x) => x.dataset.hk)).toEqual(['o10', 'o20', 'o30']); }, BEKLE);
    expect((document.activeElement as HTMLElement).dataset.hk).toBe(odak);
    odakta('y');
    await waitFor(() => { expect(kartlar()).toHaveLength(4); }, BEKLE);
  }, 30000);

  it('listeden satır bir adım kartının üstüne sürüklenip bırakılınca o adımın ardına eklenir', async () => {
    const k = kur();
    const bolge = await ac();
    const satir = within(listeAc(bolge)).getByRole('option', { name: /Tornalama/ });
    const katman = satir.closest('[data-parca="operasyon-listesi"]')!;
    expect(katman.classList.contains('tc-rr1-ekle-suruk')).toBe(false);
    let suruklerken = false;
    const kart = within(hat(bolge)).getByRole('button', { name: 'OP 20 Tornalama' });
    kart.addEventListener('dragover', () => { suruklerken = katman.classList.contains('tc-rr1-ekle-suruk'); }, { once: true });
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
    const satir = within(listeAc(bolge)).getByRole('option', { name: /Tornalama/ });
    const katman = satir.closest('[data-parca="operasyon-listesi"]')!;
    const dataTransfer = { setData: () => undefined, getData: () => '', effectAllowed: 'copy', dropEffect: 'none' };
    fireEvent.dragStart(satir, { dataTransfer });
    await waitFor(() => { expect(katman.classList.contains('tc-rr1-ekle-suruk')).toBe(true); }, BEKLE);
    fireEvent.dragEnd(satir, { dataTransfer });
    expect(katman.isConnected).toBe(true);
    expect(katman.classList.contains('tc-rr1-ekle-suruk')).toBe(false);
    expect(within(hat(bolge)).getAllByRole('button', { name: /Tornalama$/ })).toHaveLength(3);
  }, 30000);

  it('yazınca arar: ok ile gezilir, Enter seçili satırı ekler ve odak kutuda kalır; boş kutuda Enter bir şey eklemez', async () => {
    const k = kur();
    sunucuKur(YONETICI, { durum: kaplamali(), yazmalar: { 'POST /rota/revizyonlar/72/kaydet': (g) => { k.govde = g as Govde; return json(200, { id: 72, durum: 'taslak', surum: 5 }); } } });
    const bolge = await ac();
    fireEvent.click(within(hat(bolge)).getByRole('button', { name: 'OP 10 Tornalama' }));
    kutu(bolge).focus();
    tus(bolge, 'Enter');
    expect(within(hat(bolge)).getAllByRole('button', { name: /^(OP \d+|yeni|Yeni).* (Tornalama|kaplama)$/ })).toHaveLength(3);
    yaz(bolge, 'ÇİNKO');
    expect(adlar()).toEqual(['Çinko kaplama', 'Çinko nikel kaplama']);
    const etkin = () => document.getElementById(kutu(bolge).getAttribute('aria-activedescendant') ?? '')?.querySelector('span')?.textContent;
    expect(etkin()).toBe('Çinko kaplama');
    tus(bolge, 'ArrowDown');
    expect(etkin()).toBe('Çinko nikel kaplama');
    tus(bolge, 'ArrowUp');
    expect(etkin()).toBe('Çinko kaplama');
    // Kutuda yazarken Delete arkadaki seçili adımı silmez.
    tus(bolge, 'Delete');
    expect(within(hat(bolge)).getByRole('button', { name: 'OP 10 Tornalama' })).toBeTruthy();
    // Esc önce yazıyı siler, sonra listeyi kapatır.
    tus(bolge, 'Escape');
    expect(kutu(bolge).value).toBe('');
    expect(screen.getByRole('listbox', { name: 'Operasyonlar' })).toBeTruthy();
    tus(bolge, 'Escape');
    listeYok();
    yaz(bolge, 'çinko nik');
    tus(bolge, 'Enter');
    listeYok();
    expect(document.activeElement).toBe(kutu(bolge));
    expect(kutu(bolge).value).toBe('');
    expect(within(hat(bolge)).getByRole('button', { name: /Çinko nikel kaplama$/ }).getAttribute('aria-pressed')).toBe('true');
    await waitFor(() => { expect(k.govde).not.toBeNull(); }, BEKLE);
    expect(k.govde?.adimlar.map((x) => x.opNo)).toEqual([10, null, 20, 30]);
  }, 30000);

  it('art arda yazılan adımlar sırayla eklenir, süre de yazılır; okunmayan süre eklenmez', async () => {
    const k = kur();
    const bolge = await ac();
    fireEvent.click(within(hat(bolge)).getByRole('button', { name: 'OP 10 Tornalama' }));
    yaz(bolge, 'torna 30 5');
    tus(bolge, 'Enter');
    yaz(bolge, 'torna 10 2');
    tus(bolge, 'Enter');
    await waitFor(() => { expect(k.govde?.adimlar).toHaveLength(5); }, BEKLE);
    expect(k.govde?.adimlar.map((x) => [x.opNo, x.islemSuresiDk])).toEqual([[10, 5], [null, 5], [null, 2], [20, 5], [30, null]]);
    yaz(bolge, 'torna 1 2 3');
    expect(kutu(bolge).getAttribute('aria-invalid')).toBe('true');
    tus(bolge, 'Enter');
    expect(kutu(bolge).value).toBe('torna 1 2 3');
  }, 30000);

  it('grup düğmesi listeyi daraltır; yeniden basınca hepsi gelir', async () => {
    sunucuKur(YONETICI, { durum: kaplamali() });
    const bolge = await ac();
    listeAc(bolge);
    const grup = within(screen.getByRole('group', { name: 'Operasyon grubu' })).getByRole('button', { name: 'Kaplama' });
    expect(adlar()).toHaveLength(3);
    fireEvent.click(grup);
    expect(adlar()).toEqual(['Çinko kaplama', 'Çinko nikel kaplama']);
    fireEvent.click(grup);
    expect(adlar()).toHaveLength(3);
  }, 30000);

  it('1110 a: gruplama iş merkezine çevrilir, istasyonu olmayan "İstasyonsuz" altındadır; seçim yeniden açılışta kalır', async () => {
    // Aynı operasyon grubunda biri istasyonlu, biri istasyonsuz: iki gruplama ayrı sonuç verir.
    const d = kaplamali();
    sunucuKur(YONETICI, { durum: { ...d, opdefs: [...d.opdefs, { ...d.opdefs[0]!, id: '26', code: 'ELI', abbr: 'EL', name: 'El işi', stationId: null }] } });
    let bolge = await ac();
    listeAc(bolge);
    fireEvent.click(within(screen.getByRole('group', { name: 'Gruplama' })).getByRole('button', { name: 'İş merkezi' }));
    const merkezler = () => within(screen.getByRole('group', { name: 'İş merkezi' })).getAllByRole('button').map((x) => x.textContent);
    expect(merkezler()).toEqual(['IM1 Talaşlı imalat', 'İstasyonsuz']);
    expect(adlar()).toEqual(['Tornalama', 'Çinko kaplama', 'Çinko nikel kaplama', 'El işi']);
    fireEvent.click(screen.getByRole('button', { name: 'IM1 Talaşlı imalat' }));
    expect(adlar()).toEqual(['Tornalama']);
    // Seçili süzgeç öteki gruplamada yoktur: gruplama değişince kalkar, yoksa liste boş kalırdı.
    fireEvent.click(screen.getByRole('button', { name: 'Operasyon grubu' }));
    expect(adlar()).toHaveLength(4);
    fireEvent.click(screen.getByRole('button', { name: 'İş merkezi' }));
    cleanup();
    bolge = await ac();
    listeAc(bolge);
    expect(merkezler()).toEqual(['IM1 Talaşlı imalat', 'İstasyonsuz']);
  }, 30000);

  it('hiçbir operasyonun iş merkezi yoksa gruplama seçimi çıkmaz, saklı iş merkezi tercihi operasyon grubunu gizlemez', async () => {
    try { localStorage.setItem('tc-rr1-palet-gruplama', 'merkez'); } catch { /* test ortamında depo yoksa */ }
    const d = kaplamali();
    sunucuKur(YONETICI, { durum: { ...d, opdefs: d.opdefs.map((o) => ({ ...o, stationId: null })) } });
    const bolge = await ac();
    listeAc(bolge);
    expect(within(screen.getByRole('group', { name: 'Operasyon grubu' })).getByRole('button', { name: 'Kaplama' })).toBeTruthy();
    expect(screen.queryByRole('group', { name: 'Gruplama' })).toBeNull();
  }, 30000);

  it('yer düğmesi başa, sona ve yeni dala ekletir; son adımdan dal ayrılmaz, nedeni yazar', async () => {
    const k = kur();
    const bolge = await ac();
    fireEvent.click(within(bolge).getByRole('button', { name: /^Nereye eklensin: / }));
    expect(screen.getByRole('menuitem', { name: /OP 30 ardından yeni dal ayır/ }).getAttribute('aria-disabled')).toBe('true');
    fireEvent.keyDown(screen.getByRole('menuitem', { name: 'Rotanın başına' }), { key: 'Escape' });
    yerSec(bolge, 'Rotanın başına');
    expect(yer(bolge)).toBe('Rotanın başına');
    fireEvent.click(within(hat(bolge)).getByRole('button', { name: 'OP 10 Tornalama' }));
    yerSec(bolge, 'OP 10 ardından yeni dal ayır');
    expect(yer(bolge)).toBe('OP 10 ardından Dal A');
    expect(document.activeElement).toBe(kutu(bolge));
    yaz(bolge, 'torna');
    tus(bolge, 'Enter');
    fireEvent.click(within(hat(bolge)).getByRole('button', { name: 'OP 30 Tornalama' }));
    fireEvent.click(within(panel(bolge)).getByRole('tab', { name: /^Akış ve dal/ }));
    fireEvent.click(within(panel(bolge)).getByRole('button', { name: 'Kolları burada birleştir (Dal A)' }));
    await waitFor(() => { expect(k.govde).not.toBeNull(); }, BEKLE);
    expect(k.govde?.adimlar.map((x) => [x.opNo, x.dal])).toEqual([[10, null], [null, 'A'], [20, null], [30, null]]);
  }, 30000);

  it('dışarı basınca liste kapanır; hattaki "+" yeri değiştirip kutuyu odaklar', async () => {
    kur();
    const bolge = await ac();
    listeAc(bolge);
    const arti = within(hat(bolge)).getByRole('button', { name: 'OP 10 ardına adım ekle' });
    fireEvent.pointerDown(arti);
    listeYok();
    fireEvent.click(arti);
    expect(screen.getAllByRole('listbox', { name: 'Operasyonlar' })).toHaveLength(1);
    expect(document.activeElement).toBe(kutu(bolge));
    expect(yer(bolge)).toBe('OP 10 ardına');
  }, 30000);

  it('onay bekleyen revizyonda kutu ve Adım işlemleri menüsü yoktur, nedeni yazar', async () => {
    sunucuKur(YONETICI, { durum: rotaDurumu([revizyonOrnegi('71', 'A', 'yururlukte', 3), revizyonOrnegi('72', 'B', 'onay', 4, UC())]) });
    rrAc('/recete-rota/schema');
    const bolge = await screen.findByRole('region', { name: 'Ürün ve rotalar' });
    await waitFor(() => { expect(bolge.querySelector('.tc-rr1-hatli')).not.toBeNull(); });
    expect(within(bolge).getByText(/^\s*Onay sürerken değişmez$/)).toBeTruthy();
    expect(within(bolge).getByText(/^Rev B onay bekliyor: plan/)).toBeTruthy();
    expect(within(bolge).queryByRole('combobox', { name: 'Operasyon ekle' })).toBeNull();
    fireEvent.click(within(hat(bolge)).getByRole('button', { name: 'OP 10 Tornalama' }));
    expect(within(panel(bolge)).queryByRole('button', { name: 'Adım işlemleri' })).toBeNull();
  }, 30000);

  it('seçili adım alt parçanınsa yerin adında o parçanın kodu yazar: hattaki aynı numaralı adım sanılmaz', async () => {
    const ym = { id: '13', kayitNo: 13, code: 'YM-0013', name: 'Örnek ara parça', type: 'yari' as const, unit: 'adet', cost: null, stock: null, min: null, aktif: true, kategori: null, kategoriAdi: null, girdiOlabilir: true };
    const d = rotaDurumu([
      revizyonOrnegi('72', 'A', 'taslak', 4, [adimOrnegi({ ins: [{ itemId: '13', qty: 1, scrap: 0 }] }), adimOrnegi({ id: 'o20', seq: 20, opNo: 20, ins: [] })]),
      { ...revizyonOrnegi('82', 'A', 'taslak', 4, [adimOrnegi({ id: 'p10', proc: null, cycle: null })]), itemId: '13' },
    ]);
    sunucuKur(YONETICI, { durum: { ...d, items: [...(d.items ?? []), ym] } });
    const bolge = await ac();
    expect(yer(bolge)).toBe('OP 20 ardına');
    fireEvent.click(within(bolge).getByRole('button', { name: 'Eksikler: 1' }));
    fireEvent.click(screen.getByRole('menuitem', { name: /^YM-0013/ }));
    expect(yer(bolge)).toBe('YM-0013: OP 10 ardına');
    listeAc(bolge);
    expect(document.querySelector('.tc-rr1-opl-bilgi')?.textContent).toContain('YM-0013: OP 10 ardına');
  }, 30000);

  it('seçim yokken operasyon ana hattın sonuna eklenir, dalın sonuna değil; kapalı operasyon listede yoktur', async () => {
    const d = rotaDurumu([revizyonOrnegi('72', 'B', 'taslak', 4, [adimOrnegi(), adimOrnegi({ id: 'o20', seq: 20, opNo: 20, ins: [] }), adimOrnegi({ id: 'o30', seq: 30, opNo: 30, dal: 'A', ins: [] })])]);
    const ilk = d.opdefs![0]!;
    sunucuKur(YONETICI, { durum: { ...d, opdefs: [...d.opdefs!, { ...ilk, id: '29', code: 'ESKI', abbr: 'ESK', name: 'Kapalı operasyon', aktif: false }] } });
    const bolge = await ac();
    expect(yer(bolge)).toBe('OP 20 ardına');
    listeAc(bolge);
    expect(adlar()).not.toContain('Kapalı operasyon');
    expect(adlar().length).toBeGreaterThan(0);
  }, 30000);

  it('katalogda operasyon yoksa liste bunu söyler', async () => {
    sunucuKur(YONETICI, { durum: { ...rotaDurumu([revizyonOrnegi('72', 'B', 'taslak', 4, UC())]), opdefs: [] } });
    const bolge = await ac();
    expect(listeAc(bolge).parentElement?.textContent).toContain('Katalogda operasyon yok.');
  }, 30000);
});
