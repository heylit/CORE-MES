import * as arkon from '../moduller/arkon/disari.ts';
import { bakimCozucusu as planBakimCozucusu, gelirAdetleriCozucusu, payIlerlemesiCozucusu, malzemeMaliyetiCozucusu, planMotoruCozucusu, sunucuPlanCozucusu, tahminiMaliyetCozucusu } from '../moduller/plan/disari.ts';
import { emirlerinGelirAdetleri, isEmriTahminiMaliyetleri, uretimEmriMalzemeMaliyetleri } from '../moduller/proje-maliyet/disari.ts';
import * as uretimEmirleri from '../moduller/uretim-emirleri/disari.ts';
import type { Bag } from './bag.ts';
import { bag } from './bag.ts';

// `plan` modülünün kancalarına bağlananlar (olayını dinleyenler, istediği çözücüler). Sıra aynı olayın dinleyici sırasıdır.
export function planBaglari(): Bag[] {
  return [
    bag('iş emri tahmini maliyeti -> plan', tahminiMaliyetCozucusu, isEmriTahminiMaliyetleri),
    bag('pay ilerlemesi (terminal sayımı) -> plan', payIlerlemesiCozucusu, uretimEmirleri.payIlerlemeleri),
    bag('üretim emri malzeme maliyeti -> plan', malzemeMaliyetiCozucusu, uretimEmriMalzemeMaliyetleri),
    bag('kalem gelir adedi (PM-36a) -> plan', gelirAdetleriCozucusu, emirlerinGelirAdetleri),
    bag('periyodik bakım -> plan girdisi', planBakimCozucusu, arkon.periyodikBakimlar),
    // ADR 0018, 627 a: canlıya almada asıl planın son sözü ortak motordadır. Çözücü de plan modülündedir (ADR 0020); kayıt bağı kalkınca
    // plan servisi onu doğrudan çağırır (UYUM-BORCU P-B35).
    bag('plan motoru -> plan', planMotoruCozucusu, sunucuPlanCozucusu),
  ];
}
