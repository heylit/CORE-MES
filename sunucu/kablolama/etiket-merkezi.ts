import { gkkOzetiCozucusuKaydet } from '../moduller/etiket-merkezi/disari.ts';
import * as kaliteMerkezi from '../moduller/kalite-merkezi/disari.ts';
import type { Bag } from './bag.ts';
import { bag } from './bag.ts';

// `etiket-merkezi` modülünün kancalarına bağlananlar (olayını dinleyenler, istediği çözücüler). Sıra aynı olayın dinleyici sırasıdır.
export function etiketMerkeziBaglari(): Bag[] {
  return [
    // Onaylı kapanışın dış maddeleri (1074 a): sahipler üretim emirlerini okur, çözücüleri ters yönde kaydedilir.
    bag('GKK özeti -> malzeme etiketi', gkkOzetiCozucusuKaydet, kaliteMerkezi.girisOzetleri),
  ];
}
