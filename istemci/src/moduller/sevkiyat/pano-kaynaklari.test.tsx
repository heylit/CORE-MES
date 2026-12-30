import { describe, expect, it } from 'vitest';
import { sevkiyatKalemleri } from './pano-kaynaklari.tsx';

describe('sevkiyat pano kaynagi (kart 1585)', () => {
  // Masaüstü kartı sayıyı `adet`ten okur, başlıktan çıkarmaz.
  it('başlıkta yazan sayı kaleme de yazılır (5699 K5)', () => {
    const kalemler = sevkiyatKalemleri({ bekleyen: 5, gecikmis: 2 });
    expect(kalemler.length).toBeGreaterThan(0);
    expect(kalemler.map((k) => [k.anahtar, k.adet])).toEqual(kalemler.map((k) => [k.anahtar, Number(/\d+/.exec(k.baslik)?.[0])]));
  });
  it('gecikmis havuzun icindedir: bekleyen satiri kalani sayar', () => {
    const k = sevkiyatKalemleri({ bekleyen: 5, gecikmis: 2 });
    expect(k.map((x) => [x.aciliyet, x.baslik])).toEqual([['gecikmis', '2 sevkiyat işi gecikti'], ['bugun', '3 sevkiyat işi araca verilmedi']]);
    expect(sevkiyatKalemleri({ bekleyen: 0, gecikmis: 0 })).toEqual([]);
  });
});
