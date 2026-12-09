-- 4323: siparişten açılan emir (ya da partisi) kalemin teslim takvimi satırına bağlanır; teslimi o satırın termininden gelir.
-- Yalnız ekler: var olan emirler takvimsizdir. Anahtar kısıtlayıcıdır: emre bağlı takvim satırı silinmez.
ALTER TABLE uretim_emri
  ADD COLUMN siparis_takvim_id int CONSTRAINT uretim_emri_siparis_takvim REFERENCES siparisler_teslim_takvimi (id);
CREATE INDEX uretim_emri_siparis_takvim_dizini ON uretim_emri (siparis_takvim_id) WHERE siparis_takvim_id IS NOT NULL;
