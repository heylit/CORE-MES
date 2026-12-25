-- 5069: çarpanlı dal adımında (bir mamul için birden çok parça) ayrılan hatalı parçanın kolu. Kolun adedi parçadır; üst emrin mamul adedinden
-- düşülmez, düşülseydi 9 mamullük işte 3 parça ayrılınca 3 mamul eksilirdi. parca_emir_id parçanın çıktığı emir, parca_carpani o adımda bir
-- mamulün parçası. Yalnız ekleme: var olan satırlarda ikisi de boştur, onların adedi bugünkü gibi üst emirden düşülmüştür.
ALTER TABLE uretim_emri
  ADD COLUMN parca_emir_id int CONSTRAINT uretim_emri_parca_emri REFERENCES uretim_emri,
  ADD COLUMN parca_carpani int,
  ADD CONSTRAINT uretim_emri_parca_kolu CHECK ((parca_emir_id IS NULL AND parca_carpani IS NULL)
    OR (parca_emir_id IS NOT NULL AND parca_carpani IS NOT NULL AND parca_carpani > 1 AND ust_emir_id IS NOT NULL AND parca_emir_id <> id));
CREATE INDEX uretim_emri_parca_emri_idx ON uretim_emri (parca_emir_id) WHERE parca_emir_id IS NOT NULL;
