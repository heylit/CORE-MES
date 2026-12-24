import { describe, expect, it } from 'vitest';
import type { OeeCevabi } from '#paylasilan/sozlesme/oee.ts';
import { bilesenAltYazisi, bilesenSatirlari, dusukMakineSatirlari, isMerkeziSatirlari, oeeOlculeri } from './pano-kaynaklari.tsx';

describe('oee pano kaynagi (kart 1585)', () => {
  it('tesis OEE yuzde; hesaplanamayan null ve dagilima girmez', () => {
    const c = { tesis: { oee: 0.6123 }, isMerkezleri: [{ ad: 'Freze', oee: 0.7 }, { ad: 'Torna', oee: null }] } as unknown as OeeCevabi;
    const [tesis, merkez] = oeeOlculeri(c);
    expect(tesis?.deger).toBe(61.2);
    expect(merkez?.dagilim).toEqual([{ etiket: 'Freze', deger: 70 }]);
    const bos = { tesis: { oee: null }, isMerkezleri: [] } as unknown as OeeCevabi;
    expect(oeeOlculeri(bos)).toEqual([expect.objectContaining({ deger: null })]);
  });
});

describe('oee grafikleri (kart 1773)', () => {
  it('hesaplanamayan satir cizilmez; bilesenler sabit sirada; en dusuk makineler artan sirayla', () => {
    const c = {
      tesis: { kullanilabilirlik: 0.8, performans: null, kalite: 0.99, oee: 0.5 },
      isMerkezleri: [{ ad: 'Freze', oee: 0.7 }, { ad: 'Torna', oee: null }],
      makineler: [{ kod: 'M2', ad: 'B', oee: 0.6 }, { kod: 'M1', ad: 'A', oee: 0.3 }, { kod: 'M3', ad: 'C', oee: null }],
    } as unknown as OeeCevabi;
    expect(isMerkeziSatirlari(c)).toEqual([{ etiket: 'Freze', deger: 70, yol: '/oee' }]);
    expect(bilesenSatirlari(c).map((s) => s.etiket)).toEqual(['Kullanılabilirlik', 'Kalite', 'OEE']);
    expect(dusukMakineSatirlari(c).map((s) => [s.etiket, s.deger])).toEqual([['M1 A', 30], ['M2 B', 60]]);
  });

  it('4804: karar bekleyen parça bileşen grafiğinin alt yazısında söylenir; yoksa yazılmaz', () => {
    const c = (kararBekleyen: number) => ({ tesis: { kararBekleyen }, makineler: [] }) as unknown as OeeCevabi;
    expect(bilesenAltYazisi(30, c(3))).toBe('Son 30 gün; OEE üçünün çarpımıdır; 3 parça karar bekliyor, kaliteye girmedi');
    expect(bilesenAltYazisi(30, c(0))).toBe('Son 30 gün; OEE üçünün çarpımıdır');
    const vardiyasiz = { tesis: { kararBekleyen: 0 }, makineler: [{ kod: 'ORN-M1', vardiyaTanimli: true }, { kod: 'ORN-M2', vardiyaTanimli: false }] } as unknown as OeeCevabi;
    expect(bilesenAltYazisi(30, vardiyasiz)).toBe('Son 30 gün; OEE üçünün çarpımıdır; vardiyasız 1 makine hesapta yok');
    expect(bilesenAltYazisi(30, undefined)).toBe('Son 30 gün; OEE üçünün çarpımıdır');
  });
});
