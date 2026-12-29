import type { Db } from '#cekirdek/db.ts';

// Kişinin departmanı üst kattadır (ik); okuyucuyu kablolama kaydeder (ADR 0006). Personel kaydı olmayan kişi haritada yoktur.
export type KisiDepartmaniKaynagi = (db: Db, kisiIdleri: readonly number[]) => Promise<Map<number, number | null>>;
let kayitli: KisiDepartmaniKaynagi | null = null;
export const kisiDepartmaniKaynagiKaydet = (oku: KisiDepartmaniKaynagi): void => { kayitli = oku; };
export function kisiDepartmanlari(db: Db, kisiIdleri: readonly number[]): ReturnType<KisiDepartmaniKaynagi> {
  if (kayitli === null) throw new Error('Denetim kişi departmanı kaynağı bağlanmamış.');
  return kayitli(db, kisiIdleri);
}
