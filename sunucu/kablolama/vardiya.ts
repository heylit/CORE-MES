import { bayatVardiyaDuzeniYansit } from '../moduller/plan/disari.ts';
import { duzenDegistiDinle } from '../moduller/vardiya/disari.ts';
import type { Bag } from './bag.ts';
import { bag } from './bag.ts';

// `vardiya` modülünün kancalarına bağlananlar (olayını dinleyenler, istediği çözücüler). Sıra aynı olayın dinleyici sırasıdır.
export function vardiyaBaglari(): Bag[] {
  return [
    bag('vardiya düzeni -> plan bayat işareti', duzenDegistiDinle, bayatVardiyaDuzeniYansit),
  ];
}
