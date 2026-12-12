-- Özellikten operasyon önerisi (4406, CAPP K2): atölyenin doldurduğu tek koşullu kurallar; öneri yalnız ön rota formuna gelir, tablo boş başlar.
CREATE TABLE proses_operasyon_kurali (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  sira int NOT NULL CONSTRAINT proses_operasyon_kurali_sira CHECK (sira BETWEEN 1 AND 9999),
  kosul text NOT NULL CONSTRAINT proses_operasyon_kurali_kosul CHECK (
    kosul IN ('tip', 'delik-ld', 'delik-cap-alti', 'delik-cap-ustu', 'dis-adayi', 'ic-radyus-alti', 'pah', 'havsa', 'metin', 'sertifika')),
  esik numeric CONSTRAINT proses_operasyon_kurali_esik CHECK (esik IS NULL OR esik > 0),
  deger text CONSTRAINT proses_operasyon_kurali_deger CHECK (deger IS NULL OR btrim(deger) <> ''),
  operasyon_tipi_id int NOT NULL CONSTRAINT proses_operasyon_kurali_tip REFERENCES istasyonlar_operasyon_tipi,
  tanim text CONSTRAINT proses_operasyon_kurali_tanim CHECK (tanim IS NULL OR btrim(tanim) <> ''),
  aktif boolean NOT NULL DEFAULT true,
  surum int NOT NULL DEFAULT 1 CONSTRAINT proses_operasyon_kurali_surum CHECK (surum > 0),
  olusturan_kisi_id int NOT NULL REFERENCES kisi,
  olusturma timestamptz NOT NULL DEFAULT now(),
  guncelleyen_kisi_id int NOT NULL REFERENCES kisi,
  guncelleme timestamptz NOT NULL DEFAULT now(),
  -- Eşik isteyen koşulda eşik, değer isteyen koşulda değer zorunlu; ötekilerde boş (değer listesi sözleşmede, liste değişince göç gerekmesin).
  CONSTRAINT proses_operasyon_kurali_parametre CHECK (
    (esik IS NOT NULL) = (kosul IN ('delik-ld', 'delik-cap-alti', 'delik-cap-ustu', 'ic-radyus-alti'))
    AND (deger IS NOT NULL) = (kosul IN ('tip', 'delik-ld', 'metin', 'sertifika')))
);
