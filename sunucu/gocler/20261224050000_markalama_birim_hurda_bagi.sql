-- Hurdaya ayrılan markalı parçanın emirdeki hurdası (kart 4961). Yalnız boş geçilebilen sütunlar eklenir; eski hurda birimler boş kalır.
-- İş emri sayı kimliğiyle tutulur (operasyon numarası rota değişince kayar); yabancı anahtarı öteki bağlar gibi Aşama 2'dedir.
ALTER TABLE markalama_birimi
  ADD COLUMN hurda_is_emri_id int CONSTRAINT markalama_birimi_hurda_is_emri_pozitif CHECK (hurda_is_emri_id > 0),
  -- Aynı parçanın başka markalama operasyonunda verilmiş numarası: hurda bir kez sayılır.
  ADD COLUMN hurda_ayni_birim_id int CONSTRAINT markalama_birimi_hurda_ayni_birim REFERENCES markalama_birimi (id),
  ADD COLUMN hurda_yazilmama_nedeni text CONSTRAINT markalama_birimi_hurda_yazilmama_degeri
    CHECK (hurda_yazilmama_nedeni IN ('emir-kapali', 'dagitilmis', 'kol', 'kilitli', 'smartes', 'yazilamiyor')),
  ADD CONSTRAINT markalama_birimi_hurda_bagi_hurdada
    CHECK (durum = 'hurda' OR num_nonnulls(hurda_is_emri_id, hurda_ayni_birim_id, hurda_yazilmama_nedeni) = 0),
  ADD CONSTRAINT markalama_birimi_hurda_bagi_tek CHECK (num_nonnulls(hurda_is_emri_id, hurda_yazilmama_nedeni) <= 1),
  ADD CONSTRAINT markalama_birimi_hurda_ayni_birim_bagli CHECK (hurda_ayni_birim_id IS NULL OR hurda_is_emri_id IS NOT NULL);
CREATE INDEX markalama_birimi_hurda_ayni_birim_idx ON markalama_birimi (hurda_ayni_birim_id) WHERE hurda_ayni_birim_id IS NOT NULL;
