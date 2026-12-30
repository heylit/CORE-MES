import { describe, expect, it } from 'vitest';
import { kalibrasyonKalemleri } from './pano-kaynaklari.tsx';

describe('kalibrasyon pano kaynagi (kart 1585)', () => {
  // Masaüstü kartı sayıyı `adet`ten okur, başlıktan çıkarmaz.
  it('başlıkta yazan sayı kaleme de yazılır (5699 K5)', () => {
    const kalemler = kalibrasyonKalemleri({ vadesiGecen: 1, yaklasan: 2 });
    expect(kalemler.length).toBeGreaterThan(0);
    expect(kalemler.map((k) => [k.anahtar, k.adet])).toEqual(kalemler.map((k) => [k.anahtar, Number(/\d+/.exec(k.baslik)?.[0])]));
  });
  it('vadesi gecen gecikmis, yaklasan bu hafta; ikisi sifirsa kalem yok', () => {
    expect(kalibrasyonKalemleri({ vadesiGecen: 1, yaklasan: 2 }).map((k) => k.aciliyet)).toEqual(['gecikmis', 'hafta']);
    expect(kalibrasyonKalemleri({ vadesiGecen: 0, yaklasan: 0 })).toEqual([]);
  });
});
