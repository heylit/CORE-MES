-- 4474: başlamamış emrin adedi doğrudan değişir; eski ve yeni adet, kişi, an ve neden yalnız eklenen defterde kalır (emrin kayıt defteri
-- buradan okur; neden emrin satırında tutulmaz).
CREATE TABLE uretim_emirleri_adet_degisimi (
  id int GENERATED ALWAYS AS IDENTITY CONSTRAINT uretim_emirleri_adet_degisimi_tekil PRIMARY KEY,
  uretim_emri_id int NOT NULL CONSTRAINT uretim_emirleri_adet_degisimi_emir REFERENCES uretim_emri (id),
  eski_adet int NOT NULL CONSTRAINT uretim_emirleri_adet_degisimi_eski CHECK (eski_adet > 0),
  yeni_adet int NOT NULL CONSTRAINT uretim_emirleri_adet_degisimi_yeni CHECK (yeni_adet > 0),
  neden text NOT NULL CONSTRAINT uretim_emirleri_adet_degisimi_neden CHECK (btrim(neden) <> '' AND char_length(neden) <= 500),
  kisi_id int NOT NULL CONSTRAINT uretim_emirleri_adet_degisimi_kisi REFERENCES kisi (id),
  zaman timestamptz NOT NULL,
  CONSTRAINT uretim_emirleri_adet_degisimi_farkli CHECK (eski_adet <> yeni_adet)
);
CREATE INDEX uretim_emirleri_adet_degisimi_emir_dizini ON uretim_emirleri_adet_degisimi (uretim_emri_id, id);

CREATE TRIGGER uretim_emirleri_adet_degisimi_degismez BEFORE UPDATE OR DELETE ON uretim_emirleri_adet_degisimi
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER uretim_emirleri_adet_degisimi_bosaltilmaz BEFORE TRUNCATE ON uretim_emirleri_adet_degisimi
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
