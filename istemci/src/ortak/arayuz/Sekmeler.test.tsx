import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Sekmeler, panelKimligi, sekmeKimligi } from './Sekmeler.tsx';

afterEach(cleanup);

const SEKMELER = [
  { anahtar: 'a', baslik: 'Birinci' }, { anahtar: 'b', baslik: 'İkinci' }, { anahtar: 'c', baslik: 'Üçüncü' },
] as const;

function ciz() {
  render(<Sekmeler etiket="Örnek" sekmeler={SEKMELER} secili="a" sec={() => undefined} />);
  return screen.getByRole('tablist', { name: 'Örnek' });
}

// jsdom yerleşim yapmaz: şeridin ölçüleri elle verilir, kaydırma olayı elle yollanır.
function olcu(el: HTMLElement, { kap, icerik, kaydirma }: { kap: number; icerik: number; kaydirma: number }) {
  Object.defineProperty(el, 'clientWidth', { configurable: true, value: kap });
  Object.defineProperty(el, 'scrollWidth', { configurable: true, value: icerik });
  Object.defineProperty(el, 'scrollLeft', { configurable: true, writable: true, value: kaydirma });
  act(() => { fireEvent.scroll(el); });
}
const kenarlar = (el: HTMLElement) => ({ sol: el.hasAttribute('data-sol'), sag: el.hasAttribute('data-sag') });

describe('Sekmeler sayı rozeti', () => {
  it('sayısı sıfırdan büyük sekmede rozet çizilir, ad sayıyı taşır; sayısız ve sıfırda rozet yok', () => {
    render(<Sekmeler etiket="Sayılı" sekmeler={[{ anahtar: 'a', baslik: 'Gelen', sayi: 3 }, { anahtar: 'b', baslik: 'Boş', sayi: 0 }, { anahtar: 'c', baslik: 'Düz' }]} secili="a" sec={() => undefined} />);
    expect(screen.getByRole('tab', { name: 'Gelen (3)' }).querySelector('.tc-sekme-sayi')?.textContent).toBe('3');
    expect(screen.getByRole('tab', { name: 'Boş' }).querySelector('.tc-sekme-sayi')).toBeNull();
    expect(screen.getByRole('tab', { name: 'Düz' }).querySelector('.tc-sekme-sayi')).toBeNull();
  });
});

