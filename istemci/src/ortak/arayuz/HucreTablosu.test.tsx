import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRef, useState } from 'react';
import { act, cleanup, createEvent, fireEvent, render, screen, within } from '@testing-library/react';
import { HucreTablosu, type HucreTabloKolu, type HucreTabloSutunu, type HucreTablosuOzellikleri, type TabloMesaji } from './HucreTablosu.tsx';
import type { YazmaOlayi } from './hucre-secimi.ts';

interface Satir { k: string; op: string; yer: string; sure: string; baslik?: string; p?: string }
const SUTUNLAR: HucreTabloSutunu<Satir>[] = [
  { anahtar: 'no', baslik: 'No', en: 50, kilitli: true },
  { anahtar: 'op', baslik: 'Operasyon', en: 120 },
  { anahtar: 'yer', baslik: 'İstasyon', en: 120, serbest: true },
  { anahtar: 'sure', baslik: 'Süre', en: 80, sag: true, sayi: true },
];
const satir = (k: string, op = '', yer = '', sure = ''): Satir => ({ k, op, yer, sure });
const ILK = [satir('a', 'FRZ', 'T1', '5'), satir('b', 'TOR', 'T2', '6'), satir('c', 'KNT', 'T3', '7')];
const okuSatir = (t: Satir, s: string) => (s === 'no' ? t.k.toUpperCase() : (t as unknown as Record<string, string>)[s] ?? '');

let olaylar: YazmaOlayi[] = [];
let listeYaz: (f: (l: Satir[]) => Satir[]) => void = () => undefined;
const kol = createRef<HucreTabloKolu>();
beforeEach(() => { olaylar = []; });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function Deneme({ ilk, ...ek }: { ilk: Satir[] } & Partial<HucreTablosuOzellikleri<Satir>>) {
  const [liste, yaz] = useState(ilk);
  const [mesaj, mesajYaz] = useState<TabloMesaji | null>(null);
  listeYaz = yaz;
  return (
    <HucreTablosu<Satir> etiket="Deneme" satirlar={liste} kimlik={(t) => t.k} sutunlar={SUTUNLAR} oku={okuSatir} yazabilir mesaj={mesaj} bildir={mesajYaz} kol={kol}
      araSatir={(t) => t.baslik ?? null}
      degistir={(o) => { olaylar.push(o); yaz((l) => l.map((t) => o.hucreler.filter((h) => h.satir === t.k).reduce<Satir>((x, h) => ({ ...x, [h.sutun]: h.deger }), t))); }} {...ek} />
  );
}
const kur = (ek: Partial<HucreTablosuOzellikleri<Satir>> = {}, ilk = ILK) => { render(<Deneme ilk={ilk} {...ek} />); return screen.getByRole('grid'); };
const h = (r: number, c: number) => screen.getByRole('grid').querySelector<HTMLElement>(`td[data-r="${String(r)}"][data-c="${String(c)}"]`)!;
const bas = (r: number, c: number, ek = {}) => { fireEvent.pointerDown(h(r, c), { button: 0, pointerType: 'mouse', ...ek }); fireEvent.pointerUp(h(r, c)); };
const tus = (key: string, ek = {}) => { fireEvent.keyDown(screen.getByRole('grid'), { key, ...ek }); };
const pano = (metin = '') => { const d = { metin, getData: () => d.metin, setData: (_t: string, m: string) => { d.metin = m; } }; return d; };
const olay = (ad: 'copy' | 'cut' | 'paste', d: ReturnType<typeof pano>) => { fireEvent(screen.getByRole('grid'), createEvent[ad](screen.getByRole('grid'), { clipboardData: d })); return d; };
const yapistir = (m: string) => olay('paste', pano(m));
const yazilanlar = () => olaylar.map((o) => o.hucreler.map((x) => `${x.satir}.${x.sutun}=${x.deger}`));
const giris = () => screen.getByRole<HTMLInputElement>(screen.queryByRole('combobox') === null ? 'textbox' : 'combobox');

