// 5657: emrin planlanan bitişi plan modülünün hesabıdır (Kokpit'le aynı sayı), burada yeniden hesaplanmaz. Plan bu modülü okuduğu için çözücü
// kablolamada kaydedilir (ADR 0006); kayıtsızken (araç, test) alanlar boş kalır.
import type { Db } from '#cekirdek/db.ts';

export interface EmirPlanBitisi {
  bitis: string | null; enAz: string | null; eksikAdim: number; donusBilinmiyor: boolean;
  // Emrin sonundaki açık dış işlerin dönüşü; bilinmiyorsa null.
  donusler?: readonly { isEmriId: number; donus: string | null }[];
}
export type PlanBitisiCozucusu = (db: Db, emirIdleri: readonly number[]) => Promise<ReadonlyMap<number, EmirPlanBitisi>>;
let planBitisi: PlanBitisiCozucusu | null = null;
export function planBitisiCozucusuKaydet(cozucu: PlanBitisiCozucusu | null): void { planBitisi = cozucu; }
export const planBitisleri = async (db: Db, emirIdleri: readonly number[]): Promise<ReadonlyMap<number, EmirPlanBitisi>> =>
  (planBitisi === null || emirIdleri.length === 0 ? new Map() : planBitisi(db, emirIdleri));
