-- 4985: bitmiş ya da iptal edilmiş işten artan işlenmiş parçanın onayla başka işe geçişi. Parça yerinde kalır; yer, lot, hâl ve kalite değişmediği
-- için hareket yazılamaz, devir buradan okunur. son_hareket_id: devirden önce yazılmış son hareket; sıra zamandan değil ondan okunur.
CREATE TABLE stok_artan_devri (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  malzeme_id integer NOT NULL REFERENCES malzeme_katalog_karti (no),
  konum_id int NOT NULL REFERENCES stok_konum,
  parti_id bigint,
  statu_id int NOT NULL REFERENCES recete_rota_statu (id),
  kalite_durumu text NOT NULL CONSTRAINT stok_artan_devri_kalite CHECK (kalite_durumu IN ('serbest', 'sartli')),
  miktar numeric(14,3) NOT NULL CONSTRAINT stok_artan_devri_miktar_pozitif CHECK (miktar > 0),
  eski_emir_id int NOT NULL REFERENCES uretim_emri (id),
  yeni_emir_id int NOT NULL REFERENCES uretim_emri (id),
  son_hareket_id bigint NOT NULL REFERENCES stok_hareketi (id),
  geri_alinan_id int CONSTRAINT stok_artan_devri_tek_geri_alma UNIQUE REFERENCES stok_artan_devri (id),
  kisi_id int NOT NULL REFERENCES kisi (id),
  zaman timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT stok_artan_devri_parti_malzemesi FOREIGN KEY (parti_id, malzeme_id) REFERENCES stok_parti (id, malzeme_id),
  CONSTRAINT stok_artan_devri_iki_is CHECK (eski_emir_id <> yeni_emir_id)
);
CREATE INDEX stok_artan_devri_malzeme_idx ON stok_artan_devri (malzeme_id);
CREATE INDEX stok_artan_devri_eski_idx ON stok_artan_devri (eski_emir_id);
CREATE INDEX stok_artan_devri_yeni_idx ON stok_artan_devri (yeni_emir_id);
CREATE TRIGGER stok_artan_devri_degismez BEFORE UPDATE OR DELETE ON stok_artan_devri FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER stok_artan_devri_bosaltilmaz BEFORE TRUNCATE ON stok_artan_devri FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
