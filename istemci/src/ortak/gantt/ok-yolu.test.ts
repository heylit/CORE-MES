import { describe, expect, it } from 'vitest';
import { okYolu, type OkEngeli } from './ok-yolu.ts';

const kutu = (x1: number, x2: number, y: number) => ({ x1, x2, y, h: 30, satir: 40 });
const noktalar = (d: string): [number, number][] => d.match(/-?\d+(\.\d+)?,-?\d+(\.\d+)?/g)!.map((n) => n.split(',').map(Number) as [number, number]);
// Yolun yatayda en sağa gittiği yer ve geri (sola) yürüdüğü toplam uzunluk.
const enSag = (d: string): number => Math.max(...noktalar(d).map((p) => p[0]));
const geri = (d: string): number => noktalar(d).slice(1).reduce((t, p, i) => t + Math.max(0, noktalar(d)[i]![0] - p[0]), 0);
// Aradaki üç satır (y 60, 100, 140) baştan sona dolu: işler arasında 4 px boşluk var, ok sığmaz.
const doluSatirlar = (y: number): OkEngeli[] => Array.from({ length: 12 }, (_, i) => ({ x1: i * 100, x2: i * 100 + 96, y }));

describe('bağ oku dolambaç yapmaz', () => {
  it('aradaki satırlar doluyken dikey geçiş ardılın ötesine gidip geri dönmez', () => {
    const a = kutu(100, 300, 20), b = kutu(300, 360, 180);
    const d = okYolu(a, b, 'b', [...doluSatirlar(60), ...doluSatirlar(100), ...doluSatirlar(140)]);
    expect(enSag(d)).toBeLessThanOrEqual(308);
    expect(geri(d)).toBeLessThanOrEqual(16);
    expect(noktalar(d).at(-1)).toEqual([300, 180]);
  });
  it('pencerede boş hiza varsa oradan iner; yoksa en az işin üstünden geçen hizadan', () => {
    const a = kutu(100, 200, 20), b = kutu(500, 560, 100);
    // Aradaki satırda (y 60) 200-450 dolu, 450 sonrası boş: geçiş 458'de, ardılın girişinden (492) önce.
    const bos = noktalar(okYolu(a, b, 'b', [{ x1: 150, x2: 450, y: 60 }]));
    expect(bos.some((p) => p[0] === 458 && p[1] > 40 && p[1] < 80)).toBe(true);
    // Aradaki iki satırdan biri pencerenin tamamında dolu: diğerine denk gelmeyen hiza seçilir, pencere dışına çıkılmaz.
    const iki = okYolu(a, kutu(500, 560, 140), 'b', [{ x1: 150, x2: 600, y: 60 }, { x1: 150, x2: 300, y: 100 }]);
    expect(enSag(iki)).toBeLessThanOrEqual(500);
    expect(noktalar(iki).some((p) => p[0] === 308 && p[1] > 40 && p[1] < 120)).toBe(true);
  });
  it('aynı satırda aralarında iş yoksa ok satırın altına inmeden düz gider', () => {
    const a = kutu(100, 200, 20);
    expect(okYolu(a, kutu(600, 660, 20), 'b', [{ x1: 700, x2: 800, y: 20 }, { x1: 300, x2: 500, y: 60 }])).toBe('M200,20 L600,20');
    expect(noktalar(okYolu(a, kutu(600, 660, 20), 'b', [{ x1: 300, x2: 500, y: 20 }])).some((p) => p[1] === 40)).toBe(true);
  });
});
