import type { Db } from '#cekirdek/db.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';

// 4898: emir iptal edilirken seçilen satın alma talepleri de kapanır. Kuralı ve yazımı satın alma bilir (bu modülün üstündedir; kablolama bağlar).
export interface KapatilacakTalep { id: string; surum: number }
// Kapatılabilen taleplerin sürümü; kapatılamayan talep haritada yoktur.
export type KapatilabilirTalepCozucusu = (db: Db, talepIdleri: readonly string[], kapananEmirler: readonly number[]) => Promise<ReadonlyMap<string, number>>;
export type TalepKilitleyici = (db: Db, talepIdleri: readonly string[]) => Promise<void>;
export type TalepKapatici = (db: Db, kullanici: Kullanici, g: { emirNo: string; kapananEmirler: readonly number[]; talepler: readonly KapatilacakTalep[] }) => Promise<void>;

let cozucu: KapatilabilirTalepCozucusu | null = null;
let kilitleyici: TalepKilitleyici | null = null;
let kapatici: TalepKapatici | null = null;
export function kapatilabilirTalepCozucusuKaydet(c: KapatilabilirTalepCozucusu | null): void { cozucu = c; }
export function talepKilitleyicisiKaydet(c: TalepKilitleyici | null): void { kilitleyici = c; }
export function talepKapaticisiKaydet(c: TalepKapatici | null): void { kapatici = c; }

export async function kapatilabilirTalepler(db: Db, talepIdleri: readonly string[], kapananEmirler: readonly number[]): Promise<ReadonlyMap<string, number>> {
  return cozucu === null || talepIdleri.length === 0 ? new Map<string, number>() : cozucu(db, talepIdleri, kapananEmirler);
}
// Talep kaydı önce talebi, sonra kaleminin emrini kilitler; iptal de aynı sırayla (talep, sonra emir) kilitler ki ikisi birbirini beklemesin.
export async function talepleriOnceKilitle(db: Db, talepler: readonly KapatilacakTalep[]): Promise<void> {
  if (talepler.length === 0) return;
  if (kilitleyici === null) throw new Error('Satın alma talebi kilidi bağlı değil.');
  await kilitleyici(db, talepler.map((t) => t.id));
}
// Emir iptal yazılmadan önce çağrılır: kapanan talep için "emri iptal edildi" görevi açılmaz.
export async function talepleriKapat(db: Db, kullanici: Kullanici, g: Parameters<TalepKapatici>[2]): Promise<void> {
  if (g.talepler.length === 0) return;
  if (kapatici === null) throw new Error('Satın alma talebi kapatıcısı bağlı değil.');
  await kapatici(db, kullanici, g);
}
