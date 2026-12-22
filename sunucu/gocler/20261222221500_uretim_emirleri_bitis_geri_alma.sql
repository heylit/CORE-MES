-- 4695: eksik adetle bitirilmiş adım yeniden açılıp sürer. Bitirme kaydı değişmez defterdedir; geri alındığı burada durur, "adım bitti mi"
-- diye o kaydı okuyan yerler bu izi de görür. Yalnız ekler: var olan veri değişmez.
CREATE TABLE uretim_emirleri_bitis_geri_alma (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  is_emri_id int NOT NULL REFERENCES uretim_emirleri_is_emri,
  -- Geri alınan bitirme kaydı; aynı kayıt iki kez geri alınamaz.
  bitir_kaydi_id int NOT NULL REFERENCES uretim_kaydi CONSTRAINT uretim_emirleri_bitis_geri_alma_kayit_tek UNIQUE,
  kisi_id int NOT NULL REFERENCES kisi,
  zaman timestamptz NOT NULL,
  eski_bitis timestamptz NOT NULL,
  eski_saglam_adet int NOT NULL CONSTRAINT uretim_emirleri_bitis_geri_alma_saglam CHECK (eski_saglam_adet >= 0),
  CONSTRAINT uretim_emirleri_bitis_geri_alma_sira CHECK (zaman >= eski_bitis)
);
CREATE INDEX uretim_emirleri_bitis_geri_alma_is_emri_idx ON uretim_emirleri_bitis_geri_alma (is_emri_id);
CREATE INDEX uretim_emirleri_bitis_geri_alma_kisi_idx ON uretim_emirleri_bitis_geri_alma (kisi_id);

CREATE TRIGGER uretim_emirleri_bitis_geri_alma_degismez BEFORE UPDATE OR DELETE ON uretim_emirleri_bitis_geri_alma
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER uretim_emirleri_bitis_geri_alma_bosaltilmaz BEFORE TRUNCATE ON uretim_emirleri_bitis_geri_alma
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
