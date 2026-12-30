import { describe, expect, it } from 'vitest';
import type { KmGirisBekleyenCevabi, KmHataliBekleyenCevabi, KmIlkParcaBekleyenCevabi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { anaSayfaKaynaklari, girisKalemi, hataliKalemi, ilkParcaKalemi, kararOlcusu, uygunsuzlukKalemi, uygunsuzlukOlcusu } from './pano-kaynaklari.tsx';

const ilk = (satirlar: [number, number][]) => ({ emirler: satirlar.map(([uretimEmriId, kararBekleyenAdet]) => ({ uretimEmriId, kararBekleyenAdet })) }) as unknown as KmIlkParcaBekleyenCevabi;
const hatali = (n: number) => ({ kayitlar: Array.from({ length: n }, (_, i) => ({ id: i + 1 })) }) as unknown as KmHataliBekleyenCevabi;
const giris = (k: number, f: number, y: number) => ({ kayitlar: Array(k).fill({}), fason: Array(f).fill({}), kaynakta: Array(y).fill({}) }) as unknown as KmGirisBekleyenCevabi;

describe('kalite rol panosu kaynakları (4594 D4)', () => {
  // Masaüstü kartı sayıyı `adet`ten okur, başlıktan çıkarmaz.
  it('başlıkta yazan sayı kaleme de yazılır (5699 K5)', () => {
    const kalemler = [...girisKalemi(giris(1, 2, 1)), ...hataliKalemi(hatali(3)), ...uygunsuzlukKalemi({ acikUygunsuzluk: 2 }), ...ilkParcaKalemi(ilk([[1, 2], [2, 1]]))];
    expect(kalemler.length).toBeGreaterThan(0);
    expect(kalemler.map((k) => [k.anahtar, k.adet])).toEqual(kalemler.map((k) => [k.anahtar, Number(/\d+/.exec(k.baslik)?.[0])]));
  });
  it('ilk parça kalemi emir sayar (adım satırları birleşir), ayrıntı adet; başkasını bekletir', () => {
    const [k] = ilkParcaKalemi(ilk([[1, 2], [1, 3], [2, 1]]));
    expect(k?.baslik).toBe('2 emir ilk parça kararı bekliyor');
    expect(k?.ayrinti).toBe('6 adet karar bekliyor');
    expect(k?.aciliyet).toBe('bekliyor');
    expect(ilkParcaKalemi(ilk([]))).toEqual([]);
  });

  it('giriş kontrolü satın alma, fason ve kaynakta muayeneyi birlikte sayar; hatalı parça bugün', () => {
    expect(girisKalemi(giris(1, 2, 1))[0]?.baslik).toBe('4 giriş kontrolü bekliyor');
    expect(girisKalemi(giris(0, 0, 0))).toEqual([]);
    expect(hataliKalemi(hatali(3)).map((x) => [x.baslik, x.aciliyet, x.yol])).toEqual([['3 hatalı parça kararı bekliyor', 'bugun', '/kalite-merkezi/hatali-parcalar']]);
    expect(hataliKalemi(hatali(0))).toEqual([]);
  });

  it('uygunsuzluk sıfırda kalem yok ama halka sıfır yazar (sayı sunucudan, uydurma değil)', () => {
    expect(uygunsuzlukKalemi({ acikUygunsuzluk: 0 })).toEqual([]);
    expect(uygunsuzlukKalemi({ acikUygunsuzluk: 2 })[0]?.yol).toBe('/kalite-merkezi/uygunsuzluklar');
    expect(uygunsuzlukOlcusu({ acikUygunsuzluk: 0 })[0]?.deger).toBe(0);
  });

  it('karar bekleyen halkası üç listenin toplamıdır', () => {
    expect(kararOlcusu(ilk([[1, 1]]), hatali(2), giris(1, 1, 0))[0]?.deger).toBe(5);
  });

  it('karar kaynakları karar ucunun yetkisiyle (kalite-merkezi.onayla), uygunsuzluk kalemi kaydı yazanla', () => {
    const islem = (a: string) => anaSayfaKaynaklari.find((k) => k.anahtar === a)?.islem;
    expect(['kalite-merkezi-ilk-parca-is', 'kalite-merkezi-hatali-is', 'kalite-merkezi-giris-is', 'kalite-merkezi-karar-olcu'].map(islem))
      .toEqual(Array(4).fill('kalite-merkezi.onayla'));
    expect(islem('kalite-merkezi-uygunsuzluk-is')).toBe('kalite-merkezi.yaz');
  });
});
