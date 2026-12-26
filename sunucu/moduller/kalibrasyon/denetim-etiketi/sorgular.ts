import type { Db } from '#cekirdek/db.ts';
import type { KayitEtiketSatiri } from '#paylasilan/sozlesme/denetim.ts';

// Denetim Kaydı'nda iç numara yerine alet numarası ve tür adı (4970).
export const aletEtiketleri = (db: Db, idler: readonly number[]): Promise<KayitEtiketSatiri[]> => db.sorgu<KayitEtiketSatiri>(
  'SELECT id, no AS ad, id AS ust FROM olcu_aleti WHERE id = ANY($1::int[])', [idler],
);
export const aletTuruEtiketleri = (db: Db, idler: readonly number[]): Promise<KayitEtiketSatiri[]> => db.sorgu<KayitEtiketSatiri>(
  'SELECT id, ad FROM olcu_aleti_turu WHERE id = ANY($1::int[])', [idler],
);
