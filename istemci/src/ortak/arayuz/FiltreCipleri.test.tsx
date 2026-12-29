import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { FiltreCipleri } from './FiltreCipleri.tsx';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('FiltreCipleri', () => {
  it('adlı grup içinde tek seçili çip verir; basılan çipin değeriyle sec çağrılır', () => {
    const secilen: string[] = [];
    render(<FiltreCipleri etiket="Görünüm" secili="kapali" sec={(d) => { secilen.push(d); }}
      secenekler={[{ deger: 'acik', baslik: 'Açık' }, { deger: 'kapali', baslik: 'Kapalı' }]} />);
    const grup = screen.getByRole('group', { name: 'Görünüm' });
    expect(within(grup).getByRole('button', { name: 'Açık' }).getAttribute('aria-pressed')).toBe('false');
    expect(within(grup).getByRole('button', { name: 'Kapalı' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(within(grup).getByRole('button', { name: 'Açık' }));
    expect(secilen).toEqual(['acik']);
  });

  describe('telefonda yana kayan çipler (5361)', () => {
    // Kabın eni 300; `yer` seçili çipin sol kenarı, eni 80.
    let yer: number;
    const cipler = (secili: string, z = 'Z', bant?: string) => {
      const { container, rerender } = render(<div />);
      const ciz = (s: string, ad: string) => { rerender(<FiltreCipleri etiket="Grup" secili={s} sec={() => undefined} secenekler={[{ deger: 'a', baslik: 'A' }, { deger: 'z', baslik: ad }]} />); };
      if (bant !== undefined) {
        const asil = window.getComputedStyle.bind(window);
        vi.spyOn(window, 'getComputedStyle').mockImplementation((e) => (e.getAttribute('role') === 'group' ? { paddingInlineEnd: bant } as CSSStyleDeclaration : asil(e)));
      }
      ciz(secili, z);
      return { ciz, kayma: () => container.querySelector('[role="group"]')!.scrollLeft };
    };
    const olc = () => vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      if (this.getAttribute('role') === 'group') return new DOMRect(0, 0, 300, 40);
      return new DOMRect(this.textContent === 'A' ? 0 : yer, 0, 80, 40);
    });

    it('seçili çip kabın dışındaysa ortasına kayar, görünüyorsa kap yerinde kalır', () => {
      olc(); yer = 500;
      const c = cipler('a');
      expect(c.kayma()).toBe(0);
      c.ciz('z', 'Z');
      expect(c.kayma()).toBe(390);
    });

    it('seçim aynıyken adlar uzayıp çipi dışarı itince yeniden kayar', () => {
      olc(); yer = 200;
      const c = cipler('z');
      expect(c.kayma()).toBe(0);
      yer = 260;
      c.ciz('z', 'Z 5');
      expect(c.kayma()).toBe(150);
    });

    it('sağdaki soluk bandın altında kalan çip görünmüyor sayılır', () => {
      olc(); yer = 200;
      expect(cipler('z', 'Z', '40px').kayma()).toBe(110);
    });
  });
});
