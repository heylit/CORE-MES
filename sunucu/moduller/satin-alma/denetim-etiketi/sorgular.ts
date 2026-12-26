import type { Db } from '#cekirdek/db.ts';
import type { KayitEtiketSatiri } from '#paylasilan/sozlesme/denetim.ts';

// Denetim Kaydı'nda kaydın iç numarası yerine görünen numara ya da ad (4970); `ust`, açılacak kaydın kimliğidir.
// TMI numarası olmayan eski siparişte Logo ya da tedarikçi numarası, o da yoksa talep numarası görünür (genel aramayla aynı sıra).
export const alimEtiketleri = (db: Db, idler: readonly string[]): Promise<KayitEtiketSatiri[]> => db.sorgu<KayitEtiketSatiri>(
  `SELECT s.teklif_id::text AS id, coalesce(s.no, nullif(s.siparis_no, ''), t.no) AS ad, s.talep_id::text AS ust
     FROM satin_alma_siparis s JOIN satin_alma_talep t ON t.id = s.talep_id WHERE s.teklif_id = ANY($1::uuid[])`, [idler],
);
export const alimSatiriEtiketleri = (db: Db, idler: readonly number[]): Promise<KayitEtiketSatiri[]> => db.sorgu<KayitEtiketSatiri>(
  `SELECT r.id, coalesce(s.no, nullif(s.siparis_no, ''), t.no) AS ad, s.talep_id::text AS ust
     FROM satin_alma_siparis_satiri r JOIN satin_alma_siparis s ON s.talep_id = r.talep_id AND s.teklif_id = r.teklif_id
     JOIN satin_alma_talep t ON t.id = s.talep_id WHERE r.id = ANY($1::int[])`, [idler],
);
export const teklifEtiketleri = (db: Db, idler: readonly string[]): Promise<KayitEtiketSatiri[]> => db.sorgu<KayitEtiketSatiri>(
  `SELECT q.id::text AS id, coalesce(t.rfq_no, t.no) AS ad, q.talep_id::text AS ust
     FROM satin_alma_teklif q JOIN satin_alma_talep t ON t.id = q.talep_id WHERE q.id = ANY($1::uuid[])`, [idler],
);
