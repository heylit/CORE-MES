import { rastgeleUret } from '../tohum.ts';
import type { Rastgele } from '../tohum.ts';
import { ISLEMLER, SECIM_SAYISI, SECIM_SINIRI } from './islemler.ts';
import type { Baglam, Istek, Islem } from './islemler.ts';

export interface Adim { islem: string; secim: number[] }

export interface Uretici {
  // O anki kayıtlarla yapılabilir ilk rastgele işlem. Aynı tohum aynı kayıtlarla aynı adımı verir.
  sonraki(b: Baglam): { adim: Adim; istek: Istek } | null;
}

const CEKILIS = 200;
// Bazı işlemlerden sonra stok kurallarının bir bölümü o dizide susar. Üç tohumdan biri hepsini karıştırır, biri elle stok işlemlerini bırakır;
// üçüncüsünde hiçbir kural susmaz.
export const tohumunIslemleri = (tohum: number): readonly Islem[] => ISLEMLER.filter((i) => (tohum % 3 === 0 ? true : tohum % 3 === 1 ? i.elle !== true : i.susturur === undefined));

export function agirlikliSec(r: Rastgele, islemler: readonly Islem[]): Islem {
  let kalan = r.sayi() * islemler.reduce((t, i) => t + i.agirlik, 0);
  for (const i of islemler) {
    kalan -= i.agirlik;
    if (kalan < 0) return i;
  }
  return islemler[islemler.length - 1] as Islem;
}

export function ureticiAc(tohum: number, islemler: readonly Islem[] = tohumunIslemleri(tohum)): Uretici {
  const r = rastgeleUret(tohum);
  return {
    sonraki(b) {
      for (let i = 0; i < CEKILIS; i += 1) {
        const islem = agirlikliSec(r, islemler);
        const secim = Array.from({ length: SECIM_SAYISI }, () => r.aralik(0, SECIM_SINIRI - 1));
        const istek = islem.istek(b, secim);
        if (istek !== null) return { adim: { islem: islem.ad, secim }, istek };
      }
      return null;
    },
  };
}