describe('Sekmeler kaydırma işareti', () => {
  it('taşmayan şeritte işaret yok; gizli sekme olan kenar işaretlenir', () => {
    const serit = ciz();
    olcu(serit, { kap: 300, icerik: 300, kaydirma: 0 });
    expect(kenarlar(serit)).toEqual({ sol: false, sag: false });
    olcu(serit, { kap: 300, icerik: 700, kaydirma: 0 });
    expect(kenarlar(serit)).toEqual({ sol: false, sag: true });
    olcu(serit, { kap: 300, icerik: 700, kaydirma: 400 });
    expect(kenarlar(serit)).toEqual({ sol: true, sag: false });
  });

  it('sekme kalkıp şerit sığınca işaret de kalkar; kutunun ölçüsü değişmez', () => {
    const { rerender } = render(<Sekmeler etiket="Örnek" sekmeler={SEKMELER} secili="a" sec={() => undefined} />);
    const serit = screen.getByRole('tablist', { name: 'Örnek' });
    olcu(serit, { kap: 300, icerik: 340, kaydirma: 0 });
    expect(kenarlar(serit).sag).toBe(true);
    Object.defineProperty(serit, 'scrollWidth', { configurable: true, value: 300 });
    rerender(<Sekmeler etiket="Örnek" sekmeler={SEKMELER.slice(0, 2)} secili="a" sec={() => undefined} />);
    expect(kenarlar(serit)).toEqual({ sol: false, sag: false });
  });

  it('işaret ekran okuyucuya gizli, sekme sayılmaz ve sekme sırasına girmez', () => {
    const serit = ciz();
    expect(screen.getAllByRole('tab')).toHaveLength(3);
    const oklar = serit.querySelectorAll('.tc-sekmeler-ok');
    expect(oklar).toHaveLength(2);
    for (const ok of oklar) {
      expect(ok.getAttribute('aria-hidden')).toBe('true');
      expect(ok.hasAttribute('tabindex')).toBe(false);
    }
  });

  it('oka tıklamak bir sayfa atlatır; kalan kısa ise uca gider, öbür yöne geçmez', () => {
    const serit = ciz();
    olcu(serit, { kap: 400, icerik: 1300, kaydirma: 0 });
    fireEvent.click(serit.querySelector('.tc-sekmeler-ok-sag') as HTMLElement);
    expect(serit.scrollLeft).toBe(300);
    fireEvent.click(serit.querySelector('.tc-sekmeler-ok-sag') as HTMLElement);
    expect(serit.scrollLeft).toBe(600);
    fireEvent.click(serit.querySelector('.tc-sekmeler-ok-sag') as HTMLElement);
    expect(serit.scrollLeft).toBe(900);
    fireEvent.click(serit.querySelector('.tc-sekmeler-ok-sol') as HTMLElement);
    expect(serit.scrollLeft).toBe(600);
  });

  it('dikey tekerlek şeridi yana kaydırır; uçta sayfaya bırakır', () => {
    const serit = ciz();
    olcu(serit, { kap: 300, icerik: 500, kaydirma: 0 });
    const ileri = new WheelEvent('wheel', { deltaY: 120, cancelable: true });
    serit.dispatchEvent(ileri);
    expect(serit.scrollLeft).toBe(120);
    expect(ileri.defaultPrevented).toBe(true);
    olcu(serit, { kap: 300, icerik: 500, kaydirma: 200 });
    const uc = new WheelEvent('wheel', { deltaY: 120, cancelable: true });
    serit.dispatchEvent(uc);
    expect(uc.defaultPrevented).toBe(false);
  });
});

describe('Sekmeler dar şerit', () => {
  it('kaydırma okunun altında kalan seçili sekme okun dışına çekilir; tam görünen sekme şeridi oynatmaz', () => {
    const ciz2 = (secili: 'a' | 'b' | 'c') => <Sekmeler etiket="Dar" sekmeler={SEKMELER} secili={secili} sec={() => undefined} />;
    const { rerender } = render(ciz2('a'));
    const serit = screen.getByRole('tablist', { name: 'Dar' });
    olcu(serit, { kap: 300, icerik: 500, kaydirma: 0 });
    for (const ok of serit.querySelectorAll('.tc-sekmeler-ok')) Object.defineProperty(ok, 'offsetWidth', { configurable: true, value: 40 });
    ['Birinci', 'İkinci', 'Üçüncü'].forEach((ad, i) => {
      const sekme = screen.getByRole('tab', { name: ad });
      Object.defineProperty(sekme, 'offsetLeft', { configurable: true, value: i * 90 });
      Object.defineProperty(sekme, 'offsetWidth', { configurable: true, value: 90 });
    });
    rerender(ciz2('b'));
    expect(serit.scrollLeft).toBe(0);
    rerender(ciz2('c'));
    expect(serit.scrollLeft).toBe(140);
  });
});

