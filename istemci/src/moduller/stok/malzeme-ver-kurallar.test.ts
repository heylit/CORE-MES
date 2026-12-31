import { describe, expect, it } from 'vitest';
import { gelenMiktar, girdininRaflari, isinGirdileri, okutulanRaflar, verilecek, type IsGirdisi } from './malzeme-ver-kurallar.ts';

// 5768: malzeme verme formunun kuralları. Veriler uydurmadır.
const girdi = (ek: Partial<IsGirdisi> = {}): IsGirdisi => ({
  malzemeId: 901, kod: 'ORN-HM-1', ad: 'ORN çubuk', birim: null, birAdet: '1.000', gereken: '10.000', istasyonda: '0.000', eksik: true, tasinan: false, yerler: [], istek: null, ...ek,
});
const is = (uretimEmriId: number, opNo: number, malzemeler: IsGirdisi[]) => ({ uretimEmriId, emirNo: 'ORN-1', opNo, adimAd: 'Torna', calisiyor: false, kalanAdet: 10, malzemeler });

describe('Malzeme verme kuralları (5768)', () => {
  it('işin girdisi o emrin o operasyonunundur; önceki operasyonun parçası depodan verilmez', () => {
    const c = { isler: [is(70, 10, [girdi({ malzemeId: 1 })]), is(70, 20, [girdi({ malzemeId: 2 }), girdi({ malzemeId: 3, tasinan: true })]), is(71, 20, [girdi({ malzemeId: 4 })])] };
    expect(isinGirdileri(c, 70, 20).map((m) => m.malzemeId)).toEqual([2]);
    expect(isinGirdileri(c, 72, 20)).toEqual([]);
    expect(isinGirdileri(undefined, 70, 20)).toEqual([]);
  });

  it('verilecek: istasyondaki, işe verilmiş ve yoldaki düşer, istenmiş olan düşmez; eksiye inmez', () => {
    expect(verilecek(girdi({ istasyonda: '2.000', emreVerilen: '1.000', yolda: '3.000', istenen: '4.000' }))).toBe(4);
    expect(verilecek(girdi({ istasyonda: '12.000' }))).toBe(0);
    expect(verilecek(girdi({ gereken: '0.300', istasyonda: '0.100' }))).toBe(0.2);
  });

  it('raflar: yalnız depocunun verebileceği yerler, aynı raftaki lotlar toplanır, boş olan düşer', () => {
    const yer = (konumId: number, konum: string, miktar: string) => ({ konumId, konum, miktar }) as IsGirdisi['yerler'][number];
    expect(girdininRaflari(girdi({ yerler: [yer(5, 'ORN A1', '1.100'), yer(5, 'ORN A1', '2.200'), yer(6, 'ORN A2', '0.000'), yer(9, 'ORN Torna', '4.000')] }), new Set([5, 6])))
      .toEqual([{ konumId: 5, ad: 'ORN A1', miktar: '3.3' }]);
  });

  it('okutulan malzemenin rafları: istasyondaki ve karar bekleyen sayılmaz', () => {
    const yer = (konumId: number, miktar: string, ek: object = {}) => ({ konumId, kod: `ORN-${String(konumId)}`, ad: null, tur: 'raf_gozu', istasyonId: null, partiId: 4, partiEtiketi: null, statuId: null, miktar, ...ek });
    const c = { tur: 'malzeme', yerler: [yer(5, '3.000'), yer(6, '2.000', { kaliteDurumu: 'karar_bekliyor' }), yer(7, '1.000', { istasyonId: 2 }), yer(8, '6.000')] } as unknown as Parameters<typeof okutulanRaflar>[0];
    expect(okutulanRaflar(c, new Set([5, 6, 7]))).toEqual([{ konumId: 5, ad: 'ORN-5', miktar: '3' }]);
  });

  it('kutuya gelen miktar: işe eksik kadarı ama burada olandan çok değil; işin kendi satırı ve başka yer tamamı; bilinmiyorsa boş', () => {
    expect(gelenMiktar({ duran: '28.000', isinSatiri: false, ise: true, eksik: 10 })).toBe('10');
    expect(gelenMiktar({ duran: '4.000', isinSatiri: false, ise: true, eksik: 10 })).toBe('4');
    expect(gelenMiktar({ duran: '4.000', isinSatiri: true, ise: true, eksik: 1 })).toBe('4.000');
    expect(gelenMiktar({ duran: '4.000', isinSatiri: false, ise: false, eksik: null })).toBe('4.000');
    expect(gelenMiktar({ duran: '4.000', isinSatiri: false, ise: true, eksik: null })).toBeNull();
    expect(gelenMiktar({ duran: '4.000', isinSatiri: false, ise: true, eksik: 0 })).toBeNull();
  });
});
