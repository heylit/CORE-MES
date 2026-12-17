import { describe, expect, it } from 'vitest';
import { GUN_YAZISI, ayIsaretleri, gunIsaretleri, haftaIsaretleri, saatAdimi, saatIsaretleri, uzakGorunum } from './eksen.ts';
import { SAAT_ENI, YAKIN_EN_AZ } from './olcek.ts';

describe('Gantt ekseni', () => {
  it('saat çizgisi yazısı sığan ölçekte: dört saatte bir, dar aralıkta sekiz, daha darda ve uzakta yok', () => {
    expect(saatAdimi(false, SAAT_ENI.G)).toBe(4);
    expect(saatAdimi(false, SAAT_ENI['3'])).toBe(4);
    expect(saatAdimi(false, 4)).toBe(8);
    expect(saatAdimi(false, SAAT_ENI.H)).toBe(4);
    expect(saatAdimi(false, 3)).toBe(0);
    expect(saatAdimi(true, SAAT_ENI.G)).toBe(0);
  });
  it('uzak görünüm: Ay, Yıl ya da yakın alt sınırın altı', () => {
    expect(uzakGorunum('A', SAAT_ENI.G)).toBe(true);
    expect(uzakGorunum('G', YAKIN_EN_AZ - 0.1)).toBe(true);
    expect(uzakGorunum('H', SAAT_ENI.H)).toBe(false);
  });
  it('gün başlığı yakında her gün, uzakta haftada bir yedi günlük enle', () => {
    expect(gunIsaretleri(3, false, 10)).toEqual([{ gun: 0, sol: 0, en: 240 }, { gun: 1, sol: 240, en: 240 }, { gun: 2, sol: 480, en: 240 }]);
    expect(gunIsaretleri(15, true, 1).map((g) => [g.gun, g.en])).toEqual([[0, 168], [7, 168], [14, 168]]);
  });
  it('uzakta hafta yazıya dar gelirse başlık seyrekleşir, yazılar üst üste binmez (4567)', () => {
    const l = gunIsaretleri(365, true, SAAT_ENI.Y);
    expect(l.map((g) => g.gun).slice(0, 3)).toEqual([0, 14, 28]);
    for (const g of l) expect(g.en).toBeGreaterThanOrEqual(GUN_YAZISI);
    expect(gunIsaretleri(60, true, SAAT_ENI.A).map((g) => g.gun).slice(0, 2)).toEqual([0, 7]);
  });
  it('yakın görünümde başlık her gün kalır, dar ekranda da seyrekleşmez (4567)', () => {
    expect(gunIsaretleri(14, false, 0.5).map((g) => g.gun)).toEqual([...Array(14).keys()]);
    expect(gunIsaretleri(7, false, 1).map((g) => g.gun)).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });
  it('saat işaretleri günün içinde, uzakta hiç', () => {
    expect(saatIsaretleri(1, false, 10).map((s) => s.saat)).toEqual([4, 8, 12, 16, 20]);
    expect(saatIsaretleri(1, false, 4).map((s) => s.saat)).toEqual([8, 16]);
    expect(saatIsaretleri(2, true, 10)).toEqual([]);
  });
  it('takvim: ay ve hafta parçaları eksenin içinde, hafta pazartesi başlar', () => {
    // 2026-10-28 çarşamba; 30 gün: ekim 4 gün, kasım 26 gün.
    const aylar = ayIsaretleri('2026-10-28', 30, 1);
    expect(aylar.map((a) => [a.tarih, a.en / 24])).toEqual([['2026-10-28', 4], ['2026-11-01', 26]]);
    const haftalar = haftaIsaretleri('2026-10-28', 10, 1);
    expect(haftalar.map((h) => [h.tarih, h.en / 24])).toEqual([['2026-10-28', 5], ['2026-11-02', 5]]);
    expect(ayIsaretleri('2026-10-28', 0, 1)).toEqual([]);
  });
});
