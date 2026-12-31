import { describe, expect, it } from 'vitest';
import type { KapiCevabi } from '#paylasilan/sozlesme/nizamiye.ts';
import { anaSayfaKaynaklari, kapiKalemi, kapiOlculeri } from './pano-kaynaklari.tsx';

const kapi = (beklenen: number, iceride: number, bosKart: number) =>
  ({ beklenen: Array.from({ length: beklenen }, () => ({})), iceride: Array.from({ length: iceride }, () => ({})), bosKartlar: Array.from({ length: bosKart }, () => ({})) }) as unknown as KapiCevabi;

describe('kapı rol panosu kaynakları (4594 D6)', () => {
  // Masaüstü kartı sayıyı `adet`ten okur, başlıktan çıkarmaz.
  it('başlıkta yazan sayı kaleme de yazılır (5699 K5)', () => {
    const kalemler = kapiKalemi(kapi(2, 1, 3));
    expect(kalemler.length).toBeGreaterThan(0);
    expect(kalemler.map((k) => [k.anahtar, k.adet])).toEqual(kalemler.map((k) => [k.anahtar, Number(/\d+/.exec(k.baslik)?.[0])]));
  });
  it('beklenen ziyaretçi bugünün işi; ad taşınmaz, yalnız sayı', () => {
    const k = kapiKalemi(kapi(2, 1, 3));
    expect(k.map((x) => [x.anahtar, x.aciliyet, x.baslik])).toEqual([['beklenen', 'bugun', '2 ziyaretçi bekleniyor']]);
    expect(kapiKalemi(kapi(0, 1, 3))).toEqual([]);
  });

  it('halkalar beklenen, içerideki ve boş kart sayısı', () => {
    expect(kapiOlculeri(kapi(2, 1, 3)).map((o) => [o.anahtar, o.deger])).toEqual([['beklenen', 2], ['iceride', 1], ['bos-kart', 3]]);
  });

  it('4970 ANA-2: birden çok kaynağı görende kapı üretimden sonra gelir', () => {
    expect(anaSayfaKaynaklari.every((k) => k.sira === 900)).toBe(true);
  });

  it('kaynaklar kapı ucunun yetkisini ister', () => {
    expect(anaSayfaKaynaklari.map((k) => k.islem)).toEqual(['nizamiye.oku', 'nizamiye.oku']);
  });
});
