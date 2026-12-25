import { defterIzleri } from '../moduller/denetim/disari.ts';
import { nedenIziOkuyucusuKaydet, nedenKullanimOkuyucusuKaydet, type NedenIziOkuyucusu } from '../moduller/durus-nedenleri/disari.ts';
import { kayitIzleri } from '../moduller/kisiler/disari.ts';
import { nedenKullanimlari } from '../moduller/uretim-emirleri/disari.ts';
import type { Bag } from './bag.ts';
import { bag } from './bag.ts';

// `durus-nedenleri` modülünün kancalarına bağlananlar (istediği okuyucular).
export function durusNedenleriBaglari(): Bag[] {
  return [
    bag('üretim kayıtları -> neden kullanımı', nedenKullanimOkuyucusuKaydet, nedenKullanimlari),
    bag('değişiklik defteri -> duruş nedeni listesinin izi', nedenIziOkuyucusuKaydet, typeof defterIzleri === 'function'
      ? (async (db, idler) => kayitIzleri(db, await defterIzleri(db, 'durus_nedeni', idler.map((id) => ({ id }))))) satisfies NedenIziOkuyucusu : undefined),
  ];
}
