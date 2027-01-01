-- 5818: müşteriden dönenin yerine açılan emir siparişin üretimi sayılmaz; kaleme bağlanmaz, hangi kalemin iadesi için olduğu ayrı yazılır.
ALTER TABLE uretim_emri
  ADD COLUMN iade_siparis_satiri_id int CONSTRAINT uretim_emri_iade_siparis_satiri REFERENCES siparisler_siparis_satiri (id),
  ADD CONSTRAINT uretim_emri_iade_kalemsiz CHECK (iade_siparis_satiri_id IS NULL OR siparis_satiri_id IS NULL);
CREATE INDEX uretim_emri_iade_siparis_satiri_idx ON uretim_emri (iade_siparis_satiri_id) WHERE iade_siparis_satiri_id IS NOT NULL;
