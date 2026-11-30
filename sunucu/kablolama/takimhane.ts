import { canliPlan } from '../moduller/plan/disari.ts';
import { canliPlanOkuyucusu as takimhaneCanliPlanOkuyucusu } from '../moduller/takimhane/disari.ts';
import type { Bag } from './bag.ts';
import { bag } from './bag.ts';

// `takimhane` modülünün kancalarına bağlananlar (olayını dinleyenler, istediği çözücüler). Sıra aynı olayın dinleyici sırasıdır.
export function takimhaneBaglari(): Bag[] {
  return [
    bag('canlı plan penceresi -> aparat ayırma (Takımhane)', takimhaneCanliPlanOkuyucusu, canliPlan),
  ];
}
