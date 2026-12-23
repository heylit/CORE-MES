import type { Db } from '#cekirdek/db.ts';
import { acikEmirIhlali, smartesKapanisIhlali } from './kurallar.ts';
import type { UstEmirSatiri } from './sorgular.ts';
import { emrinSmartesSatirlari } from './sorgular.ts';

// 4677: SmartES emrinin satırları SmartES'te kapalı mı (pasif, bitti, silindi) ve CORE'a yazılmamış sayımı var mı. Aynanın ve kuyruğun
// sahibi smartes'tir; kablolama.ts bağlar (bu modül smartes'i ithal etmez). kilit: komutta ayna satırları kilitlenir, önizlemede kilitlenmez.
export interface SmartesKapanisDurumu { kapali: boolean; bekleyenSayim: number }
export type SmartesKapanisCozucusu = (db: Db, smartesIdleri: readonly number[], kilit: boolean) => Promise<SmartesKapanisDurumu>;
let cozucu: SmartesKapanisCozucusu | null = null;
export function smartesKapanisCozucusuKaydet(c: SmartesKapanisCozucusu | null): void { cozucu = c; }

// İptal ve arşivin SmartES kapısı: önizleme ile komut aynı metni verir. CORE'un yönettiği emirde ek sorgu yok. Kapanmış emrin nedenini çağıranın
// kendi kuralı söyler. Bağ yoksa kapalı sayılmaz.
export async function smartesKapanisEngeli(db: Db, e: Pick<UstEmirSatiri, 'id' | 'durum' | 'arsiv' | 'smartesYonetiyor'>, kilit: boolean): Promise<string | null> {
  if (!e.smartesYonetiyor || acikEmirIhlali(e.durum, e.arsiv) !== null) return null;
  const satirlar = await emrinSmartesSatirlari(db, e.id);
  return smartesKapanisIhlali(cozucu === null ? { kapali: false, bekleyenSayim: 0 } : await cozucu(db, satirlar, kilit));
}
