import { terminalHaberiYaz } from '../moduller/arkon/disari.ts';
import { terminalHaberiDinleyicisiKaydet } from '../moduller/oturum/disari.ts';
import type { Bag } from './bag.ts';
import { bag } from './bag.ts';

// `oturum` modülünün kancalarına bağlananlar.
export function oturumBaglari(): Bag[] {
  return [
    bag('oturum nabzı -> üretim terminalinin haberi', terminalHaberiDinleyicisiKaydet, terminalHaberiYaz),
  ];
}
