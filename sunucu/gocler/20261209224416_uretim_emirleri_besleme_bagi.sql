-- 4309 D2: seviyede patlatılan emrin kesilen alt parçası için açılan emir hangi emri, hangi düğümde beslediğini taşır; ana emir silinince bağ düşer, düğüm iz olarak kalır.
ALTER TABLE uretim_emri
  ADD COLUMN besledigi_emir_id int NULL CONSTRAINT uretim_emri_besledigi_emir REFERENCES uretim_emri ON DELETE SET NULL,
  ADD COLUMN besledigi_dugum text NULL,
  ADD CONSTRAINT uretim_emri_besleme_tutarli CHECK (besledigi_emir_id IS NULL OR besledigi_dugum IS NOT NULL),
  ADD CONSTRAINT uretim_emri_besleme_kendine_degil CHECK (besledigi_emir_id IS NULL OR besledigi_emir_id <> id),
  ADD CONSTRAINT uretim_emri_besleme_dugum_bicimi CHECK (besledigi_dugum IS NULL OR besledigi_dugum ~ '^0(\.[0-9]+)+$');

CREATE INDEX uretim_emri_besledigi_emir_idx ON uretim_emri (besledigi_emir_id);
