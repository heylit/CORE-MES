import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Dugme } from './Dugme.tsx';
import { Rozet } from './Rozet.tsx';
import { Tablo, type Sutun } from './Tablo.tsx';

interface Satir { id: number; ad: string; adet: string; durum: string; grup?: string }
const SATIRLAR: readonly Satir[] = [
  { id: 1, ad: 'şerit', adet: '10', durum: 'Bitti', grup: 'B' },
  { id: 2, ad: 'cıvata', adet: '9', durum: 'Açık', grup: 'A' },
  { id: 3, ad: 'çubuk', adet: '1.200', durum: 'Durdu', grup: 'B' },
];
const SUTUNLAR: readonly Sutun<Satir>[] = [
  { anahtar: 'ad', baslik: 'Ad', hucre: (s) => s.ad },
  { anahtar: 'adet', baslik: 'Adet', hucre: (s) => s.adet },
  { anahtar: 'durum', baslik: 'Durum', hucre: (s) => <Rozet ton="bilgi">{s.durum}</Rozet> },
  { anahtar: 'ac', baslik: 'İşlem', hucre: () => <Dugme>Aç</Dugme> },
  { anahtar: 'bos', baslik: 'Not', hucre: () => null },
];
const sira = () => [...document.querySelectorAll('tbody tr[data-satir]')].map((t) => t.getAttribute('data-satir'));
const bas = (ad: string) => { fireEvent.click(screen.getByRole('button', { name: ad })); };
const ciz = (ek: Partial<Parameters<typeof Tablo<Satir>>[0]> = {}) => render(<Tablo etiket="Liste" sutunlar={SUTUNLAR} satirlar={SATIRLAR} satirAnahtari={(s) => s.id} {...ek} />);

// Sıralamayı ekranın ya da sunucunun yaptığı tablo.
const EKRAN_SIRALAR = { sutunlar: SUTUNLAR.map((s) => (s.anahtar === 'ad' || s.anahtar === 'adet' ? { ...s, sirala: true } : s)), siralama: null, siralamaDegistir: vi.fn() };

afterEach(cleanup);

describe('4814 ortak tabloda sıralama', () => {
  it('ekranın kendi sıralamasında yalnız `sirala: true` sütun sıralanır, satırlara dokunulmaz', () => {
    const degistir = vi.fn();
    ciz({ sutunlar: SUTUNLAR.map((s) => (s.anahtar === 'ad' ? { ...s, sirala: true } : s)), siralama: null, siralamaDegistir: degistir });
    expect([...document.querySelectorAll('thead button')].map((b) => b.textContent)).toEqual(['Ad']);
    bas('Ad');
    expect(degistir).toHaveBeenCalledWith({ alan: 'ad', yon: 'artan' });
    expect(sira()).toEqual(['1', '2', '3']);
  });

  it('yalnız sıralama simgeleri yüzünden sığmayan tablo karta düşmez: simge yer kaplamaz; yine sığmıyorsa simge yerinde kalır', () => {
    vi.stubGlobal('ResizeObserver', class { observe() { /* ölçüm açılışta koşar */ } disconnect() { /* yok */ } });
    let simgesiz = 780;
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800);
    vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(function (this: HTMLElement) {
      const simge = this.hasAttribute('data-dar-siralama') ? 0 : this.querySelectorAll('thead .tc-tablo-sirala').length * 20;
      return Math.max(800, simgesiz + simge);
    });
    const kap = () => document.querySelector<HTMLElement>('.tc-tablo-kap')!;
    try {
      for (const kip of ['uyarlanir', 'kaydir'] as const) {
        simgesiz = 780;
        ciz({ kip, ...EKRAN_SIRALAR });
        expect(kap().getAttribute('data-kip'), kip).toBeNull();
        expect(kap().hasAttribute('data-dar-siralama'), kip).toBe(true);
        cleanup();
        simgesiz = 700;
        ciz({ kip, ...EKRAN_SIRALAR });
        expect(kap().hasAttribute('data-dar-siralama'), `${kip}: simgeyle de sığar`).toBe(false);
        cleanup();
        simgesiz = 900;
        ciz({ kip, ...EKRAN_SIRALAR });
        expect(kap().getAttribute('data-kip')).toBe(kip === 'uyarlanir' ? 'kart' : null);
        expect(kap().hasAttribute('data-dar-siralama'), `${kip}: hiç sığmaz`).toBe(false);
        cleanup();
        vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === '(max-width: 1023px)', media: q, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
        ciz({ kip, ...EKRAN_SIRALAR });
        expect(kap().hasAttribute('data-dar-siralama'), `${kip}: hiç sığmaz, 1024 altı`).toBe(kip === 'kaydir');
        cleanup();
        vi.stubGlobal('matchMedia', undefined);
      }
    } finally { vi.restoreAllMocks(); vi.unstubAllGlobals(); }
  });
});
