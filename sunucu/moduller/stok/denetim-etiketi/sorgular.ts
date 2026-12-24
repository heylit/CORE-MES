import type { Db } from '#cekirdek/db.ts';
import type { KayitEtiketSatiri } from '#paylasilan/sozlesme/denetim.ts';

// Denetim Kaydı'nda kaydın iç numarası yerine görünen numara ya da ad (4970); `ust`, açılacak kaydın kimliğidir.
export const konumEtiketleri = (db: Db, idler: readonly number[]): Promise<KayitEtiketSatiri[]> => db.sorgu<KayitEtiketSatiri>(
  `SELECT id, kod AS ad, id AS ust FROM stok_konum WHERE id = ANY($1::int[])`, [idler],
);
// `ust` malzeme numarasıdır: malzemenin kodunu malzemeler modülü verir.
export const bakiyeEtiketleri = (db: Db, idler: readonly number[]): Promise<KayitEtiketSatiri[]> => db.sorgu<KayitEtiketSatiri>(
  `SELECT b.id::int AS id, k.kod AS ad, b.malzeme_id AS ust
     FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE b.id = ANY($1::int[])`, [idler],
);
export const partiEtiketleri = (db: Db, idler: readonly number[]): Promise<KayitEtiketSatiri[]> => db.sorgu<KayitEtiketSatiri>(
  `SELECT id::int AS id, lot_no AS ad, malzeme_id AS ust FROM stok_parti WHERE id = ANY($1::int[])`, [idler],
);
