import { defterIzleri } from '../moduller/denetim/disari.ts';
import { aletIziOkuyucusuKaydet, type AletIziOkuyucusu } from '../moduller/kalibrasyon/disari.ts';
import { kayitIzleri } from '../moduller/kisiler/disari.ts';
import type { Bag } from './bag.ts';
import { bag } from './bag.ts';

// `kalibrasyon` modülünün kancalarına bağlananlar: alet ve tür listesinin açan ve düzenleyeni (5047).
export function kalibrasyonBaglari(): Bag[] {
  return [
    bag('değişiklik defteri -> ölçü aleti listesinin izi', aletIziOkuyucusuKaydet, typeof defterIzleri === 'function'
      ? (async (db, tablo, idler) => kayitIzleri(db, await defterIzleri(db, tablo, idler.map((id) => ({ id }))))) satisfies AletIziOkuyucusu : undefined),
  ];
}
