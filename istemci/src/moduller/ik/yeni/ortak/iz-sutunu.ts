import { kayitIziSutunu, type Sutun } from '../../../../ortak/arayuz/index.ts';
import type { IkDeposu } from '../veri.ts';

// "Açan / düzenleyen" sütunu yalnız İK'da çizilir; öteki rollere sunucu bu bilgiyi göndermez (IK-96).
export function izSutunlari<S>(depo: IkDeposu, kimlik: (satir: S) => string): Sutun<S>[] {
  return depo.ben.rol === 'ik' ? [kayitIziSutunu((s: S) => depo.izler.get(kimlik(s)))] : [];
}
