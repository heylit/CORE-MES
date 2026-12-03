import { describe, expect, it } from 'vitest';
import { balonOgeleri, studyoOlcegi } from './balon.ts';

// 4184-3: stüdyo pikselinden PDF noktasına; A3 yatay sayfa (1191 x 842 nokta) uzun kenarı 4200 piksele çizilir.
describe('kalite balonu katmanı', () => {
  it('ölçek uzun kenardan; küçük sayfada en çok 8 kat', () => {
    expect(studyoOlcegi(1191, 842)).toBeCloseTo(4200 / 1191, 6);
    expect(studyoOlcegi(200, 100)).toBe(8);
  });
  it('balon yalnız kendi sayfasında, numaralı daire olarak ve doğru yerde çizilir; kritik kırmızı', () => {
    const o = 4200 / 1191;
    const ogeler = balonOgeleri([
      { sayfa: 1, no: 12, x: 1191 * o / 2, y: 842 * o / 2, kritik: true },
      { sayfa: 2, no: 3, x: 10, y: 10, kritik: false },
    ], 1, 1191, 842);
    expect(ogeler.map((x) => x.tur)).toEqual(['daire', 'yazi']);
    const d = ogeler[0]!;
    if (d.tur !== 'daire') throw new Error('daire bekleniyordu');
    expect(d.x + d.g / 2).toBeCloseTo(595.5, 3);
    expect(d.y + d.y2 / 2).toBeCloseTo(421, 3);
    expect(d.renk).toBe('stop');
    const y = ogeler[1]!;
    expect(y.tur === 'yazi' && y.metin).toBe('12');
  });
});
