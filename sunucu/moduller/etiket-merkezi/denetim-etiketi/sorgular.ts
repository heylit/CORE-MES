import type { Db } from '#cekirdek/db.ts';
import type { KayitEtiketSatiri } from '#paylasilan/sozlesme/denetim.ts';

// Denetim Kaydı'nda iç numara yerine yazıcının adı (4970).
export const yaziciEtiketleri = (db: Db, idler: readonly number[]): Promise<KayitEtiketSatiri[]> => db.sorgu<KayitEtiketSatiri>(
  'SELECT id, ad FROM etiket_merkezi_yazici WHERE id = ANY($1::int[])', [idler],
);
