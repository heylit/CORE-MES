import type { Db } from '#cekirdek/db.ts';
import { eskiMi } from './kurallar.ts';
import { aralikSaniye } from './servis.ts';
import * as s from './sorgular.ts';

export async function calisanTezgahlar(db: Db, simdi: Date): Promise<number[]> {
  const aralik = await aralikSaniye(db);
  const calisan = new Set((await s.okumalar(db)).filter((o) => o.durum === 'calisiyor' && !eskiMi(o.okundu, simdi, aralik)).map((o) => o.cihazAdi));
  if (calisan.size === 0) return [];
  return (await s.eslemeleriGetir(db)).flatMap((e) => (e.makineId !== null && calisan.has(e.cihazAdi) ? [e.makineId] : []));
}
