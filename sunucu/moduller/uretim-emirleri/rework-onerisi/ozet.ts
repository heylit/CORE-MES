import type { Db } from '#cekirdek/db.ts';
import type { ReworkOnerisi } from '#paylasilan/sozlesme/rework-onerisi.ts';
import { kisiAdlari } from '../../kisiler/disari.ts';
import { kayitlarinOnerileri, type OneriSatiri } from './sorgular.ts';

export async function onerileriOzetle(db: Db, satirlar: readonly OneriSatiri[]): Promise<ReworkOnerisi[]> {
  if (satirlar.length === 0) return [];
  const adlar = await kisiAdlari(db, [...new Set(satirlar.flatMap((o) => (o.kapatanKisiId === null ? [o.onerenKisiId] : [o.onerenKisiId, o.kapatanKisiId])))]);
  const kisi = (id: number) => ({ id, ad: adlar.get(id) ?? null });
  return satirlar.map((o) => ({
    id: o.id, hataliKaydiId: o.hataliKaydiId, surum: o.surum, durum: o.durum, ciddiyet: o.ciddiyet, not: o.not,
    sartnameId: o.sartnameId, operasyonTipiId: o.operasyonTipiId, aciklama: o.aciklama, oneren: kisi(o.onerenKisiId), onerildi: o.onerildi, onayaDustu: o.onayaDustu,
    kapanis: o.kapandi === null || o.kapatanKisiId === null ? null : { kisi: kisi(o.kapatanKisiId), zaman: o.kapandi, neden: o.kapanisNedeni },
  }));
}

export const hataliKaydininOnerileri = async (db: Db, hataliKaydiId: number): Promise<ReworkOnerisi[]> => onerileriOzetle(db, await kayitlarinOnerileri(db, [hataliKaydiId]));

// Kaydın son önerisi; önceki öneriler geçmiştedir.
export async function oneriOzetleri(db: Db, hataliKaydiIdleri: readonly number[]): Promise<Map<number, ReworkOnerisi>> {
  return new Map((await onerileriOzetle(db, await kayitlarinOnerileri(db, hataliKaydiIdleri))).map((o) => [o.hataliKaydiId, o]));
}
