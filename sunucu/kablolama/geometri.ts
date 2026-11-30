import { talasliAdimCozucusu, yuzeyAdimlariCozucusu } from '../moduller/geometri/disari.ts';
import { talasliAdimSureleri, yuzeyIslemiAdimlari } from '../moduller/rota/disari.ts';
import type { Bag } from './bag.ts';
import { bag } from './bag.ts';

// `geometri` modülünün kancalarına bağlananlar (olayını dinleyenler, istediği çözücüler). Sıra aynı olayın dinleyici sırasıdır.
export function geometriBaglari(): Bag[] {
  return [
    bag('rota yüzey adımları -> geometri yüzey işaretleri', yuzeyAdimlariCozucusu, yuzeyIslemiAdimlari),
    bag('rota talaşlı adım süreleri -> geometri süre kartı', talasliAdimCozucusu, talasliAdimSureleri),
  ];
}
