-- 4694: kalite hatalı parçayı karardan önce inceler (kök neden, bulgu, ölçümler). Her kaydediş yeni satırdır, önceki okunur kalır; karar
-- üretim emirlerinin hatalı kaydındadır ve burada tekrarlanmaz.
CREATE TABLE kalite_merkezi_hatali_inceleme (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  hatali_kaydi_id int NOT NULL REFERENCES uretim_emirleri_hatali_kaydi (id),
  sira int NOT NULL CONSTRAINT kalite_merkezi_hatali_inceleme_sira CHECK (sira > 0),
  kok_neden text CONSTRAINT kalite_merkezi_hatali_inceleme_kok_neden CHECK (
    kok_neden IN ('takim', 'tezgah', 'program', 'baglama', 'malzeme', 'operasyon', 'olcum', 'belirlenemedi')),
  bulgu text CONSTRAINT kalite_merkezi_hatali_inceleme_bulgu CHECK (btrim(bulgu) <> '' AND char_length(bulgu) <= 2000),
  olcumler jsonb NOT NULL CONSTRAINT kalite_merkezi_hatali_inceleme_olcumler CHECK (jsonb_typeof(olcumler) = 'array' AND octet_length(olcumler::text) <= 16384),
  kisi_id int NOT NULL REFERENCES kisi (id),
  zaman timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT kalite_merkezi_hatali_inceleme_tek UNIQUE (hatali_kaydi_id, sira)
);
CREATE INDEX kalite_merkezi_hatali_inceleme_kisi_idx ON kalite_merkezi_hatali_inceleme (kisi_id);

CREATE TRIGGER kalite_merkezi_hatali_inceleme_degismez BEFORE UPDATE OR DELETE ON kalite_merkezi_hatali_inceleme
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER kalite_merkezi_hatali_inceleme_bosaltilmaz BEFORE TRUNCATE ON kalite_merkezi_hatali_inceleme
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
