import type { Db } from '#cekirdek/db.ts';
import type { KayitEtiketSatiri } from '#paylasilan/sozlesme/denetim.ts';

// Denetim Kaydı'nda duruş nedeninin iç numarası yerine kodu ve adı (4970).
export const durusNedeniEtiketleri = (db: Db, idler: readonly number[]): Promise<KayitEtiketSatiri[]> => db.sorgu<KayitEtiketSatiri>(
  `SELECT id, kod || ' ' || ad AS ad FROM durus_nedeni WHERE id = ANY($1::int[])`, [idler],
);
