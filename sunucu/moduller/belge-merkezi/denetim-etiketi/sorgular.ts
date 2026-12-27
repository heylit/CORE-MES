import type { Db } from '#cekirdek/db.ts';
import type { KayitEtiketSatiri } from '#paylasilan/sozlesme/denetim.ts';

// Denetim Kaydı'nda belgenin iç numarası yerine adı (4970).
export const belgeEtiketleri = (db: Db, idler: readonly number[]): Promise<KayitEtiketSatiri[]> => db.sorgu<KayitEtiketSatiri>(
  'SELECT id, ad, id AS ust FROM belge_merkezi_belge WHERE id = ANY($1::int[])', [idler],
);
