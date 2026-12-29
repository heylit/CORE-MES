import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Tablo, type Sutun } from './index.ts';

// 4392: satır ve tablo biçimi :has yerine işaretten okunur. Hücreyi (td) seçen bir :has kuralı, sayfanın herhangi bir yerindeki
// değişiklikte (yazılan harf) bütün tablo hücrelerinin stilini yeniden hesaplatıyordu; işaretler burada denetlenir.
interface Satir { no: number; ad: string }
const SATIRLAR: Satir[] = [{ no: 1, ad: 'A' }, { no: 2, ad: 'B' }];
const SUTUNLAR: Sutun<Satir>[] = [
  { anahtar: 'ad', baslik: 'Ad', hucre: (s) => <button type="button">{s.ad}</button> },
  { anahtar: 'no', baslik: 'No', hucre: (s) => s.no },
];
function kartKipi() {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => 300);
  vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(() => 600);
}
const satirlar = () => [...document.querySelectorAll<HTMLTableRowElement>('tbody tr[data-satir]')];

describe('Tablo satır işaretleri (4392)', () => {
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it('satirTuru satıra data-tur yazar; boş dönen satırda öznitelik yoktur', () => {
    render(<Tablo etiket="Liste" sutunlar={SUTUNLAR} satirlar={SATIRLAR} satirAnahtari={(s) => s.no} satirTuru={(s) => (s.no === 1 ? 'emir guncel' : undefined)} />);
    const [a, b] = satirlar();
    expect(a!.getAttribute('data-tur')).toBe('emir guncel');
    expect(b!.hasAttribute('data-tur')).toBe(false);
  });

  it('kaydırılan tablo sola sabit sütun varken data-sabit-sol taşır, yokken taşımaz', () => {
    render(<Tablo etiket="Liste" kip="kaydir" sutunlar={[{ ...SUTUNLAR[0]!, sabit: 'sol' }, SUTUNLAR[1]!]} satirlar={SATIRLAR} satirAnahtari={(s) => s.no} />);
    expect(document.querySelector('.tc-tablo-kap')!.hasAttribute('data-sabit-sol')).toBe(true);
    cleanup();
    render(<Tablo etiket="Liste" kip="kaydir" sutunlar={SUTUNLAR} satirlar={SATIRLAR} satirAnahtari={(s) => s.no} />);
    expect(document.querySelector('.tc-tablo-kap')!.hasAttribute('data-sabit-sol')).toBe(false);
  });

  it('kart kipinde eylemli satır data-eylemli taşır; içindeki klavye odağı data-ic-odak yazar, odak çıkınca silinir', () => {
    kartKipi();
    render(<Tablo etiket="Liste" sutunlar={SUTUNLAR} satirlar={SATIRLAR} satirAnahtari={(s) => s.no} satirEylemi={{ etiket: () => 'Bitir', simge: 'check', yap: vi.fn() }} />);
    const [a] = satirlar();
    expect(a!.hasAttribute('data-eylemli')).toBe(true);
    const ic = screen.getByRole('button', { name: 'A' });
    const gorunur = vi.spyOn(Element.prototype, 'matches').mockImplementation(function (this: Element, s: string) { return s === ':focus-visible'; });
    fireEvent.focus(ic);
    expect(a!.hasAttribute('data-ic-odak')).toBe(true);
    gorunur.mockRestore();
    fireEvent.blur(ic, { relatedTarget: document.body });
    expect(a!.hasAttribute('data-ic-odak')).toBe(false);
  });

  it('fareyle gelen odak (görünür değil) işaret yazmaz', () => {
    kartKipi();
    render(<Tablo etiket="Liste" sutunlar={SUTUNLAR} satirlar={SATIRLAR} satirAnahtari={(s) => s.no} satirEylemi={{ etiket: () => 'Bitir', simge: 'check', yap: vi.fn() }} />);
    const ic = screen.getByRole('button', { name: 'A' });
    vi.spyOn(Element.prototype, 'matches').mockImplementation(() => false);
    fireEvent.focus(ic);
    expect(satirlar()[0]!.hasAttribute('data-ic-odak')).toBe(false);
  });

  it('kart kipinde satır eylemi yoksa, eylem olup kart kipi yoksa satırda data-eylemli yoktur', () => {
    kartKipi();
    render(<Tablo etiket="Liste" sutunlar={SUTUNLAR} satirlar={SATIRLAR} satirAnahtari={(s) => s.no} />);
    expect(satirlar().some((tr) => tr.hasAttribute('data-eylemli'))).toBe(false);
    cleanup();
    vi.restoreAllMocks();
    render(<Tablo etiket="Liste" sutunlar={SUTUNLAR} satirlar={SATIRLAR} satirAnahtari={(s) => s.no} satirEylemi={{ etiket: () => 'Bitir', simge: 'check', yap: vi.fn() }} />);
    expect(satirlar().some((tr) => tr.hasAttribute('data-eylemli'))).toBe(false);
  });

  it('klavye odağı aynı satırda bir düğmeden ötekine geçince data-ic-odak kalır; fareyle gelen odak siler; satırın kendi odağı yazmaz', () => {
    kartKipi();
    const ikiDugme: Sutun<Satir>[] = [SUTUNLAR[0]!, { anahtar: 'no', baslik: 'No', hucre: (s) => <button type="button">{`No ${String(s.no)}`}</button> }];
    render(<Tablo etiket="Liste" sutunlar={ikiDugme} satirlar={SATIRLAR} satirAnahtari={(s) => s.no} satirEylemi={{ etiket: () => 'Bitir', simge: 'check', yap: vi.fn() }} />);
    const [a] = satirlar();
    const ilk = screen.getByRole('button', { name: 'A' });
    const ikinci = screen.getByRole('button', { name: 'No 1' });
    const gorunur = vi.spyOn(Element.prototype, 'matches').mockImplementation(function (this: Element, s: string) { return s === ':focus-visible'; });
    fireEvent.focus(ilk);
    fireEvent.blur(ilk, { relatedTarget: ikinci });
    expect(a!.hasAttribute('data-ic-odak')).toBe(true);
    gorunur.mockImplementation(() => false);
    fireEvent.focus(ikinci);
    expect(a!.hasAttribute('data-ic-odak')).toBe(false);
    gorunur.mockImplementation(function (this: Element, s: string) { return s === ':focus-visible'; });
    fireEvent.focus(a!);
    expect(a!.hasAttribute('data-ic-odak')).toBe(false);
  });

  it('ilk sütun data-kimlik, durum sütunu data-durum taşır; işaretler başka hücreye geçmez (4709)', () => {
    const sutunlar: Sutun<Satir>[] = [
      ...SUTUNLAR, { anahtar: 'durum', baslik: 'Durum', hucre: (s) => (s.no === 1 ? 'Bitti' : null) }, { anahtar: 'tur', baslik: 'Tür', kartRozet: true, hucre: () => 'Sayım' },
    ];
    render(<Tablo etiket="Liste" sutunlar={sutunlar} satirlar={SATIRLAR} satirAnahtari={(s) => s.no} />);
    const tasiyan = (oz: string) => [...document.querySelectorAll(`[${oz}]`)].map((e) => `${e.tagName} ${e.getAttribute('data-sutun') ?? ''}`);
    expect(tasiyan('data-kimlik')).toEqual(['TH ad', 'TD ad', 'TD ad']);
    expect(tasiyan('data-durum')).toEqual(['TD durum', 'TD tur', 'TD durum', 'TD tur']);
    // Bilinmeyen durum yazıyla da boştur; rozet ve renk uydurulmaz.
    expect(satirlar()[1]!.querySelector('[data-durum]')!.querySelector('.tc-rozet')).toBeNull();
  });
});
