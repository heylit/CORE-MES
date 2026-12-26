import type { Db } from '#cekirdek/db.ts';
import type { KayitEtiketSatiri } from '#paylasilan/sozlesme/denetim.ts';

// Denetim Kaydı'nda iç numara yerine noktanın ve aracın adı (4970).
export const noktaEtiketleri = (db: Db, idler: readonly number[]): Promise<KayitEtiketSatiri[]> => db.sorgu<KayitEtiketSatiri>(
  'SELECT id, ad FROM sevkiyat_noktasi WHERE id = ANY($1::int[])', [idler],
);
export const aracEtiketleri = (db: Db, idler: readonly number[]): Promise<KayitEtiketSatiri[]> => db.sorgu<KayitEtiketSatiri>(
  'SELECT id, ad FROM sevkiyat_araci WHERE id = ANY($1::int[])', [idler],
);
