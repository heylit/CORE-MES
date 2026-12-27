import { malzemeIhtiyaciCozucusu } from '../moduller/malzeme-izi/disari.ts';
import { malzemeninIhtiyaci } from '../moduller/plan/disari.ts';
import type { Bag } from './bag.ts';
import { bag } from './bag.ts';

export function malzemeIziBaglari(): Bag[] {
  return [
    bag('malzemenin açık işlerdeki ihtiyacı (MRP) -> Malzeme 360', malzemeIhtiyaciCozucusu, malzemeninIhtiyaci),
  ];
}
