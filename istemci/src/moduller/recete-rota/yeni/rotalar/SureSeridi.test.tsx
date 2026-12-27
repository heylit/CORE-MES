import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { json, rrAc, sunucuKur, YONETICI } from '../test-ortak.tsx';
import { adimOrnegi, revizyonOrnegi, rotaDurumu } from './test-veri.ts';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); try { localStorage.clear(); } catch { /* test ortamında depo yoksa */ } });

// 5358: süre şeridi hem süreyi hem gezinmeyi taşır; hep açıktır, ayrı mini harita yoktur. Veriler uydurmadır.
const UC = () => [
  adimOrnegi({ proc: 60, cycle: 60, setup: 60 }),
  adimOrnegi({ id: 'o20', seq: 20, opNo: 20, ins: [], stationId: null, fasonId: '7', setup: null, proc: null, cycle: null, terminGun: 3 }),
  adimOrnegi({ id: 'o30', seq: 30, opNo: 30, ins: [], proc: 30, cycle: 30, setup: 0 }),
];
const ac = async (adimlar = UC()) => {
  sunucuKur(YONETICI, {
    durum: rotaDurumu([revizyonOrnegi('72', 'B', 'taslak', 4, adimlar)]),
    yazmalar: { 'POST /rota/revizyonlar/72/kaydet': () => json(200, { id: 72, durum: 'taslak', surum: 5 }) },
  });
  rrAc('/recete-rota/schema?urun=11');
  const serit = await screen.findByRole('region', { name: 'Süre şeridi' });
  await waitFor(() => { expect(within(serit).getAllByRole('option')).toHaveLength(adimlar.length); });
  return serit;
};
const gezgin = (s: HTMLElement) => within(s).getByRole('listbox');
const secili = (s: HTMLElement) => within(s).queryByRole('option', { selected: true })?.getAttribute('aria-label')?.slice(0, 5) ?? null;
const adet = (s: HTMLElement) => within(s).getByRole<HTMLInputElement>('textbox', { name: 'Sipariş miktarı' });

