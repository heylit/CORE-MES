-- 4248 G5 (4218 ek 2 a): üretim akışından gönderilen teslimin izi. stok_hareketi.is_emri_id teslimde ve sarfta da dolu olduğundan
-- akıştan, hangi adımın çıktısı için ve rota dışıysa hangi gerekçeyle gönderildiği ayrı satırda durur; sonraki adım bu yeri de kaynak sayar.
CREATE TABLE stok_uretim_akisi_teslimi (
  teslim_id int PRIMARY KEY CONSTRAINT stok_uretim_akisi_teslimi_teslim REFERENCES stok_teslim ON DELETE RESTRICT,
  uretim_emri_id int NOT NULL CONSTRAINT stok_uretim_akisi_teslimi_emir CHECK (uretim_emri_id > 0), -- Aşama 2: yabancı anahtar ayrı göçle (STK6 b)
  kaynak_is_emri_id int NOT NULL CONSTRAINT stok_uretim_akisi_teslimi_is_emri CHECK (kaynak_is_emri_id > 0), -- iş emri yenilenebilir; bağ kimlikle
  rota_disi boolean NOT NULL,
  gerekce text CONSTRAINT stok_uretim_akisi_teslimi_gerekce_bicimi CHECK (btrim(gerekce) = gerekce AND length(gerekce) BETWEEN 3 AND 200),
  kisi_id int NOT NULL REFERENCES kisi,
  zaman timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT stok_uretim_akisi_teslimi_gerekceli CHECK (rota_disi = (gerekce IS NOT NULL))
);
-- Sonraki adımın tüketimi ve akış okuması emre göre arar.
CREATE INDEX stok_uretim_akisi_teslimi_emir ON stok_uretim_akisi_teslimi (uretim_emri_id, kaynak_is_emri_id);
CREATE TRIGGER stok_uretim_akisi_teslimi_degismez BEFORE UPDATE OR DELETE ON stok_uretim_akisi_teslimi
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER stok_uretim_akisi_teslimi_bosaltilmaz BEFORE TRUNCATE ON stok_uretim_akisi_teslimi
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
