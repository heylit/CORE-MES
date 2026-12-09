import { uretimAkisiYansimaOkuyucusuKaydet } from '../moduller/akis/disari.ts';
import { uretimAkisiYansimalari } from '../moduller/arkon/disari.ts';
import type { Bag } from './bag.ts';
import { bag } from './bag.ts';

// `akis` modülünün kancalarına bağlananlar.
export function akisBaglari(): Bag[] {
  return [
    // 4248 G4: Üretim akışının terminal satırları Arkon'un TMI yansımalarıdır (ikisi aynı katta, ADR 0006).
    bag('arkon TMI yansımaları -> üretim akışı', uretimAkisiYansimaOkuyucusuKaydet, uretimAkisiYansimalari),
  ];
}
