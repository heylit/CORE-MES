import type { Db } from '#cekirdek/db.ts';
import { ARKON_SEKME_KAPILARI } from '#paylasilan/arkon-sekmeleri.ts';
import type { HaftalikHedef } from '#paylasilan/sozlesme/uretim-emirleri-haftalik.ts';
import { denemeIsaretliKimlikler } from '../../ayarlar/disari.ts';
import type { HaftaAraligi } from './kurallar.ts';
import * as s from './sorgular.ts';

// 4712: haftanın üretim hedefini arkon verir (Günlük hedef kaydı onundur). arkon bu modülü ithal ettiği için yön kablolamadandır.
export type HaftalikHedefCozucusu = (db: Db, aralik: { baslangic: string; bitis: string }, simdi: number) => Promise<HaftalikHedef>;
let cozucu: HaftalikHedefCozucusu | null = null;
export function haftalikHedefCozucusuKaydet(c: HaftalikHedefCozucusu | null): void { cozucu = c; }

export const haftaninUretimHedefi = async (db: Db, a: HaftaAraligi, simdi: Date): Promise<HaftalikHedef | null> =>
  (cozucu === null ? null : cozucu(db, { baslangic: a.baslangic, bitis: a.bitis }, simdi.getTime()));

// Hedef bölümü Günlük hedef sekmesinin kapısıyla açılır (yeni işlem yok).
const KAPI: readonly string[] = [ARKON_SEKME_KAPILARI.pano.islem, ...ARKON_SEKME_KAPILARI.pano.veya];
export const hedefOkuyabilir = (islemler: Iterable<string>): boolean => [...islemler].some((i) => KAPI.includes(i));

export const denemeEmirleri = async (db: Db, emirIdler: readonly number[]): Promise<Set<number>> =>
  s.denemeEmirleri(db, emirIdler, await denemeIsaretliKimlikler(db, 'uretim_emri'));
