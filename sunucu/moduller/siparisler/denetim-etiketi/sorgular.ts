import type { Db } from '#cekirdek/db.ts';
import type { KayitEtiketSatiri } from '#paylasilan/sozlesme/denetim.ts';

// Denetim Kaydı'nda kaydın iç numarası yerine görünen numara ya da ad (4970); `ust`, açılacak kaydın kimliğidir.
export const siparisEtiketleri = (db: Db, idler: readonly number[]): Promise<KayitEtiketSatiri[]> => db.sorgu<KayitEtiketSatiri>(
  `SELECT id, no AS ad, id AS ust FROM siparisler_siparis WHERE id = ANY($1::int[])`, [idler],
);
export const siparisSatiriEtiketleri = (db: Db, idler: readonly number[]): Promise<KayitEtiketSatiri[]> => db.sorgu<KayitEtiketSatiri>(
  `SELECT t.id, s.no || ' / ' || t.sira || '. satır' AS ad, s.id AS ust
     FROM siparisler_siparis_satiri t JOIN siparisler_siparis s ON s.id = t.siparis_id WHERE t.id = ANY($1::int[])`, [idler],
);
export const siparisPartisiEtiketleri = (db: Db, idler: readonly number[]): Promise<KayitEtiketSatiri[]> => db.sorgu<KayitEtiketSatiri>(
  `SELECT p.id, s.no || ' / ' || t.sira || '. satır, ' || p.sira || '. parti' AS ad, s.id AS ust
     FROM siparisler_siparis_satiri_parti p JOIN siparisler_siparis_satiri t ON t.id = p.satir_id JOIN siparisler_siparis s ON s.id = t.siparis_id
    WHERE p.id = ANY($1::int[])`, [idler],
);
export const rfqEtiketleri = (db: Db, idler: readonly number[]): Promise<KayitEtiketSatiri[]> => db.sorgu<KayitEtiketSatiri>(
  `SELECT id, no AS ad, id AS ust FROM siparisler_rfq WHERE id = ANY($1::int[])`, [idler],
);
export const rfqKalemiEtiketleri = (db: Db, idler: readonly number[]): Promise<KayitEtiketSatiri[]> => db.sorgu<KayitEtiketSatiri>(
  `SELECT k.id, r.no || ' / ' || k.sira || '. kalem' AS ad, r.id AS ust
     FROM siparisler_rfq_kalemi k JOIN siparisler_rfq r ON r.id = k.rfq_id WHERE k.id = ANY($1::int[])`, [idler],
);
export const odemeSecenegiEtiketleri = (db: Db, idler: readonly number[]): Promise<KayitEtiketSatiri[]> => db.sorgu<KayitEtiketSatiri>(
  `SELECT id, ad, id AS ust FROM siparisler_odeme_secenegi WHERE id = ANY($1::int[])`, [idler],
);
export const siparisBirimiEtiketleri = (db: Db, idler: readonly number[]): Promise<KayitEtiketSatiri[]> => db.sorgu<KayitEtiketSatiri>(
  `SELECT id, ad, id AS ust FROM siparisler_siparis_birimi WHERE id = ANY($1::int[])`, [idler],
);
export const teklifSablonuEtiketleri = (db: Db, idler: readonly number[]): Promise<KayitEtiketSatiri[]> => db.sorgu<KayitEtiketSatiri>(
  `SELECT id, ad, id AS ust FROM siparisler_teklif_formu_sablonu WHERE id = ANY($1::int[])`, [idler],
);
