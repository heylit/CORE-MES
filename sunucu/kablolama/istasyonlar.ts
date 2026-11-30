import { istasyonAcildiDinle, istasyonSilinecekDinle } from '../moduller/istasyonlar/disari.ts';
import * as stok from '../moduller/stok/disari.ts';
import type { Bag } from './bag.ts';
import { bag } from './bag.ts';

// `istasyonlar` modülünün kancalarına bağlananlar (olayını dinleyenler, istediği çözücüler). Sıra aynı olayın dinleyici sırasıdır.
export function istasyonlarBaglari(): Bag[] {
  return [
    bag('istasyon açıldı -> stok konumu', istasyonAcildiDinle, stok.istasyonAcildiYansit),
    bag('istasyon silinecek -> kullanılmamış stok konumu', istasyonSilinecekDinle, stok.istasyonSilinecekYansit),
  ];
}
