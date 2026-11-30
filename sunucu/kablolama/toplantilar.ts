import * as kaliteMerkezi from '../moduller/kalite-merkezi/disari.ts';
import { kaliteOzetiCozucusuKaydet as toplantiKaliteOzetiCozucusu } from '../moduller/toplantilar/disari.ts';
import type { Bag } from './bag.ts';
import { bag } from './bag.ts';

// `toplantilar` modülünün kancalarına bağlananlar (olayını dinleyenler, istediği çözücüler). Sıra aynı olayın dinleyici sırasıdır.
export function toplantilarBaglari(): Bag[] {
  return [
    bag('açık uygunsuzluk -> toplantı girdisi', toplantiKaliteOzetiCozucusu, kaliteMerkezi.ozet),
  ];
}
