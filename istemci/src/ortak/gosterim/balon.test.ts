import { describe, expect, it } from 'vitest';
import { balonYeri, type Kutu } from './balon.ts';

const orter = (a: Kutu, b: Kutu) => Math.min(a.x + a.en, b.x + b.en) > Math.max(a.x, b.x) && Math.min(a.y + a.boy, b.y + b.boy) > Math.max(a.y, b.y);
const TELEFON = { en: 360, boy: 700 }, GENIS = { en: 1280, boy: 700 };

describe('balonun yeri', () => {
  it.each([
    ['üstteki düğme', TELEFON, { x: 10, y: 10, en: 120, boy: 48 }],
    ['alttaki büyük tuş', TELEFON, { x: 8, y: 600, en: 344, boy: 90 }],
    ['sağ kenar', GENIS, { x: 1200, y: 320, en: 70, boy: 48 }],
    ['sol alt köşe', GENIS, { x: 0, y: 650, en: 200, boy: 50 }],
  ])('%s örtülmez, balon ekranda kalır', (_ad, ekran, hedef) => {
    const y = balonYeri({ ekran, balonBoy: 90, hedef, bak: [] });
    const balon = { ...y, boy: 90 };
    expect(orter(balon, hedef)).toBe(false);
    expect(y.x).toBeGreaterThanOrEqual(0);
    expect(y.y).toBeGreaterThanOrEqual(0);
    expect(y.x + y.en).toBeLessThanOrEqual(ekran.en);
    expect(y.y + 90).toBeLessThanOrEqual(ekran.boy);
  });

  it('metnin söz ettiği pencere de örtülmez', () => {
    const pencere = { x: 440, y: 100, en: 400, boy: 500 };
    const y = balonYeri({ ekran: GENIS, balonBoy: 90, hedef: { x: 700, y: 540, en: 120, boy: 48 }, bak: [pencere] });
    expect(orter({ ...y, boy: 90 }, pencere)).toBe(false);
  });

  it('art arda tuşlarda balon yerinden oynamaz', () => {
    const capa = { x: 440, y: 100, en: 400, boy: 500 };
    const yer = (x: number) => balonYeri({ ekran: GENIS, balonBoy: 90, hedef: { x, y: 300, en: 60, boy: 60 }, bak: [capa], capa });
    expect(yer(460)).toEqual(yer(700));
  });

  it('hiç boş yer yoksa bilgiyi örter, düğmeyi örtmez', () => {
    const hedef = { x: 100, y: 600, en: 160, boy: 60 };
    const y = balonYeri({ ekran: TELEFON, balonBoy: 90, hedef, bak: [{ x: 0, y: 0, en: 360, boy: 700 }] });
    expect(orter({ ...y, boy: 90 }, hedef)).toBe(false);
  });
});
