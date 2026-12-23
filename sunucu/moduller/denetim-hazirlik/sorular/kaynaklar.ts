import type { Db } from '#cekirdek/db.ts';

// Departman listesi üst kattadır (ik); okuyucuyu kablolama kaydeder (ADR 0006).
export type DepartmanKaynagi = (db: Db) => Promise<{ no: number; ad: string }[]>;
let kayitli: DepartmanKaynagi | null = null;
export const departmanKaynagiKaydet = (oku: DepartmanKaynagi): void => { kayitli = oku; };
export function departmanlar(db: Db): ReturnType<DepartmanKaynagi> {
  if (kayitli === null) throw new Error('Denetim departman kaynağı bağlanmamış.');
  return kayitli(db);
}
