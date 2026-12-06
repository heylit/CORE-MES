import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { Ilerleme } from './Ilerleme.tsx';

afterEach(cleanup);

describe('Ilerleme', () => {
  it('adlı ilerleme çubuğu değeri ve üst sınırı taşır; ton işaretlenir', () => {
    render(<Ilerleme deger={3} en={7} etiket="Cevaplanan madde" ton="tamam" />);
    const c = screen.getByRole('progressbar', { name: 'Cevaplanan madde' });
    expect(c.getAttribute('value')).toBe('3');
    expect(c.getAttribute('max')).toBe('7');
    expect(c.getAttribute('aria-valuetext')).toBeNull();
    expect(c.parentElement?.getAttribute('data-ton')).toBe('tamam');
  });

  it('ölçülmemiş değer sıfır diye okunmaz; hedef çizgisi çizilmez', () => {
    const { container } = render(<Ilerleme deger={null} en={100} etiket="Hazırlık puanı" hedef={{ deger: 85, etiket: 'hedef %85' }} />);
    expect(screen.getByRole('progressbar', { name: 'Hazırlık puanı, hedef %85' }).getAttribute('aria-valuetext')).toBe('Ölçülmedi');
    expect(container.querySelector('.tc-ilerleme-hedef')).toBeNull();
  });

  it('hedef çizgisi orana göre konur ve etiketi ada eklenir', () => {
    const { container } = render(<Ilerleme deger={40} en={200} etiket="Puan" hedef={{ deger: 170, etiket: 'hedef %85' }} />);
    screen.getByRole('progressbar', { name: 'Puan, hedef %85' });
    expect(container.querySelector('.tc-ilerleme-hedef line')?.getAttribute('x1')).toBe('85%');
    expect(container.querySelector('.tc-ilerleme')?.getAttribute('title')).toBe('hedef %85');
  });

  it('sıfır üst sınırda çubuk boş kalır, hedef taşmaz', () => {
    const { container } = render(<Ilerleme deger={0} en={0} etiket="Adım" hedef={{ deger: 5, etiket: 'hedef' }} />);
    expect(screen.getByRole('progressbar', { name: 'Adım, hedef' }).getAttribute('max')).toBe('1');
    expect(container.querySelector('.tc-ilerleme-hedef line')?.getAttribute('x1')).toBe('100%');
  });
});
