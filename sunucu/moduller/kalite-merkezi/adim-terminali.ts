import type { Db } from '#cekirdek/db.ts';

// Adımın terminaldeki hâli terminal modülündedir ve o modül kalite-merkezi'ni ithal eder; okuyucu kablolamada bağlanır. Bağ yoksa hiçbir iş
// terminale gönderilmemiş ve bölünmemiş sayılır. numuneSurumleri: gönderilmiş paketlerin taşıdığı parça
// numune planı sürümleri (planı olmayan pakette null). sunumlar: son kararı ret olan
// lotlar ve lotun adedinden yeniden sunulmayacak olan (hurda, hatalı ayrılan). partiler: makineler ya da kişiler arasında bölünmüş adımın ya da kontrol lotlarının partileri (bölünmemişte boş).
export interface AdimTerminalPartisi { no: number; adet: number; sayilan: number; makineId: number | null; kisiId: number | null; lot?: { sira: number; toplam: number } | null }
export interface LotSunumu { parti: number | null; onceki: string; dusen: number }
export interface AdimTerminalHali { terminalde: boolean; partiler: readonly AdimTerminalPartisi[]; numuneSurumleri?: readonly (number | null)[]; sunumlar?: readonly LotSunumu[] }
export type AdimTerminalCozucusu = (db: Db, isEmriIdleri: readonly number[]) => Promise<Map<number, AdimTerminalHali>>;
let cozucu: AdimTerminalCozucusu | null = null;
export const adimTerminalCozucusuKaydet = (c: AdimTerminalCozucusu | null): void => { cozucu = c; };

export const adimTerminalHalleri = async (db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, AdimTerminalHali>> =>
  (isEmriIdleri.length === 0 ? undefined : await cozucu?.(db, isEmriIdleri)) ?? new Map<number, AdimTerminalHali>();
