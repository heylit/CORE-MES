import { describe, expect, test } from 'vitest';
import type { Isaret } from './isaret.ts';
import { isaretleriCiz } from './katman.ts';

// Tuvalin yaptığı çağrıları kaydeden sahte bağlam (jsdom tuval çizmez).
function sahteBaglam() {
  const kayit: string[] = [];
  const c = new Proxy({ canvas: { width: 100, height: 100 } } as Record<string, unknown>, {
    get(h, ad: string) {
      if (ad in h) return h[ad];
      return (...a: unknown[]) => { kayit.push(`${ad}(${a.map((x) => (typeof x === 'number' ? Math.round(x * 100) / 100 : String(x))).join(',')})`); };
    },
    set(h, ad: string, d) { h[ad] = d; if (ad === 'strokeStyle' || ad === 'fillStyle') kayit.push(`${ad}=${String(d)}`); return true; },
  });
  return { c: c as unknown as CanvasRenderingContext2D, kayit };
}

describe('işaret katmanı çizimi (4129-1)', () => {
  test('raptiyeler sırayla numaralanır; diğer türler numarayı atlatmaz', () => {
    const { c, kayit } = sahteBaglam();
    const liste: Isaret[] = [
      { tur: 'raptiye', x: 10, y: 10, renk: 'hazard' },
      { tur: 'ok', x0: 0, y0: 0, x1: 30, y1: 0, renk: 'stop' },
      { tur: 'raptiye', x: 40, y: 40, renk: 'run' },
    ];
    isaretleriCiz(c, 1, liste, null, (r) => `renk-${r}`);
    expect(kayit.filter((k) => k.startsWith('fillText('))).toEqual([expect.stringMatching(/^fillText\(1,/), expect.stringMatching(/^fillText\(2,/)]);
  });
  test('her işaret kendi rengiyle çizilir; seçili işaretin çerçevesi vurgu rengindedir', () => {
    const { c, kayit } = sahteBaglam();
    isaretleriCiz(c, 2, [{ tur: 'daire', x: 0, y: 0, g: 10, y2: 10, renk: 'stop' }], 0, (r) => `renk-${r}`);
    expect(kayit).toContain('strokeStyle=renk-stop');
    expect(kayit).toContain('ellipse(5,5,5,5,0,0,6.28)');
    const cerceve = kayit.indexOf('strokeRect(-3,-3,16,16)');
    expect(cerceve).toBeGreaterThan(-1);
    expect(kayit.slice(0, cerceve).reverse().find((k) => k.startsWith('strokeStyle='))).toBe('strokeStyle=renk-done');
  });
  test('serbest çizgi noktaları sırayla birleştirilir', () => {
    const { c, kayit } = sahteBaglam();
    isaretleriCiz(c, 1, [{ tur: 'cizgi', noktalar: [[0, 0], [5, 5], [9, 0]], renk: 'ink' }], null, () => 'x');
    expect(kayit.filter((k) => /^(moveTo|lineTo)/.test(k))).toEqual(['moveTo(0,0)', 'lineTo(5,5)', 'lineTo(9,0)']);
  });
});
