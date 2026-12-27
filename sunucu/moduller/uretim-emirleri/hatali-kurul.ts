import type { Db } from '#cekirdek/db.ts';
import { cakisma } from '#cekirdek/hata.ts';
import type { HataliKarari } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { HATALI_KURUL_ONAYSIZ } from './kurallar.ts';

// 4877: majör ve kritikte kararı kurul imzalar. Kurul kalite merkezinindir; burada yalnız kaydın imza bekleyip beklemediği sorulur (kablolama).
// Bekleyen kayda ikinci karar, operatör iptali, bölme ve inceleme yazılmaz; Durdur kipinde katılacağı adım başlamaz. Bağlanmamışsa kurul yoktur.
export interface HataliKurulBeklemesi { karar: HataliKarari; ciddiyet: string; durdur: boolean }
export type HataliKurulCozucusu = (db: Db, hataliKaydiIdleri: readonly number[]) => Promise<Map<number, HataliKurulBeklemesi>>;
let cozucu: HataliKurulCozucusu | null = null;
export function hataliKurulCozucusuKaydet(c: HataliKurulCozucusu | null): void { cozucu = c; }
export async function kurulBekleyenler(db: Db, idler: readonly number[]): Promise<Map<number, HataliKurulBeklemesi>> {
  return cozucu === null || idler.length === 0 ? new Map() : cozucu(db, idler);
}

// Karar imzasız uygulanmasın: kaydın son kurulunun bu kararla onaylandığını kurulun sahibi söyler.
export type OnayliKurulCozucusu = (db: Db, hataliKaydiId: number) => Promise<HataliKarari | null>;
let onayliCozucu: OnayliKurulCozucusu | null = null;
export function onayliKurulCozucusuKaydet(c: OnayliKurulCozucusu | null): void { onayliCozucu = c; }
export async function kurulOnayiniDenetle(db: Db, hataliKaydiId: number, karar: HataliKarari): Promise<void> {
  if (onayliCozucu === null || (await onayliCozucu(db, hataliKaydiId)) !== karar) throw cakisma(HATALI_KURUL_ONAYSIZ);
}

// Kurulun reddettiği parçanın sonucunu kalite verir; operatör kendi kaydını iptal edip parçayı işe sağlam döndüremesin.
export type KurulReddiCozucusu = (db: Db, hataliKaydiId: number) => Promise<boolean>;
let redCozucu: KurulReddiCozucusu | null = null;
export function kurulReddiCozucusuKaydet(c: KurulReddiCozucusu | null): void { redCozucu = c; }
export const kurulReddetti = async (db: Db, hataliKaydiId: number): Promise<boolean> => redCozucu !== null && await redCozucu(db, hataliKaydiId);
