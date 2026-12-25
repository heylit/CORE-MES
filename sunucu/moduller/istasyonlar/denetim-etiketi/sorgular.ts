import type { Db } from '#cekirdek/db.ts';
import type { KayitEtiketSatiri } from '#paylasilan/sozlesme/denetim.ts';

// Denetim Kaydı'nda kaydın iç numarası yerine görünen numara ya da ad (4970); `ust`, açılacak kaydın kimliğidir.
export const isMerkeziEtiketleri = (db: Db, idler: readonly number[]): Promise<KayitEtiketSatiri[]> => db.sorgu<KayitEtiketSatiri>(
  `SELECT id, kod AS ad, id AS ust FROM is_merkezi WHERE id = ANY($1::int[])`, [idler],
);
export const istasyonEtiketleri = (db: Db, idler: readonly number[]): Promise<KayitEtiketSatiri[]> => db.sorgu<KayitEtiketSatiri>(
  `SELECT id, kod AS ad, id AS ust FROM istasyon WHERE id = ANY($1::int[])`, [idler],
);
export const makineEtiketleri = (db: Db, idler: readonly number[]): Promise<KayitEtiketSatiri[]> => db.sorgu<KayitEtiketSatiri>(
  `SELECT id, kod AS ad, id AS ust FROM makine WHERE id = ANY($1::int[])`, [idler],
);
export const ekipEtiketleri = (db: Db, idler: readonly number[]): Promise<KayitEtiketSatiri[]> => db.sorgu<KayitEtiketSatiri>(
  `SELECT id, kod AS ad, id AS ust FROM ekip WHERE id = ANY($1::int[])`, [idler],
);
export const operasyonTipiEtiketleri = (db: Db, idler: readonly number[]): Promise<KayitEtiketSatiri[]> => db.sorgu<KayitEtiketSatiri>(
  `SELECT id, kod AS ad, id AS ust FROM istasyonlar_operasyon_tipi WHERE id = ANY($1::int[])`, [idler],
);
