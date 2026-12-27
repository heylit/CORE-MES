import * as idariIsler from '../moduller/idari-isler/disari.ts';
import * as sevkiyat from '../moduller/sevkiyat/disari.ts';
import type { Bag } from './bag.ts';
import { bag } from './bag.ts';

// `idari-isler` modülünün kancalarına bağlananlar: göreve verilen aracın sevkiyatta onaylı seferi olan günler.
export function idariIslerBaglari(): Bag[] {
  return [
    bag('sevkiyat onaylı sefer günleri -> araç görevi uyarısı', idariIsler.sevkiyatGunuCozucusuKaydet, sevkiyat.idariAracinSevkiyatGunleri),
  ];
}
