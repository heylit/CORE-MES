-- 5453: "telafi gerekmiyor" kararı; hurda ve redle eksilen adet Bekleyen işler'den kişi ve nedenle düşer. Yalnız ekleme: yeni tablo.
CREATE TABLE uretim_emirleri_telafi_vazgecisi (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  -- Telafi hesabının kökü (telafi emrinin kaynağı olacak emir).
  kaynak_emir_id int NOT NULL CONSTRAINT uretim_emirleri_telafi_vazgecisi_emir REFERENCES uretim_emri (id),
  -- Vazgeçilen adet; vazgeçilenin telafisi sonradan açılırsa o kadarı eksi satırla geri alınır.
  adet int NOT NULL CONSTRAINT uretim_emirleri_telafi_vazgecisi_adet CHECK (adet <> 0),
  neden text NOT NULL CONSTRAINT uretim_emirleri_telafi_vazgecisi_neden CHECK (btrim(neden) <> '' AND char_length(neden) <= 500),
  kisi_id int NOT NULL REFERENCES kisi,
  zaman timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX uretim_emirleri_telafi_vazgecisi_emir_idx ON uretim_emirleri_telafi_vazgecisi (kaynak_emir_id);
CREATE TRIGGER uretim_emirleri_telafi_vazgecisi_degismez BEFORE UPDATE OR DELETE ON uretim_emirleri_telafi_vazgecisi
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER uretim_emirleri_telafi_vazgecisi_bosaltilmaz BEFORE TRUNCATE ON uretim_emirleri_telafi_vazgecisi
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
