import { describe, expect, it } from 'vitest';
import { ALT_YARICAP_PX, ALT_YAZI_PX, balonYerleri, studyoOlcegi } from './balon.ts';

// 4184-3: stüdyo pikselinden PDF noktasına; A3 yatay sayfa (1191 x 842 nokta) uzun kenarı 4200 piksele çizilir.
describe('kalite balonu katmanı', () => {
  it('ölçek uzun kenardan; küçük sayfada en çok 8 kat', () => {
    expect(studyoOlcegi(1191, 842)).toBeCloseTo(4200 / 1191, 6);
    expect(studyoOlcegi(200, 100)).toBe(8);
  });
  it('balon yalnız kendi sayfasında ve doğru yerde; kritik kırmızı', () => {
    const o = 4200 / 1191;
    const y = balonYerleri([
      { sayfa: 1, no: 12, x: 1191 * o / 2, y: 842 * o / 2, kritik: true },
      { sayfa: 2, no: 3, x: 10, y: 10, kritik: false },
    ], 1, 1191, 842, 1);
    expect(y).toHaveLength(1);
    expect([y[0]!.x, y[0]!.y]).toEqual([expect.closeTo(595.5, 3), expect.closeTo(421, 3)]);
    expect([y[0]!.metin, y[0]!.renk]).toEqual(['12', 'stop']);
  });
  // 4184-3b: telefonda sayfa küçük gösterilir (360 px ekranda A3 ~0,26 kat); balon ekranda okunur kalır, büyük ekranda sayfayla büyür.
  it('küçük gösterimde daire ve numara ekranda alt ölçünün altına inmez; büyükte sayfayla büyür', () => {
    const B = [{ sayfa: 1, no: 7, x: 100, y: 100, kritik: false }];
    const kucuk = balonYerleri(B, 1, 1191, 842, 0.26)[0]!;
    expect(kucuk.r * 0.26).toBeCloseTo(ALT_YARICAP_PX, 6);
    expect(kucuk.yazi * 0.26).toBeCloseTo(ALT_YAZI_PX, 6);
    const buyuk = balonYerleri(B, 1, 1191, 842, 3)[0]!;
    expect([buyuk.r, buyuk.r * 3]).toEqual([11, 33]);
    expect(buyuk.yazi * 3).toBeGreaterThan(ALT_YAZI_PX);
  });
});
