import type { Db } from '#cekirdek/db.ts';
import type { KayitEtiketSatiri } from '#paylasilan/sozlesme/denetim.ts';

// Denetim Kaydı'nda kaydın iç numarası yerine görünen numara ya da ad (4970); `ust`, açılacak kaydın kimliğidir.
export const siparisOdemesiEtiketleri = (db: Db, idler: readonly number[]): Promise<KayitEtiketSatiri[]> => db.sorgu<KayitEtiketSatiri>(
  `SELECT id, siparis_no AS ad, satin_alma_talep_id::text AS ust FROM finans_siparis_odemesi WHERE id = ANY($1::int[]) AND siparis_no <> ''`, [idler],
);
export const tedarikciAlacagiEtiketleri = (db: Db, idler: readonly number[]): Promise<KayitEtiketSatiri[]> => db.sorgu<KayitEtiketSatiri>(
  `SELECT id, siparis_no AS ad, satin_alma_talep_id::text AS ust FROM finans_tedarikci_alacagi WHERE id = ANY($1::int[]) AND siparis_no <> ''`, [idler],
);
