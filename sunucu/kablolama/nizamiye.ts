import * as ik from '../moduller/ik/disari.ts';
import * as nizamiye from '../moduller/nizamiye/disari.ts';
import * as vardiya from '../moduller/vardiya/disari.ts';
import type { Bag } from './bag.ts';
import { bag } from './bag.ts';

// `nizamiye` modülünün kancalarına bağlananlar: acil durum yoklamasında kimin çalıştığı ve vardiyada olması gerektiği.
export function nizamiyeBaglari(): Bag[] {
  return [
    bag('vardiya aralıkları -> acil durum yoklaması', nizamiye.yoklamaVardiyaCozucusu, vardiya.basladigiGunTakvimleri),
    bag('vardiya iş günleri -> acil durum yoklaması', nizamiye.yoklamaIsGunuCozucusu, vardiya.kisilerinIsGunleri),
    bag('İK çalışanları -> acil durum yoklaması', nizamiye.yoklamaPersonelCozucusu, ik.calisanPersonel),
  ];
}
