-- 4850: SmartES emrinin bağı koparılıp aynı SmartES işi yeni emirle baştan alınınca iki emir ve sökülen adım bağları kayda geçer. Yalnız yeni
-- tablolar: var olan satır değişmez.
CREATE TABLE uretim_emirleri_smartes_kopma (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  eski_emir_id int NOT NULL REFERENCES uretim_emri (id) CONSTRAINT uretim_emirleri_smartes_kopma_eski_tek UNIQUE,
  yeni_emir_id int NOT NULL REFERENCES uretim_emri (id) CONSTRAINT uretim_emirleri_smartes_kopma_yeni_tek UNIQUE,
  gerekce text NOT NULL CONSTRAINT uretim_emirleri_smartes_kopma_gerekce CHECK (btrim(gerekce) <> '' AND length(gerekce) <= 200),
  kisi_id int NOT NULL REFERENCES kisi (id),
  zaman timestamptz NOT NULL,
  -- Yazılmadan kapanan SmartES kayıtları: sayım ve fire satırı, hareket.
  kapanan_sayim int NOT NULL CONSTRAINT uretim_emirleri_smartes_kopma_kapanan_sayim CHECK (kapanan_sayim >= 0),
  kapanan_hareket int NOT NULL CONSTRAINT uretim_emirleri_smartes_kopma_kapanan_hareket CHECK (kapanan_hareket >= 0),
  CONSTRAINT uretim_emirleri_smartes_kopma_iki_emir CHECK (yeni_emir_id > eski_emir_id)
);
CREATE TABLE uretim_emirleri_smartes_kopma_adimi (
  kopma_id int NOT NULL REFERENCES uretim_emirleri_smartes_kopma (id),
  eski_is_emri_id int NOT NULL REFERENCES uretim_emirleri_is_emri (id),
  smartes_id bigint NOT NULL,
  -- Yeni emrin adımının başladığı adet ve eski adımın o anki sağlamı.
  smartes_adet int NOT NULL CONSTRAINT uretim_emirleri_smartes_kopma_adimi_smartes_adet CHECK (smartes_adet >= 0),
  core_adet int NOT NULL,
  kapanan int NOT NULL,
  kapanan_fire int NOT NULL,
  PRIMARY KEY (kopma_id, eski_is_emri_id)
);
CREATE INDEX uretim_emirleri_smartes_kopma_adimi_adim ON uretim_emirleri_smartes_kopma_adimi (eski_is_emri_id);

CREATE TRIGGER uretim_emirleri_smartes_kopma_degismez BEFORE UPDATE OR DELETE ON uretim_emirleri_smartes_kopma FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER uretim_emirleri_smartes_kopma_bosaltilmaz BEFORE TRUNCATE ON uretim_emirleri_smartes_kopma FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER uretim_emirleri_smartes_kopma_adimi_degismez BEFORE UPDATE OR DELETE ON uretim_emirleri_smartes_kopma_adimi FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER uretim_emirleri_smartes_kopma_adimi_bosaltilmaz BEFORE TRUNCATE ON uretim_emirleri_smartes_kopma_adimi FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
