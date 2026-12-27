import { kayitIziSutunu, onaylayanSutunu, type Sutun } from '../../../../ortak/arayuz/index.ts';
import type { Izin } from '../tipler.ts';
import type { IkDeposu } from '../veri.ts';

// "Açan / düzenleyen" sütunu yalnız İK'da çizilir; öteki rollere sunucu bu bilgiyi göndermez (IK-96).
export function izSutunlari<S>(depo: IkDeposu, kimlik: (satir: S) => string): Sutun<S>[] {
  return depo.ben.rol === 'ik' ? [kayitIziSutunu((s: S) => depo.izler.get(kimlik(s)))] : [];
}

// İzin listesinin "Onaylayan" sütunu; "Tablo seçenekleri"nden açılır, bu yüzden yalnız görünümü saklanan tabloda verilir.
export function izinOnaylayanSutunlari(depo: IkDeposu): Sutun<Izin>[] {
  return depo.ben.rol === 'ik' ? [{ ...onaylayanSutunu((l: Izin) => depo.izinOnaylayanlari.get(l.id)), ilkGizli: true }] : [];
}
