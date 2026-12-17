-- 4551 a: Teklif Talep Formu'nun bu talep için yazılan metinleri (yan panel). Boş alan (NULL) formun ayardaki metnidir; "Ayardaki
-- metne dön" alanı NULL yapar. Firmalı formun son teklif tarihi teklif isteği satırındadır; buradaki tarih yalnız genel form içindir.
CREATE TABLE satin_alma_talep_formu (
  talep_id uuid PRIMARY KEY REFERENCES satin_alma_talep ON DELETE CASCADE,
  giris text CONSTRAINT satin_alma_talep_formu_giris CHECK (giris IS NULL OR length(giris) <= 1000),
  kapanis text CONSTRAINT satin_alma_talep_formu_kapanis CHECK (kapanis IS NULL OR length(kapanis) <= 1000),
  alt text CONSTRAINT satin_alma_talep_formu_alt CHECK (alt IS NULL OR length(alt) <= 200),
  genel_sartlar text[] CONSTRAINT satin_alma_talep_formu_sartlar
    CHECK (genel_sartlar IS NULL OR (cardinality(genel_sartlar) <= 10 AND array_position(genel_sartlar, NULL) IS NULL)),
  genel_son_tarih date,
  surum integer NOT NULL DEFAULT 1,
  guncelleyen_kisi_id int NOT NULL REFERENCES kisi,
  guncelleme timestamptz NOT NULL DEFAULT now()
);
