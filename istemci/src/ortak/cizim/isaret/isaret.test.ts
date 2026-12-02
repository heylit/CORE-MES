import { describe, expect, test } from 'vitest';
import { degistir, gecmisBaslat, geriAl, ileriAl } from './gecmis.ts';
import {
  CIZGI_EN_COK_NOKTA, ISARET_YAZI_EN_UZUN, cizgiyeEkle, isaretBul, isaretKaydir, isaretReddi, type Isaret, type Nokta,
} from './isaret.ts';
import { ekranKonumu, kamerayaDonuk, raptiye3BReddi } from './raptiye3b.ts';
import { gorunumNoktasi, pdfNoktasi } from './sayfa.ts';

const kutu = { mn: [0, 0, 0], mx: [100, 50, 20] };
const kamera = { konum: [200, 200, 200] as const, hedef: [50, 25, 10] as const };

describe('işaret denetimi (4129-1)', () => {
  test('geçerli her tür kabul edilir', () => {
    const liste: Isaret[] = [
      { tur: 'raptiye', x: 10, y: 10, renk: 'hazard' },
      { tur: 'ok', x0: 0, y0: 0, x1: 30, y1: 0, renk: 'stop' },
      { tur: 'daire', x: 5, y: 5, g: 20, y2: 10, renk: 'run' },
      { tur: 'cizgi', noktalar: [[0, 0], [10, 0]], renk: 'ink' },
      { tur: 'yazi', x: 1, y: 1, metin: 'ORN-tolerans?', renk: 'done' },
    ];
    expect(liste.map(isaretReddi)).toEqual([null, null, null, null, null]);
  });
  test('kısa ok, küçük daire, boş ya da uzun yazı, bilinmeyen renk, sonsuz koordinat reddedilir', () => {
    expect(isaretReddi({ tur: 'ok', x0: 0, y0: 0, x1: 2, y1: 0, renk: 'stop' })).toBe('Ok çok kısa.');
    expect(isaretReddi({ tur: 'daire', x: 0, y: 0, g: 2, y2: 20, renk: 'stop' })).toBe('Daire çok küçük.');
    expect(isaretReddi({ tur: 'yazi', x: 0, y: 0, metin: '  ', renk: 'stop' })).toBe('Yazı boş.');
    expect(isaretReddi({ tur: 'yazi', x: 0, y: 0, metin: 'a'.repeat(ISARET_YAZI_EN_UZUN + 1), renk: 'stop' })).toMatch(/en çok/);
    expect(isaretReddi({ tur: 'raptiye', x: 0, y: 0, renk: '#ff0000' as never })).toBe('Renk geçersiz.');
    expect(isaretReddi({ tur: 'raptiye', x: Number.NaN, y: 0, renk: 'stop' })).toBe('Yer geçersiz.');
    expect(isaretReddi({ tur: 'cizgi', noktalar: [[0, 0]], renk: 'stop' })).toBe('Çizgi çok kısa.');
    const cok: Nokta[] = Array.from({ length: CIZGI_EN_COK_NOKTA + 1 }, (_, k) => [k, 0]);
    expect(isaretReddi({ tur: 'cizgi', noktalar: cok, renk: 'stop' })).toMatch(/en çok/);
  });
  test('serbest çizgi yakın noktayı eklemez', () => {
    expect(cizgiyeEkle([[0, 0]], 1, 1)).toEqual([[0, 0]]);
    expect(cizgiyeEkle([[0, 0]], 5, 0)).toEqual([[0, 0], [5, 0]]);
  });
  test('dokunulan yerde en üstteki işaret bulunur; boş yerde bulunmaz', () => {
    const liste: Isaret[] = [
      { tur: 'daire', x: 0, y: 0, g: 100, y2: 100, renk: 'run' },
      { tur: 'raptiye', x: 50, y: 50, renk: 'hazard' },
    ];
    expect(isaretBul(liste, 50, 40)).toBe(1);
    expect(isaretBul(liste, 90, 90)).toBe(0);
    expect(isaretBul(liste, 300, 300)).toBeNull();
  });
  test('kaydırma her türde yeri değiştirir', () => {
    expect(isaretKaydir({ tur: 'cizgi', noktalar: [[0, 0], [10, 0]], renk: 'ink' }, 1, 2))
      .toEqual({ tur: 'cizgi', noktalar: [[1, 2], [11, 2]], renk: 'ink' });
    expect(isaretKaydir({ tur: 'ok', x0: 0, y0: 0, x1: 5, y1: 5, renk: 'ink' }, 1, 1)).toMatchObject({ x0: 1, y1: 6 });
  });
});

describe('ortak geçmiş ve sayfa koordinatı', () => {
  test('geri al ve ileri al işaret listesinde çalışır', () => {
    const r: Isaret = { tur: 'raptiye', x: 1, y: 1, renk: 'hazard' };
    const g1 = degistir(gecmisBaslat<Isaret>(2), 1, [r]);
    expect(geriAl(g1).simdi).toEqual([[], []]);
    expect(ileriAl(geriAl(g1)).simdi).toEqual([[], [r]]);
  });
  test.each([0, 90, 180, 270])('dönme %i: görünüm -> PDF -> görünüm aynı noktaya döner', (donme) => {
    const s = { kutu: [0, 0, 595, 842] as const, donme };
    const [px, py] = pdfNoktasi(s, 120, 33);
    expect(gorunumNoktasi(s, px, py).map((n) => Math.round(n))).toEqual([120, 33]);
  });
});

describe('3B raptiye (4129-1)', () => {
  test('model içindeki nokta kabul, dışındaki ret', () => {
    expect(raptiye3BReddi({ nokta: [10, 10, 20], normal: [0, 0, 1], kamera }, kutu)).toBeNull();
    expect(raptiye3BReddi({ nokta: [10, 10, 40], normal: [0, 0, 1], kamera }, kutu)).toBe('Nokta modelin dışında.');
    expect(raptiye3BReddi({ nokta: [10, 10, 10], normal: [0, 0, 0], kamera }, kutu)).toBe('Yüzey yönü geçersiz.');
    expect(raptiye3BReddi({ nokta: [10, 10, 10], normal: [0, 0, 1], kamera: { konum: [1, 1, 1], hedef: [1, 1, 1] } }, kutu)).toBe('Görüş açısı geçersiz.');
  });
  test('ekran konumu: merkez ortada, kameranın arkası gizli', () => {
    expect(ekranKonumu([0, 0, 0.5], 200, 100)).toEqual({ x: 100, y: 50, gorunur: true });
    expect(ekranKonumu([1, 1, 0.5], 200, 100)).toEqual({ x: 200, y: 0, gorunur: true });
    expect(ekranKonumu([0, 0, 1.2], 200, 100).gorunur).toBe(false);
  });
  test('kameraya dönük yüz', () => {
    expect(kamerayaDonuk([0, 0, 1], [0, 0, 0], [0, 0, 10])).toBe(true);
    expect(kamerayaDonuk([0, 0, -1], [0, 0, 0], [0, 0, 10])).toBe(false);
  });
});
