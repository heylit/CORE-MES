import { nedenKullanimOkuyucusuKaydet } from '../moduller/durus-nedenleri/disari.ts';
import { nedenKullanimlari } from '../moduller/uretim-emirleri/disari.ts';
import type { Bag } from './bag.ts';
import { bag } from './bag.ts';

// `durus-nedenleri` modülünün kancalarına bağlananlar (istediği okuyucular).
export function durusNedenleriBaglari(): Bag[] {
  return [
    bag('üretim kayıtları -> neden kullanımı', nedenKullanimOkuyucusuKaydet, nedenKullanimlari),
  ];
}