describe('5358 süre ve gezinme şeridi', () => {
  it('toplam süreyi, dışarıdaki günü ve adım sayısını yazar; her dilim kendi süresini taşır', async () => {
    const s = await ac();
    expect(s.textContent).toContain('Toplam 2,5 sa + 3 gün dışarıda');
    expect(s.textContent).toContain('3 adım');
    expect(within(s).getAllByRole('option').map((x) => [x.dataset.tur, x.getAttribute('aria-label')])).toEqual([
      ['ic', 'OP 10 Tornalama: hazırlık 60 dk + işlem 60 dk'],
      ['fason', 'OP 20 Tornalama: fason, 3 gün'],
      ['ic', 'OP 30 Tornalama: hazırlık 0 dk + işlem 30 dk'],
    ]);
  }, 30000);

  it('dilime dokunmak ve ok tuşları hattaki adımı seçer; şerit tek sekme durağıdır', async () => {
    const s = await ac();
    const hat = screen.getByRole('group', { name: 'Yatay hat' });
    const basili = (op: number) => within(hat).getByRole('button', { name: `OP ${String(op)} Tornalama` }).getAttribute('aria-pressed');
    expect(secili(s)).toBeNull();
    fireEvent.click(within(s).getByRole('option', { name: /^OP 20/ }));
    expect([secili(s), basili(20)]).toEqual(['OP 20', 'true']);
    fireEvent.keyDown(gezgin(s), { key: 'ArrowRight' });
    expect([secili(s), basili(30), basili(20)]).toEqual(['OP 30', 'true', 'false']);
    // Son adımdan ileri gidilmez.
    fireEvent.keyDown(gezgin(s), { key: 'ArrowRight' });
    expect(secili(s)).toBe('OP 30');
    fireEvent.keyDown(gezgin(s), { key: 'Home' });
    expect(secili(s)).toBe('OP 10');
    fireEvent.keyDown(gezgin(s), { key: 'End' });
    expect(secili(s)).toBe('OP 30');
    expect([...s.querySelectorAll('[tabindex="0"]')]).toEqual([gezgin(s)]);
  }, 30000);

  it('şeridi sürüklemek hattı kaydırır, adım seçmez', async () => {
    const s = await ac();
    const hat = screen.getByRole('group', { name: 'Yatay hat' });
    const olcu = (el: Element, k: string, v: number) => { Object.defineProperty(el, k, { configurable: true, value: v }); };
    olcu(hat, 'scrollWidth', 600); olcu(hat, 'clientWidth', 200); olcu(hat.firstElementChild!, 'offsetWidth', 600);
    const liste = gezgin(s);
    liste.getBoundingClientRect = () => ({ left: 0, width: 300, top: 0, right: 300, bottom: 20, height: 20, x: 0, y: 0, toJSON: () => null });
    const dilim = within(s).getByRole('option', { name: /^OP 10/ });
    fireEvent.pointerDown(dilim, { button: 0, buttons: 1, clientX: 5, pointerType: 'mouse' });
    fireEvent.pointerMove(dilim, { buttons: 1, clientX: 295, pointerType: 'mouse' });
    expect(hat.scrollLeft).toBeGreaterThan(300);
    fireEvent.click(dilim);
    expect(secili(s)).toBeNull();
    // Sürükleme bitti: sıradaki dokunuş yeniden seçer.
    fireEvent.pointerDown(dilim, { button: 0, buttons: 1, clientX: 5, pointerType: 'mouse' });
    fireEvent.click(dilim);
    expect(secili(s)).toBe('OP 10');
  }, 30000);

  it('adet süreleri yeniden hesaplar ve hatırlanır; sıfır ve harf adedi değiştirmez', async () => {
    let s = await ac();
    fireEvent.change(adet(s), { target: { value: '10' } });
    await waitFor(() => { expect(s.textContent).toContain('Toplam 16 sa'); });
    fireEvent.change(adet(s), { target: { value: '0' } });
    fireEvent.change(adet(s), { target: { value: 'x' } });
    fireEvent.blur(adet(s));
    expect(adet(s).value).toBe('10');
    expect(s.textContent).toContain('Toplam 16 sa');
    cleanup();
    s = await ac();
    expect(adet(s).value).toBe('10');
  }, 30000);

  it('süresi olmayan adım kırmızı işaretlenir ve sayılır; sıfır yazılmaz', async () => {
    const s = await ac([adimOrnegi(), adimOrnegi({ id: 'o20', seq: 20, opNo: 20, ins: [], setup: null, proc: null, cycle: null })]);
    expect(s.textContent).toContain('1 adımın süresi yok');
    const d = within(s).getByRole('option', { name: /^OP 20/ });
    expect(d.dataset.eksik).toBe('');
    expect(d.querySelector('small')?.textContent).toBe('süre yok');
  }, 30000);

  it('dal kendi satırındadır; birleşmeyi bekleten dal yazılır', async () => {
    const s = await ac([
      adimOrnegi(), adimOrnegi({ id: 'o20', seq: 20, opNo: 20, ins: [], dal: 'A', proc: 600, cycle: 600 }),
      adimOrnegi({ id: 'o30', seq: 30, opNo: 30, ins: [] }), adimOrnegi({ id: 'o40', seq: 40, opNo: 40, ins: [], birlesen: ['A'] }),
    ]);
    expect(within(s).getAllByRole('option').map((x) => x.dataset.alt)).toEqual(['0', '1', '0', '0']);
    expect(s.textContent).toContain('Dal A birleşmeyi bekletiyor');
  }, 30000);

  it('bütünü fason rotada yalnız gün yazar; hiçbir süresi olmayan rotada süre uydurulmaz', async () => {
    const fason = (id: string, seq: number, gun: number) => adimOrnegi({ id, seq, opNo: seq, ins: [], stationId: null, fasonId: '7', setup: null, proc: null, cycle: null, terminGun: gun });
    let s = await ac([fason('o10', 10, 3), fason('o20', 20, 2)]);
    expect(s.textContent).toContain('Toplam 5 gün dışarıda2 adım');
    cleanup();
    s = await ac([adimOrnegi({ setup: null, proc: null, cycle: null })]);
    expect(s.textContent).toContain('Toplam süre yok');
    expect(s.textContent).not.toMatch(/\d+ dk/);
  }, 30000);

  it('bağımsız dal ana hattı beklemez: birleşmeyi bekletmiyorsa en uzun yol ana hattır', async () => {
    const s = await ac([
      adimOrnegi({ proc: 60, cycle: 60 }), adimOrnegi({ id: 'o20', seq: 20, opNo: 20, ins: [], dal: 'A', dep: 'bagimsiz', proc: 5, cycle: 5, setup: 0 }),
      adimOrnegi({ id: 'o30', seq: 30, opNo: 30, ins: [], proc: 60, cycle: 60 }), adimOrnegi({ id: 'o40', seq: 40, opNo: 40, ins: [], birlesen: ['A'] }),
    ]);
    expect(s.textContent).toContain('dallar ana hattı bekletmiyor');
    expect(within(s).getAllByRole('option').map((x) => x.dataset.uzun !== undefined)).toEqual([true, false, true, true]);
  }, 30000);
});