describe('HucreTablosu', () => {
  it('basınca seçer, yazmaya başlayınca eskisinin yerine yazar; Enter bir kez yazar ve alta iner', () => {
    kur();
    bas(0, 1);
    expect(screen.queryByRole('textbox')).toBeNull();
    tus('D');
    expect(giris().value).toBe('D');
    fireEvent.change(giris(), { target: { value: 'DEL' } });
    const g = giris();
    fireEvent.keyDown(g, { key: 'Enter' });
    fireEvent.blur(g);
    expect(yazilanlar()).toEqual([['a.op=DEL']]);
    expect(h(1, 1).dataset.odak).toBe('');
  });
  it('F2 var olan metni açar, Esc değiştirmeden kapatır ve seçim kalır', () => {
    kur();
    bas(1, 3);
    tus('F2');
    expect(giris().value).toBe('6');
    fireEvent.change(giris(), { target: { value: '99' } });
    fireEvent.keyDown(giris(), { key: 'Escape' });
    expect([olaylar, h(1, 3).textContent, h(1, 3).dataset.odak]).toEqual([[], '6', '']);
  });
  it('yapıştırma seçili hücreden başlar, tek olaydır; boş satır yerini korur', () => {
    kur();
    bas(0, 3);
    yapistir('50\n\n70\n');
    expect(yazilanlar()).toEqual([['a.sure=50', 'b.sure=', 'c.sure=70']]);
    expect(screen.getByRole('status').textContent).toContain('3 satır yapıştırıldı; 1 hücre boşaltıldı.');
  });
  it('kopyalayıp aynı yere yapıştırınca olay doğmaz; bütün satır kopyası başka satıra kendi sütunlarıyla gider', () => {
    kur();
    fireEvent.pointerDown(screen.getByRole('grid').querySelector('tbody th[data-r="0"]')!, { button: 0, pointerType: 'mouse' });
    const d = olay('copy', pano());
    expect(d.metin).toBe('A\tFRZ\tT1\t5');
    olay('paste', d);
    expect(olaylar).toEqual([]);
    fireEvent.pointerDown(screen.getByRole('grid').querySelector('tbody th[data-r="1"]')!, { button: 0, pointerType: 'mouse' });
    olay('paste', d);
    expect(yazilanlar()).toEqual([['b.op=FRZ', 'b.yer=T1', 'b.sure=5']]);
  });
  it('kesme panoya yazar ve tek olayla boşaltır', () => {
    kur();
    bas(0, 2);
    bas(1, 3, { shiftKey: true });
    expect(olay('cut', pano()).metin).toBe('T1\t5\nT2\t6');
    expect(yazilanlar()).toEqual([['a.yer=', 'a.sure=', 'b.yer=', 'b.sure=']]);
  });
  it('yazı kutusu açıkken tablo yapıştırması çalışmaz', () => {
    kur();
    bas(0, 1);
    tus('F2');
    const e = createEvent.paste(giris(), { clipboardData: pano('X\nY') });
    fireEvent(giris(), e);
    expect([olaylar, e.defaultPrevented]).toEqual([[], false]);
  });
  it('pano okunamazsa hiçbir şey yazılmaz, Ctrl+V istenir', async () => {
    kur();
    bas(0, 1);
    olay('copy', pano());
    bas(1, 1);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { readText: () => Promise.reject(new Error('izin yok')) } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Yapıştır' })); await Promise.resolve(); });
    expect(olaylar).toEqual([]);
    expect(screen.getByRole('status').textContent).toContain('Ctrl+V');
  });
  it('araya satır girince seçim aynı satırda kalır; seçili satır kalkınca aynı sıradakine geçer', () => {
    kur();
    bas(1, 2);
    act(() => { listeYaz((l) => [satir('yeni'), ...l]); });
    expect(h(2, 2).dataset.odak).toBe('');
    act(() => { listeYaz((l) => l.filter((t) => t.k !== 'b')); });
    expect([h(2, 2).dataset.odak, h(2, 2).textContent]).toEqual(['', 'T3']);
  });
  it('yazılan satır kalkarsa yazılan metin söylenir', () => {
    kur();
    bas(1, 2);
    tus('F2');
    fireEvent.change(giris(), { target: { value: 'yarım yazı' } });
    act(() => { listeYaz((l) => l.filter((t) => t.k !== 'b')); });
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.getByRole('status').textContent).toContain('yarım yazı');
  });
  it('pano izni beklenirken satır kalkarsa ya da tablo salt okunur olursa eski hâline yazılmaz', async () => {
    let ver: (m: string) => void = () => undefined;
    vi.stubGlobal('navigator', { ...navigator, clipboard: { readText: () => new Promise<string>((c) => { ver = c; }) } });
    const { rerender } = render(<Deneme ilk={ILK} />);
    bas(1, 1);
    fireEvent.click(screen.getByRole('button', { name: 'Yapıştır' }));
    act(() => { listeYaz((l) => l.filter((t) => t.k !== 'b')); });
    await act(async () => { ver('X'); await Promise.resolve(); });
    expect(yazilanlar()).toEqual([['c.op=X']]);
    fireEvent.click(screen.getByRole('button', { name: 'Yapıştır' }));
    rerender(<Deneme ilk={ILK} yazabilir={false} />);
    await act(async () => { ver('Y'); await Promise.resolve(); });
    expect(olaylar).toHaveLength(1);
    expect(screen.getByRole('status').textContent).toContain('salt okunur');
  });
  it('yazarken tablo salt okunur olursa yazılan metin söylenir', () => {
    const { rerender } = render(<Deneme ilk={ILK} />);
    bas(0, 1);
    tus('F2');
    fireEvent.change(giris(), { target: { value: 'YARIM' } });
    rerender(<Deneme ilk={ILK} yazabilir={false} />);
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.getByRole('status').textContent).toContain('Tablo salt okunur oldu, yazdığın kaydolmadı. Yazılan: YARIM');
    expect(olaylar).toHaveLength(0);
  });
  it('ara satır atlanır: yapıştırılan metin altındaki veri satırına gider, kopyaya girmez', () => {
    kur({}, [ILK[0]!, { ...satir('p'), baslik: 'ORN-2 parçası' }, ILK[1]!]);
    bas(0, 3);
    yapistir('50\n60');
    expect(yazilanlar()).toEqual([['a.sure=50', 'b.sure=60']]);
    tus('a', { ctrlKey: true });
    expect(olay('copy', pano()).metin.split('\n')).toHaveLength(2);
  });
  describe('gruplu tablo', () => {
    const PARCALI: Satir[] = [
      { ...satir('p1'), baslik: 'ORN-1', p: '1' }, { ...satir('a', 'FRZ'), p: '1' }, { ...satir('b', 'TOR'), p: '1' },
      { ...satir('p2'), baslik: 'ORN-2', p: '2' }, { ...satir('c', 'KNT'), p: '2' }, { ...satir('p3'), baslik: 'ORN-3', p: '3' },
    ];
    const grup = (t: Satir) => t.p ?? '';
    const ozet = () => olaylar.map((o) => [o.grup, o.hucreler.map((x) => `${x.satir}=${x.deger}`).join(), o.yeniSatirlar.map((y) => y.hucreler.op?.deger).join(), o.sigmayanSatir]);
    it('yapıştırma parçanın dışına taşmaz, sığmayan o parçaya yeni satırdır; sınır parça başınadır', () => {
      const coz = vi.fn((_t: Satir | null, _s: string, metin: string) => ({ deger: metin }));
      kur({ grup, coz, yeniSatirSiniri: (g) => (g === '1' ? 1 : 0) }, PARCALI);
      bas(2, 1);
      yapistir('A\nB\nC');
      expect(ozet()).toEqual([['1', 'b=A', 'B', 1]]);
      expect(coz.mock.calls.map((x) => [(x[0] as Satir | null)?.k ?? null, (x as unknown[])[3]])).toEqual(expect.arrayContaining([['b', '1'], [null, '1']]));
    });
    it('başlığı seçili boş parçaya yapıştırılan o parçaya eklenir', () => {
      kur({ grup }, PARCALI);
      act(() => { kol.current!.git('p3', 'op'); });
      yapistir('A\nB');
      expect(ozet()).toEqual([['3', '', 'A,B', 0]]);
    });
    it('birden çok parçaya yayılan seçimde hepsine sırayla yazılır, satır eklenmez, sığmayan sayılır', () => {
      kur({ grup }, PARCALI);
      bas(2, 1);
      bas(4, 1, { shiftKey: true });
      yapistir('A\nB\nC');
      expect(ozet()).toEqual([[null, 'b=A,c=B', '', 1]]);
    });
    const parca = (k: string, p: string, ...opler: string[]): Satir[] => [{ ...satir(k), baslik: `ORN-${p}`, p }, ...opler.map((op, i) => ({ ...satir(`${k}${String(i)}`, op), p }))];
    it.each([['arada başka parça', parca('o', '2', 'KNT')], ['yan yana', []]])('aynı parça iki kez duruyorsa öteki kopyaya dokunulmaz (%s)', (_ad, orta) => {
      const l = [...parca('x', '1', 'FRZ', 'TOR'), ...orta, ...parca('y', '1', 'DEL', 'TAS')];
      kur({ grup }, l);
      bas(2, 1);
      yapistir('A\nB\nC');
      const y0 = l.findIndex((t) => t.k === 'y0');
      bas(y0, 1);
      tus('d', { ctrlKey: true });
      bas(y0 + 1, 1);
      tus('d', { ctrlKey: true });
      expect(ozet()).toEqual([['1', 'x1=A', 'B,C', 0], ['1', 'y1=DEL', '', 0]]);
    });
    it('seçim sonraki parçanın başlığında bitse de o parçaya yazılmaz', () => {
      kur({ grup }, [...parca('x', '1', 'FRZ'), ...parca('o', '2', 'KNT', 'DEL')]);
      bas(1, 1);
      tus('ArrowDown', { shiftKey: true });
      yapistir('A\nB\nC');
      expect(ozet()).toEqual([['1', 'x0=A', 'B,C', 0]]);
    });
    it('araya giren başka grubun satırı atlanır, ezilmez', () => {
      kur({ grup }, [...parca('x', '1', 'FRZ'), { ...satir('g', 'GIR'), p: 'giren' }, { ...satir('x9', 'TOR'), p: '1' }]);
      bas(1, 1);
      yapistir('A\nB\nC');
      expect(ozet()).toEqual([['1', 'x0=A,x9=B', 'C', 0]]);
    });
    it('iki parçaya yayılan seçim üçüncüye taşmaz, sığmayanı söyler', () => {
      kur({ grup }, [...parca('x', '1', 'FRZ'), ...parca('o', '2', 'KNT'), ...parca('z', '3', 'DEL', 'TAS')]);
      bas(1, 1);
      bas(3, 1, { shiftKey: true });
      yapistir('A\nB\nC\nD');
      expect(ozet()).toEqual([[null, 'x0=A,o0=B', '', 2]]);
      expect(screen.getByRole('status').textContent).toBe('2 satır yapıştırıldı; 2 satır sığmadı, yazılmadı.');
    });
    it('iki parça seçiliyken seçilmeyen üçüncü parçaya taşmaz', () => {
      kur({ grup }, [...PARCALI, { ...satir('d', 'YIK'), p: '3' }]);
      bas(2, 1);
      bas(4, 1, { shiftKey: true });
      yapistir('A\nB\nC');
      expect(ozet()).toEqual([[null, 'b=A,c=B', '', 1]]);
    });
    it('parçanın ilk satırı önceki parçadan doldurulmaz', () => {
      kur({ grup }, PARCALI);
      bas(4, 1);
      tus('d', { ctrlKey: true });
      expect(olaylar).toHaveLength(0);
    });
  });
  it('sütun eni: çift tık en uzun yazıya sığdırır, ekran saklıyorsa onun verdiği en geçerlidir', () => {
    Range.prototype.getBoundingClientRect = function en() { return { width: (this.startContainer.childNodes[this.startOffset]?.textContent ?? '').length * 10 } as DOMRect; };
    const enDegisti = vi.fn();
    kur({ enler: { yer: 90 }, enDegisti }, [satir('a', 'UZUN OPERASYON ADI'), satir('b', 'TOR')]);
    const en = (c: number) => document.querySelectorAll<HTMLElement>('col.tc-ht-sutun')[c]!.style.getPropertyValue('--ht-en');
    expect(en(2)).toBe('5.625rem');
    fireEvent.doubleClick(screen.getByRole('columnheader', { name: /Operasyon/ }).querySelector('.tc-ht-boy')!);
    expect(enDegisti).toHaveBeenCalledWith({ yer: 90, op: 183 });
    expect(en(1)).toBe('7.5rem');
  });
  it('salt okunur tablo kopyalanır, yazılmaz', () => {
    kur({ yazabilir: false });
    bas(0, 1);
    expect(olay('copy', pano()).metin).toBe('FRZ');
    tus('Delete');
    tus('d', { ctrlKey: true });
    tus('X');
    yapistir('DEL');
    expect(olaylar).toEqual([]);
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Yapıştır' })).toBeNull();
  });
  it('kapalı hücre açılmaz ve nedenini söyler', () => {
    kur({ kapali: (t, s) => (t.k === 'b' && s === 'sure' ? 'Fasonda gün yazılır.' : null) });
    bas(1, 3);
    tus('5');
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.getByRole('status').textContent).toContain('Fasonda gün yazılır.');
  });
  it('hatalı hücre işaretlidir, seçilince nedeni durum satırındadır', () => {
    kur({ hucreHali: (t, s) => (t.k === 'c' && s === 'op' ? { tur: 'hata', neden: 'Böyle operasyon yok.' } : null) });
    expect(h(2, 1).getAttribute('aria-invalid')).toBe('true');
    bas(2, 1);
    expect(screen.getByRole('status').textContent).toBe('Satır 3: Böyle operasyon yok.');
  });
  it('Enter işaretli öneriyi yazar; başka yere basınca yalnız yazılan metin yazılır', () => {
    kur({ oneriler: (_t, s) => (s === 'op' ? [{ metin: 'TAS', ad: 'TAS Taşlama' }, { metin: 'TAV', ad: 'TAV Tavlama' }] : []) });
    bas(0, 1);
    tus('t');
    fireEvent.change(giris(), { target: { value: 'ta' } });
    expect(within(screen.getByRole('listbox')).getAllByRole('option')).toHaveLength(2);
    fireEvent.keyDown(giris(), { key: 'ArrowDown' });
    fireEvent.keyDown(giris(), { key: 'Enter' });
    tus('t');
    fireEvent.change(giris(), { target: { value: 'ta' } });
    fireEvent.blur(giris());
    expect(yazilanlar()).toEqual([['a.op=TAV'], ['b.op=ta']]);
  });
  it('birebir yazılan kod kendisidir: noktalaması farklı öneri onun yerine geçmez, odak çıkınca da', () => {
    kur({ oneriler: (_t, s) => (s === 'op' ? [{ metin: 'T1-1', ad: 'T1-1 Torna' }, { metin: 'T-11', ad: 'T-11 Freze' }] : s === 'yer' ? [{ metin: '105', ad: '105' }] : []) });
    bas(0, 1);
    tus('t');
    fireEvent.change(giris(), { target: { value: 't-11' } });
    expect(within(screen.getByRole('listbox')).getAllByRole('option')[0]!.textContent).toBe('T-11 Freze');
    fireEvent.keyDown(giris(), { key: 'Enter' });
    tus('T');
    fireEvent.change(giris(), { target: { value: 'T11' } });
    fireEvent.blur(giris());
    bas(2, 2);
    tus('1');
    fireEvent.change(giris(), { target: { value: '10,5' } });
    fireEvent.blur(giris());
    expect(yazilanlar()).toEqual([['a.op=T-11'], ['b.op=T11'], ['c.yer=10,5']]);
  });
  it('F2 ile açılan listeden ok tuşuyla seçilen öneri Enter ile yazılır; seçilmediyse metin kalır', () => {
    kur({ oneriler: () => [{ metin: 'TAS', ad: 'TAS' }, { metin: 'TAV', ad: 'TAV' }] }, [satir('a'), satir('b', 'TOR'), satir('c', 'KNT')]);
    bas(0, 1);
    tus('F2');
    fireEvent.keyDown(giris(), { key: 'ArrowDown' });
    fireEvent.keyDown(giris(), { key: 'Enter' });
    tus('F2');
    fireEvent.keyDown(giris(), { key: 'ArrowDown' });
    fireEvent.keyDown(giris(), { key: 'ArrowDown' });
    expect(within(screen.getByRole('listbox')).getAllByRole('option')).toHaveLength(2);
    fireEvent.keyDown(giris(), { key: 'Enter' });
    tus('F2');
    fireEvent.keyDown(giris(), { key: 'Enter' });
    expect(yazilanlar()).toEqual([['a.op=TAS'], ['b.op=TAV']]);
  });
  it('iki parçaya yayılan silme tek parçanın işi gibi bildirilmez', () => {
    kur({ grup: (t) => t.p ?? '' }, [{ ...satir('a', 'FRZ'), p: '1' }, { ...satir('b', 'TOR'), p: '2' }]);
    bas(0, 1);
    tus('Delete');
    bas(0, 2);
    bas(1, 1, { shiftKey: true });
    tus('Delete');
    expect(olaylar.map((o) => o.grup)).toEqual(['1', null]);
  });
  it('klavye: Tab satır sonunda alta geçer, Ctrl+Z ve Ctrl+Y ekrana gider, Esc önce kopya işaretini kaldırır', () => {
    const [geriAl, yinele] = [vi.fn(), vi.fn()];
    kur({ geriAl, yinele });
    bas(0, 3);
    tus('Tab');
    expect(h(1, 1).dataset.odak).toBe('');
    tus('z', { ctrlKey: true });
    tus('z', { ctrlKey: true, shiftKey: true });
    tus('y', { ctrlKey: true });
    expect([geriAl.mock.calls.length, yinele.mock.calls.length]).toEqual([1, 2]);
    olay('copy', pano());
    expect(document.querySelectorAll('[data-kopya]')).toHaveLength(1);
    tus('Escape');
    expect(document.querySelectorAll('[data-kopya]')).toHaveLength(0);
    expect(document.activeElement).toBe(screen.getByRole('grid'));
  });
  it('seçimin içine sağ tıklamak seçimi bozmaz, dışına tıklamak oraya geçer; ekranın kendi penceresi Enter ile açılır', () => {
    const hucreAc = vi.fn(() => true);
    kur({ hucreAc });
    bas(0, 1);
    bas(1, 2, { shiftKey: true });
    bas(1, 1, { button: 2 });
    expect(screen.getAllByRole('gridcell', { selected: true })).toHaveLength(4);
    bas(2, 1, { button: 2 });
    expect(screen.getAllByRole('gridcell', { selected: true })).toHaveLength(1);
    tus('Enter');
    expect(hucreAc).toHaveBeenCalledOnce();
    expect(screen.queryByRole('textbox')).toBeNull();
  });
  it('yapıştırma iletisi sonraki silmede kalkar: Geri al başka işi geri almaz', () => {
    kur({ geriAl: () => undefined });
    bas(0, 1);
    yapistir('X');
    expect(screen.getByRole('status').textContent).toContain('Geri al');
    tus('Delete');
    expect(screen.getByRole('status').textContent).toBe('');
  });
  it('Ctrl+Enter yazılanı seçimin bütününe, Ctrl+D ilk satırı altına yazar', () => {
    kur();
    bas(0, 3);
    bas(2, 3, { shiftKey: true });
    tus('9');
    fireEvent.keyDown(giris(), { key: 'Enter', ctrlKey: true });
    expect(yazilanlar().at(-1)).toEqual(['a.sure=9', 'b.sure=9', 'c.sure=9']);
    bas(0, 1);
    bas(1, 1, { shiftKey: true });
    tus('d', { ctrlKey: true });
    expect(yazilanlar().at(-1)).toEqual(['b.op=FRZ']);
  });
  it('tek hücrede aşağı doldur üstteki satırı alır, ara satırı atlar; üstte satır yoksa söyler', () => {
    kur({}, [ILK[0]!, { ...satir('p'), baslik: 'ORN-1' }, ILK[1]!]);
    bas(0, 1);
    tus('d', { ctrlKey: true });
    expect(olaylar).toHaveLength(0);
    expect(screen.getByRole('status').textContent).toContain('üstünde satır olan');
    bas(2, 1);
    tus('d', { ctrlKey: true });
    expect(yazilanlar()).toEqual([['b.op=FRZ']]);
  });
  it('köşe tutamağı parmakla üç satırı doldurur; yarıda kesilirse yazmaz; çekmeden dokununca alttaki hücre seçilir', () => {
    kur();
    let alt: HTMLElement[] = [];
    document.elementsFromPoint = () => alt;
    const tutamak = () => document.querySelector<HTMLElement>('.tc-ht-tutamak')!;
    const cek = (son: 'pointerUp' | 'pointerCancel') => {
      fireEvent.pointerDown(tutamak(), { button: 0, buttons: 1, pointerType: 'touch' });
      alt = [tutamak(), h(2, 1)];
      fireEvent.pointerMove(screen.getByRole('grid'), { buttons: 1, pointerType: 'touch' });
      fireEvent[son](screen.getByRole('grid'), { pointerType: 'touch' });
    };
    bas(0, 1);
    cek('pointerCancel');
    expect(olaylar).toHaveLength(0);
    expect(document.querySelector('[data-dolacak]')).toBeNull();
    cek('pointerUp');
    expect(yazilanlar()).toEqual([['b.op=FRZ', 'c.op=FRZ']]);
    bas(0, 1);
    alt = [tutamak(), h(1, 1)];
    fireEvent.pointerDown(tutamak(), { button: 0, buttons: 1, pointerType: 'touch' });
    fireEvent.pointerUp(screen.getByRole('grid'), { pointerType: 'touch' });
    expect(h(1, 1).dataset.odak).toBe('');
    expect(olaylar).toHaveLength(1);
  });
  it('durum satırındaki neden hücrenin hâlinin rengini taşır', () => {
    kur({ hucreHali: (t, s) => (s !== 'op' || t.k === 'c' ? null : t.k === 'a' ? { tur: 'hata', neden: 'Yok.' } : { tur: 'eksik', neden: 'Eksik.' }) });
    const tur = () => document.querySelector<HTMLElement>('.tc-ht-mesaj')?.dataset.tur;
    bas(0, 1);
    expect(tur()).toBe('hata');
    bas(1, 1);
    expect(tur()).toBe('uyari');
  });
  it('Delete hücreyi boşaltır; bütün satır seçiliyken satır silmeyi ister, kendisi silmez', () => {
    const satirIste = vi.fn();
    kur({ satirIste });
    bas(0, 1);
    tus('Delete');
    expect(yazilanlar()).toEqual([['a.op=']]);
    tus(' ', { shiftKey: true });
    tus('Delete');
    expect(satirIste).toHaveBeenCalledExactlyOnceWith('sil', ['a']);
    expect(olaylar).toHaveLength(1);
  });
  it('sağ tık menüsünü Esc kapatır, seçim durur', () => {
    kur();
    bas(0, 1);
    bas(1, 2, { shiftKey: true });
    fireEvent.contextMenu(h(0, 1));
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(screen.getAllByRole('gridcell', { selected: true })).toHaveLength(4);
  });
  it('uzun listede yalnız görünen satırlar çizilir; çizilmeyen satıra gidilir, kopyalama ve yapıştırma çalışır', () => {
    kur({}, Array.from({ length: 400 }, (_, i) => satir(`s${String(i)}`, `OP${String(i)}`)));
    expect(screen.getByRole('grid').querySelectorAll('tbody tr[data-r]').length).toBeLessThan(150);
    expect(h(350, 1)).toBeNull();
    act(() => { expect(kol.current!.git('s350', 'op')).toBe(true); });
    expect(h(350, 1).dataset.odak).toBe('');
    expect(kol.current!.git('yok')).toBe(false);
    yapistir('X\nY');
    expect(yazilanlar()).toEqual([['s350.op=X', 's351.op=Y']]);
    tus('a', { ctrlKey: true });
    expect(olay('copy', pano()).metin.split('\n')).toHaveLength(400);
  });
  it('uzun listede kaydırınca yarım yazı kalır', () => {
    const g = kur({}, Array.from({ length: 400 }, (_, i) => satir(`s${String(i)}`, `OP${String(i)}`)));
    bas(2, 1);
    tus('F2');
    fireEvent.change(giris(), { target: { value: 'yarım' } });
    g.scrollTop = 9000;
    fireEvent.scroll(g);
    expect(h(20, 1)).toBeNull();
    expect(giris().value).toBe('yarım');
  });
});
