-- Adım bittikten sonra ardılın beklediği, adetten bağımsız süre (4366 a; kuruma, yaşlandırma). Boş: bekleme yok; dakika saklanır.
ALTER TABLE rota_adimi ADD COLUMN bekleme_dk numeric(10, 4)
  CONSTRAINT rota_adimi_bekleme CHECK (bekleme_dk > 0 AND bekleme_dk <= 99999);
