import type { Db } from '#cekirdek/db.ts';
import type { KayitEtiketSatiri } from '#paylasilan/sozlesme/denetim.ts';

// Denetim Kaydı'nda kaydın iç numarası yerine görünen numara ya da ad (4970); `ust`, açılacak kaydın kimliğidir.
export const vardiyaEtiketleri = (db: Db, idler: readonly number[]): Promise<KayitEtiketSatiri[]> => db.sorgu<KayitEtiketSatiri>(
  `SELECT id, ad, id AS ust FROM vardiya WHERE id = ANY($1::int[])`, [idler],
);
export const planliDurusEtiketleri = (db: Db, idler: readonly number[]): Promise<KayitEtiketSatiri[]> => db.sorgu<KayitEtiketSatiri>(
  `SELECT id, baslik AS ad, id AS ust FROM vardiya_planli_durus WHERE id = ANY($1::int[])`, [idler],
);
export const molaEtiketleri = (db: Db, idler: readonly number[]): Promise<KayitEtiketSatiri[]> => db.sorgu<KayitEtiketSatiri>(
  `SELECT m.id, v.ad, v.id AS ust FROM vardiya_molasi m JOIN vardiya v ON v.id = m.vardiya_id WHERE m.id = ANY($1::int[])`, [idler],
);
export const fazlaMesaiEtiketleri = (db: Db, idler: readonly number[]): Promise<KayitEtiketSatiri[]> => db.sorgu<KayitEtiketSatiri>(
  `SELECT id, to_char(tarih, 'DD.MM.YYYY') AS ad, id AS ust FROM vardiya_fazla_mesai WHERE id = ANY($1::int[])`, [idler],
);
