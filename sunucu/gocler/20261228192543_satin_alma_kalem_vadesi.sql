-- Tedarikçi her kaleme ayrı vade ve teslimat türü verebilir; boş, teklifin genel değeri demektir. Var olan satırlar boş kalır.
ALTER TABLE satin_alma_teklif_satiri
  ADD COLUMN vade_gun int CONSTRAINT satin_alma_teklif_satiri_vade CHECK (vade_gun BETWEEN 0 AND 3650),
  ADD COLUMN teslim_sekli text CONSTRAINT satin_alma_teklif_satiri_teslim_sekli CHECK (length(teslim_sekli) <= 200);
