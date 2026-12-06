import { afterEach, describe, expect, it } from 'vitest';
import { pikselOku } from './olcu.ts';

const stil = (degerler: Record<string, string>) => ({ getPropertyValue: (ad: string) => degerler[ad] ?? '' }) as unknown as CSSStyleDeclaration;

afterEach(() => { document.documentElement.style.fontSize = ''; });

describe('pikselOku', () => {
  it('rem değeri kök yazı boyuyla çarpılır; kök büyüyünce sonuç da büyür', () => {
    document.documentElement.style.fontSize = '16px';
    expect(pikselOku(stil({ '--yazi-xs': '0.75rem' }), '--yazi-xs', 1)).toBe(12);
    document.documentElement.style.fontSize = '20.8px';
    expect(pikselOku(stil({ '--yazi-xs': '0.75rem' }), '--yazi-xs', 1)).toBeCloseTo(15.6);
  });

  it('piksel değeri olduğu gibi, değişken yoksa yedek', () => {
    expect(pikselOku(stil({ '--b-1': '4px' }), '--b-1', 9)).toBe(4);
    expect(pikselOku(stil({}), '--yazi-s', 14)).toBe(14);
  });
});
