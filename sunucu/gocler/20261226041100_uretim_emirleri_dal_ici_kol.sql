-- 5164: dalın içinden ayrılan kol, çarpanı 1 olan adımda da parça sayar (parca_carpani 1); öteki dal o mamulün parçasını yine yapar, üst emrin
-- mamul adedi düşmez. Kısıt yalnız gevşer: var olan satırlar değişmez, açık eski kollar eski sayılışıyla biter.
ALTER TABLE uretim_emri
  DROP CONSTRAINT uretim_emri_parca_kolu,
  ADD CONSTRAINT uretim_emri_parca_kolu CHECK ((parca_emir_id IS NULL AND parca_carpani IS NULL)
    OR (parca_emir_id IS NOT NULL AND parca_carpani IS NOT NULL AND parca_carpani >= 1 AND ust_emir_id IS NOT NULL AND parca_emir_id <> id));
