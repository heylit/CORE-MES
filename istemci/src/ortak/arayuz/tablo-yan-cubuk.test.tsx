import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Tablo, type Sutun } from './Tablo.tsx';

const SUTUNLAR: Sutun<{ no: string }>[] = [{ anahtar: 'no', baslik: 'No', hucre: (s) => s.no }];
const SATIRLAR = [{ no: 'ORN-1' }];

// jsdom ölçü vermez: tablo 900, kap 400 genişlikte; çubuğun kendi yüksekliği `cubukBoyu` (dokunmatikte 0).
let cubukBoyu = 16;
let tabloEni = 900;

beforeEach(() => {
  cubukBoyu = 16;
  tabloEni = 900;
  vi.stubGlobal('ResizeObserver', class { observe() { /* ölçüm açılışta elle koşar */ } disconnect() { /* yok */ } });
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) { return this.tagName === 'TABLE' ? tabloEni : 400; });
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(400);
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(() => 1 + cubukBoyu);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(1);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function ciz(kip: 'kaydir' | 'uyarlanir' = 'kaydir', stil?: Record<string, string>) {
  render(<main style={{ overflowY: 'auto', ...stil }}><Tablo etiket="Deneme" kip={kip} sutunlar={SUTUNLAR} satirlar={SATIRLAR} satirAnahtari={(s) => s.no} /></main>);
  const kap = screen.getByRole('table').parentElement as HTMLElement;
  return { kap, cubuk: kap.querySelector<HTMLElement>('.tc-tablo-yan-cubuk > div') };
}

describe('kayan tablonun yatay çubuğu (4802)', () => {
  it('sığmayan tabloda çubuk çıkar ve kapla iki yönlü eşleşir', () => {
    const { kap, cubuk } = ciz();
    expect(kap.hasAttribute('data-yan-cubuk')).toBe(true);
    if (!cubuk) throw new Error('çubuk yok');
    expect((cubuk.firstElementChild as HTMLElement).style.width).toBe('900px');
    kap.scrollLeft = 120;
    fireEvent.scroll(kap);
    expect(cubuk.scrollLeft).toBe(120);
    cubuk.scrollLeft = 40;
    fireEvent.scroll(cubuk);
    expect(kap.scrollLeft).toBe(40);
  });

  it('eşlemenin doğurduğu olay geri yazmaz: süren kaydırma kesilmez', () => {
    const { kap, cubuk } = ciz();
    if (!cubuk) throw new Error('çubuk yok');
    kap.scrollLeft = 120;
    fireEvent.scroll(kap);
    kap.scrollLeft = 180;
    fireEvent.scroll(cubuk);
    expect(kap.scrollLeft).toBe(180);
  });

  it('sığan tabloda, çubuğu yer kaplamayan cihazda ve kart kipine geçen tabloda çizilmez', () => {
    tabloEni = 400;
    expect(ciz().kap.hasAttribute('data-yan-cubuk')).toBe(false);
    cleanup();
    tabloEni = 900;
    cubukBoyu = 0;
    expect(ciz().kap.hasAttribute('data-yan-cubuk')).toBe(false);
    cleanup();
    expect(ciz('uyarlanir').cubuk).toBeNull();
  });

  it('kaydırma alanının iç boşluğu kaba yazılır: başlık alanın kenarına yapışır', () => {
    const { kap } = ciz('kaydir', { paddingTop: '24px', paddingBottom: '16px' });
    expect(kap.style.getPropertyValue('--tablo-ust-pay')).toBe('24px');
    expect(kap.style.getPropertyValue('--tablo-alt-pay')).toBe('16px');
  });

  it('tek eksenli kırpmayı bilmeyen tarayıcıda kap kendi içinde kayar: başlık yerinde kalır', () => {
    expect(ciz().kap.hasAttribute('data-ic-kayar')).toBe(false);
    cleanup();
    const asil = window.getComputedStyle.bind(window);
    vi.spyOn(window, 'getComputedStyle').mockImplementation((e, sozde) => {
      const b = asil(e, sozde);
      if (e.classList.contains('tc-tablo-kap')) Object.defineProperty(b, 'overflowY', { value: 'hidden' });
      return b;
    });
    expect(ciz().kap.hasAttribute('data-ic-kayar')).toBe(true);
  });

  it('kırpmayı hiç bilmeyen tarayıcıda da kap kendi içinde kayar', () => {
    vi.stubGlobal('CSS', { supports: (ozellik: string, deger: string) => !(ozellik === 'overflow-y' && deger === 'clip') });
    expect(ciz().kap.hasAttribute('data-ic-kayar')).toBe(true);
    vi.unstubAllGlobals();
  });
});
