import type { Db } from '#cekirdek/db.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { BulguSeviyesi } from '#paylasilan/sozlesme/ic-denetimler.ts';

// Kişinin departmanı üst kattadır (ik); okuyucuyu kablolama kaydeder (ADR 0006). Personel kaydı olmayan kişi haritada yoktur.
export type KisiDepartmaniKaynagi = (db: Db, kisiIdleri: readonly number[]) => Promise<Map<number, number | null>>;
let kayitli: KisiDepartmaniKaynagi | null = null;
export const kisiDepartmaniKaynagiKaydet = (oku: KisiDepartmaniKaynagi): void => { kayitli = oku; };
export function kisiDepartmanlari(db: Db, kisiIdleri: readonly number[]): ReturnType<KisiDepartmaniKaynagi> {
  if (kayitli === null) throw new Error('Denetim kişi departmanı kaynağı bağlanmamış.');
  return kayitli(db, kisiIdleri);
}

// Bulgunun DÖF'ü üst kattadır (kalite-merkezi). Bağlı değilse denetim bitmez: DÖF'süz biten bulgu kimsenin işi olmazdı.
export interface BulguDofu { anahtar: string; baslik: string; madde: string | null; seviye: BulguSeviyesi; gorulen: string | null; sorumlu: { id: number; ad: string }; termin: string }
export interface DofBagi {
  ac: (db: Db, kullanici: Kullanici, bulgu: BulguDofu) => Promise<{ kimlik: string; no: string }>;
  // DÖF'ü açılmamış ya da silinmiş anahtar haritada yoktur.
  durumlar: (db: Db, anahtarlar: readonly string[]) => Promise<ReadonlyMap<string, { kimlik: string; no: string; kapali: boolean }>>;
}
const kayitliDof: { [K in keyof DofBagi]: DofBagi[K] | null } = { ac: null, durumlar: null };
export const dofBagiKaydet = {
  ac: (f: DofBagi['ac']): void => { kayitliDof.ac = f; },
  durumlar: (f: DofBagi['durumlar']): void => { kayitliDof.durumlar = f; },
};
export function dofBagi(): DofBagi {
  const { ac, durumlar } = kayitliDof;
  if (ac === null || durumlar === null) throw new Error('Denetim DÖF bağı kurulmamış.');
  return { ac, durumlar };
}
