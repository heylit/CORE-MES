import { tezgahCalismaCozucusuKaydet as oeeTezgahCalismaCozucusu } from '../moduller/oee/disari.ts';
import { tezgahCalismaAraliklari } from '../moduller/tezgah-baglantisi/disari.ts';
import type { Bag } from './bag.ts';
import { bag } from './bag.ts';

// `oee` modülünün kancalarına bağlananlar (olayını dinleyenler, istediği çözücüler). Sıra aynı olayın dinleyici sırasıdır.
export function oeeBaglari(): Bag[] {
  return [
    // 4400: OEE geçişi açık makinede çalışma süresi tezgâhtan (tezgah-baglantisi oee'yi ithal eder; ters yön kablolamayla).
    bag('tezgâh çalışma dilimleri -> makine OEE çalışma süresi', oeeTezgahCalismaCozucusu, tezgahCalismaAraliklari),
  ];
}
