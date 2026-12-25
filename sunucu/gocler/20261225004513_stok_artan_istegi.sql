-- 4985: işi bitmiş işten artan parçayı bekleyen operatörün Planlama'ya isteği. Aynı iş ve operasyon için tek açık istek; parça verilince ya da
-- iş kapanınca kapanır.
CREATE TABLE stok_artan_istegi (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  uretim_emri_id int NOT NULL REFERENCES uretim_emri (id),
  malzeme_id integer NOT NULL REFERENCES malzeme_katalog_karti (no),
  statu_id int NOT NULL REFERENCES recete_rota_statu (id),
  kisi_id int NOT NULL REFERENCES kisi (id),
  zaman timestamptz NOT NULL DEFAULT now(),
  kapandi timestamptz,
  CONSTRAINT stok_artan_istegi_kapanis_sonra CHECK (kapandi >= zaman)
);
CREATE UNIQUE INDEX stok_artan_istegi_tek_acik ON stok_artan_istegi (uretim_emri_id, malzeme_id, statu_id) WHERE kapandi IS NULL;
CREATE INDEX stok_artan_istegi_acik_malzeme_idx ON stok_artan_istegi (malzeme_id) WHERE kapandi IS NULL;
