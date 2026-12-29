-- 5529: kaynağında muayene parça kısım kısım gönderildikçe onaylanır; her onayın sağlam ve red adedi kendi satırındadır. Yalnız ekleme: yeni tablo.
CREATE TABLE uretim_emirleri_muayene_onayi (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  -- Kaynağında muayene adımı.
  is_emri_id int NOT NULL CONSTRAINT uretim_emirleri_muayene_onayi_is_emri REFERENCES uretim_emirleri_is_emri (id),
  saglam int NOT NULL CONSTRAINT uretim_emirleri_muayene_onayi_saglam CHECK (saglam >= 0),
  red int NOT NULL CONSTRAINT uretim_emirleri_muayene_onayi_red CHECK (red >= 0),
  kisi_id int NOT NULL REFERENCES kisi,
  zaman timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uretim_emirleri_muayene_onayi_adet CHECK (saglam + red > 0)
);
CREATE INDEX uretim_emirleri_muayene_onayi_is_emri_idx ON uretim_emirleri_muayene_onayi (is_emri_id);
CREATE TRIGGER uretim_emirleri_muayene_onayi_degismez BEFORE UPDATE OR DELETE ON uretim_emirleri_muayene_onayi
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER uretim_emirleri_muayene_onayi_bosaltilmaz BEFORE TRUNCATE ON uretim_emirleri_muayene_onayi
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
