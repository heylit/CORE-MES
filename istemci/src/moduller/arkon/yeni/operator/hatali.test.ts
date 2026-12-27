import { describe, expect, it } from 'vitest';
import { bitirmeEksigi, eksikBittiMi, isinToplamAdedi, hataliNedenleri, hataliNotu, hataliUstSiniri, hedefteDuranHatali, iyiHedefi, sayilmamisAdet } from './kurallar.ts';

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

  // 5339: iyi + hatalı + kalan her zaman toplamı verir; hedef hatalıyı düşmeden önce de sonra da.
  it('işin toplam adedi hatalının hedeften düşmesiyle değişmez', () => {
    const adetler = (target: number, hatali: number, gonderilen = 0) => {
      const pkg = { id: 'tmi-ie-9', opType: 'cnc', tmi: { isEmriId: 9, hatali } };
      const is = { state: 'running', target, good: 9, scrap: 0, pkg } as never;
      const h = hedefteDuranHatali(pkg, { sunucu: hatali, gonderilen });
      return [hatali + gonderilen, sayilmamisAdet(is, h), isinToplamAdedi(is, hatali + gonderilen, h)];
    };
    expect(adetler(11, 0)).toEqual([0, 2, 11]);
    expect(adetler(11, 0, 2), 'yeni ayrıldı, paket okunmadı').toEqual([2, 0, 11]);
    expect(adetler(9, 2), 'paket okundu').toEqual([2, 0, 11]);
  });

  // 5339: bölünmüş işin partisinde yalnız o partinin hatalısı düşer; sunucu yazmadıysa adımın toplamı.
  it('partinin hedefte duran hatalısı kendi payındandır', () => {
    const pkg = (tmi: object, id = 'tmi-ie-9-p1') => ({ id, tmi });
    expect(hedefteDuranHatali(pkg({ paydaHatali: 0 }), { sunucu: 1, gonderilen: 0 })).toBe(0);
    expect(hedefteDuranHatali(pkg({ paydaHatali: 1 }), { sunucu: 3, gonderilen: 2 })).toBe(3);
    expect(hedefteDuranHatali(pkg({}), { sunucu: 1, gonderilen: 0 })).toBe(1);
    expect(hedefteDuranHatali(pkg({ paydaHatali: 1 }, 'tmi-ie-9'), { sunucu: 1, gonderilen: 0 }), 'bölünmemiş işte hedef düşmüştür').toBe(0);
  });

  it('sağlam hedefi hedefte duran hatalıyı düşer; bilinmiyorsa hedefin kendisidir, eksiye inmez', () => {
    expect([iyiHedefi({ target: 11 }, 1), iyiHedefi({ target: 11 }, null), iyiHedefi({ target: 11 }, undefined), iyiHedefi({ target: 2 }, 3)]).toEqual([10, 11, 11, 0]);
  });

  it('sayacın altındaki yazı: dolunca dağılım, partisi bilinmeyen hatalı her zaman', () => {
    const n = (iyi: number, hatali: number | null, hedefDolu: boolean, tmi: object = {}) => hataliNotu({ iyi, hatali, hedefDolu, pkg: { tmi } });
    expect(n(10, 1, true)).toBe('10 sağlam + 1 hatalı · tamam');
    expect(n(0, 2, true)).toBe('2 parçanın hepsi hatalı');
    expect([n(9, 1, false), n(11, 0, true), n(11, null, true)]).toEqual([null, null, null]);
    expect(n(4, 1, false, { sahipsizHatali: 1 })).toBe('1 hatalının partisi belli değil');
  });
});
