import { ayarDegistiDinle } from '../moduller/ayarlar/disari.ts';
import * as sevkiyat from '../moduller/sevkiyat/disari.ts';
import type { Bag } from './bag.ts';
import { bag } from './bag.ts';

// `ayarlar` modülünün kancalarına bağlananlar (olayını dinleyenler, istediği çözücüler). Sıra aynı olayın dinleyici sırasıdır.
export function ayarlarBaglari(): Bag[] {
  return [
    bag('ayar değişti -> sevkiyat fabrika noktası', ayarDegistiDinle, sevkiyat.ayarDegistiYansit),
  ];
}
