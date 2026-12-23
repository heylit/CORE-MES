import { describe, expect, it } from 'vitest';
import { bitirmeEksigi, eksikBittiMi, hataliNedenleri, hataliUstSiniri, hedefteDuranHatali, sayilmamisAdet } from './kurallar.ts';

// Hatalı parça penceresinin süzgeci ve üst sınırı. Neden adları uydurmadır.
describe('hatalı parça nedenleri ve adet sınırı', () => {
  const nedenler = [{ code: 'H-01', l: 'Ölçü dışı' }, { code: 'FSN-HURDA', l: 'Firmada hurda', fason: true }];

  it('talaşlı işte fason nedenleri çıkmaz; öteki iş türünde kalır', () => {
    expect(hataliNedenleri(nedenler, { opType: 'cnc' }).map((r) => r.code)).toEqual(['H-01']);
    expect(hataliNedenleri(nedenler, { opType: 'kalite' }).map((r) => r.code)).toEqual(['H-01', 'FSN-HURDA']);
  });

  it('üst sınır hedeften sayılan ve hedefe yansımamış hatalı düşülerek bulunur; hatalı bilinmiyorsa sınır yok', () => {
    expect(hataliUstSiniri({ target: 30, good: 3 }, 2)).toBe(25);
    expect(hataliUstSiniri({ target: 30, good: 30 }, 0)).toBe(0);
    expect(hataliUstSiniri({ target: 30, good: 3 }, null)).toBeNull();
    expect(hataliUstSiniri({ target: 30, good: 3 }, undefined)).toBeNull();
  });

  // 4740: 6 adetlik işte 4 sağlam, 1 hatalı: hedef 5'e düşmüştür, kalan 1 parça da hatalı çıkabilir, sağlam yazılabilir ya da eksik kalır.
  it('ayrılan hatalı hedeften bir kez düşer; hedefe yansımamış gönderim ve bölünmüş işin parçasında toplam ayrıca düşülür', () => {
    const is = (target: number, hatali: number, gonderilen = 0, id = 'tmi-ie-9') => {
      const pkg = { id, opType: 'kalite', tmi: { isEmriId: 9, hatali } };
      const o = { state: 'done', target, good: 4, scrap: 0, pkg } as never;
      const h = hedefteDuranHatali(pkg, { sunucu: hatali, gonderilen });
      return [hataliUstSiniri(o, h), sayilmamisAdet(o, h), bitirmeEksigi(o, h), eksikBittiMi(o, h)];
    };
    expect(is(5, 1)).toEqual([1, 1, 1, true]);
    expect(is(6, 0, 1)).toEqual([1, 1, 1, true]);
    expect(is(5, 1, 1)).toEqual([0, 0, 0, false]);
    expect(is(5, 1, -1)).toEqual([2, 2, 2, true]);
    expect(is(4, 1), 'hurdası çıkmış, sağlamı tamam iş').toEqual([0, 0, 0, false]);
    expect(is(5, 1, 0, 'tmi-ie-9-p1')).toEqual([0, 0, 0, false]);
    expect(is(6, 1, 0, 'tmi-ie-9-p1')).toEqual([1, 1, 1, true]);
    expect(hedefteDuranHatali({ id: 'tmi-ie-9' }, { sunucu: null, gonderilen: 1 })).toBeNull();
  });
});
