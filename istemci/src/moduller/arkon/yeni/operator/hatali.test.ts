import { describe, expect, it } from 'vitest';
import { bitirmeEksigi, hataliNedenleri, hataliUstSiniri, hedefteDuranHatali, sayilmamisAdet } from './kurallar.ts';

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
  it('ayrılan hatalı açık adımın hedefinden bir kez düşer; hedefe yansımamış gönderim ve biten işteki toplam ayrıca düşülür', () => {
    const is = (target: number, hatali: number, gonderilen = 0, state: 'running' | 'done' = 'running') => {
      const o = { target, good: 4, scrap: 0, pkg: { opType: 'kalite', tmi: { hatali } } } as never;
      const h = hedefteDuranHatali(state, { sunucu: hatali, gonderilen });
      return [hataliUstSiniri(o, h), sayilmamisAdet(o, h), bitirmeEksigi(o, h)];
    };
    expect(is(5, 1)).toEqual([1, 1, 1]);
    expect(is(6, 0, 1)).toEqual([1, 1, 1]);
    expect(is(5, 1, 1)).toEqual([0, 0, 0]);
    expect(is(5, 1, -1)).toEqual([2, 2, 2]);
    expect(is(6, 2, 0, 'done')).toEqual([0, 0, 0]);
    expect(hedefteDuranHatali('running', { sunucu: null, gonderilen: 1 })).toBeNull();
  });
});
