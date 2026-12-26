-- 5259: masraf kime ödeniyorsa ona yazılır: diger_masraf tedarikçiye, baska_masraf başkasına (ör. gümrükçü) ödenendir. Boş, eski kayıttır:
-- masrafın kime ödendiği bilinmez, tutarı diger_masraf'tadır. Var olan satır dönüştürülmez.
ALTER TABLE satin_alma_teklif ADD COLUMN baska_masraf numeric(18,4) CONSTRAINT satin_alma_teklif_baska_masraf CHECK (baska_masraf >= 0);

-- Gövde 20261111152000 ile aynıdır; yalnız başkasına ödenen masraf eklenir (alım maliyeti iki masrafı da taşır).
CREATE OR REPLACE FUNCTION satin_alma_teklif_toplami(p_talep uuid, p_teklif uuid) RETURNS numeric LANGUAGE sql STABLE AS $$
  SELECT round(
    COALESCE((SELECT sum(satin_alma_etkin_birim_fiyat(s.talep_id, s.teklif_id, s.kalem_id, s.birim_fiyat, GREATEST(k.miktar, s.en_az_miktar))
                         * GREATEST(k.miktar, s.en_az_miktar) * (1 - COALESCE(s.iskonto_yuzdesi, 0) / 100))
                FROM satin_alma_teklif_satiri s
                JOIN satin_alma_talep_kalemi k ON k.talep_id = s.talep_id AND k.id = s.kalem_id
               WHERE s.talep_id = q.talep_id AND s.teklif_id = q.id), 0) * (1 - q.iskonto_yuzdesi / 100)
    + CASE WHEN q.nakliye_dahil THEN 0 ELSE q.nakliye END + q.diger_masraf + COALESCE(q.baska_masraf, 0), 4)
  FROM satin_alma_teklif q WHERE q.talep_id = p_talep AND q.id = p_teklif
$$;
