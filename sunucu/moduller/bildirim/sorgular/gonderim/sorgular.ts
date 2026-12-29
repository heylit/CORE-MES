import type { Db } from '#cekirdek/db.ts';

// 4318: tekil anahtarlı olay daha önce en az bir kişiye yazıldı mı (okunmuş ya da arşivlenmiş satır da sayılır).
export async function tekilYazildiMi(db: Db, tur: string, anahtar: string): Promise<boolean> {
  return (await db.tek<{ var: boolean }>('SELECT EXISTS (SELECT 1 FROM bildirim_kaydi WHERE tur = $1 AND tekil_anahtar = $2) AS var', [tur, anahtar]))?.var ?? false;
}