describe('Sekmeler kayan alt çizgi (kart 2090, karar 2081-13)', () => {
  it('ölçülemeyen ortamda çizgi kurulmaz; ölçülünce seçili sekmenin yerine ve genişliğine oturur, seçim değişince kayar', () => {
    render(<Sekmeler etiket="Ölçüsüz" sekmeler={SEKMELER} secili="a" sec={() => undefined} />);
    expect(screen.getByRole('tablist', { name: 'Ölçüsüz' }).hasAttribute('data-cizgi')).toBe(false);
    cleanup();

    const en = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetWidth');
    const sol = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetLeft');
    const sira = (el: HTMLElement) => [...(el.parentElement?.querySelectorAll('[role="tab"]') ?? [])].indexOf(el);
    Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, get(this: HTMLElement) { return this.getAttribute('role') === 'tab' ? 80 + sira(this) * 10 : 0; } });
    Object.defineProperty(HTMLElement.prototype, 'offsetLeft', { configurable: true, get(this: HTMLElement) { return this.getAttribute('role') === 'tab' ? sira(this) * 100 : 0; } });
    try {
      const { rerender } = render(<Sekmeler etiket="Ölçülü" sekmeler={SEKMELER} secili="a" sec={() => undefined} />);
      const serit = screen.getByRole('tablist', { name: 'Ölçülü' });
      const cizgi = serit.querySelector<HTMLElement>('.tc-sekmeler-cizgi');
      expect(serit.hasAttribute('data-cizgi')).toBe(true);
      expect(cizgi?.style.getPropertyValue('--cizgi-x')).toBe('0px');
      expect(cizgi?.style.getPropertyValue('--cizgi-en')).toBe('80px');
      rerender(<Sekmeler etiket="Ölçülü" sekmeler={SEKMELER} secili="c" sec={() => undefined} />);
      expect(cizgi?.style.getPropertyValue('--cizgi-x')).toBe('200px');
      expect(cizgi?.style.getPropertyValue('--cizgi-en')).toBe('100px');
    } finally {
      if (en) Object.defineProperty(HTMLElement.prototype, 'offsetWidth', en);
      if (sol) Object.defineProperty(HTMLElement.prototype, 'offsetLeft', sol);
    }
  });
});

describe('Sekmeler erişilebilirlik (3922)', () => {
  it('kimlik verilince sekme kimlik taşır, seçili sekme paneli gösterir; panel sekmeyle adlanır', () => {
    render(
      <>
        <Sekmeler etiket="Bağlı" sekmeler={SEKMELER} secili="b" sec={() => undefined} kimlik="ornek" />
        <div role="tabpanel" id={panelKimligi('ornek', 'b')} aria-labelledby={sekmeKimligi('ornek', 'b')}>İçerik</div>
      </>,
    );
    const ikinci = screen.getByRole('tab', { name: 'İkinci' });
    expect(ikinci.id).toBe('ornek-sekme-b');
    expect(ikinci.getAttribute('aria-controls')).toBe('ornek-panel-b');
    expect(screen.getByRole('tab', { name: 'Birinci' }).hasAttribute('aria-controls')).toBe(false);
    expect(screen.getByRole('tabpanel', { name: 'İkinci' }).textContent).toBe('İçerik');
  });

  it('kimlik verilmezse sekmeler kimliksiz ve aria-controls yok (eski kullanım değişmez)', () => {
    ciz();
    for (const t of screen.getAllByRole('tab')) {
      expect(t.hasAttribute('id')).toBe(false);
      expect(t.hasAttribute('aria-controls')).toBe(false);
    }
  });

  it('ok tuşu odaktaki sekmeden sayar; seçili sekmeden değil', () => {
    const secilen: string[] = [];
    render(<Sekmeler etiket="Odak" sekmeler={SEKMELER} secili="a" sec={(a) => { secilen.push(a); }} />);
    // Seçim "a"da kalır (sayfa henüz güncellemedi); odak "b"ye geçmiştir.
    const ikinci = screen.getByRole('tab', { name: 'İkinci' });
    ikinci.focus();
    fireEvent.keyDown(ikinci, { key: 'ArrowRight' });
    expect(secilen).toEqual(['c']);
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Üçüncü' }));
    fireEvent.keyDown(ikinci, { key: 'ArrowLeft' });
    expect(secilen).toEqual(['c', 'a']);
    fireEvent.keyDown(ikinci, { key: 'End' });
    expect(secilen.at(-1)).toBe('c');
  });
});
