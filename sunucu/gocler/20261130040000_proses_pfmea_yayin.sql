-- PFMEA adım 7 sonuç (3923-4; karar 3923 a, AIAG-VDA El Kitabı): Yüksek AP'li zincir aksiyonsuz kalacaksa gerekçesi yazılır; PFMEA
-- yayınlanınca o anki içeriği donmuş bir revizyon olarak saklanır. Yalnız ekler: yeni boş tablo ve boş olabilen sütun.

ALTER TABLE proses_pfmea_satiri
  ADD COLUMN gerekce text CONSTRAINT proses_pfmea_satiri_gerekce CHECK (gerekce IS NULL OR (btrim(gerekce) <> '' AND char_length(gerekce) <= 300));

-- Yayın defteri: revizyon parça başına 1'den artar; içerik yayın anındaki PFMEA'dır (planlama, yapı, zincirler, aksiyonlar, öncelikler).
-- Defter yalnız eklenir: yayınlanmış revizyon değişmez, silinmez.
CREATE TABLE proses_pfmea_yayin (
  malzeme_id int NOT NULL REFERENCES proses_pfmea,
  revizyon int NOT NULL CONSTRAINT proses_pfmea_yayin_revizyon CHECK (revizyon > 0),
  pfmea_surum int NOT NULL CONSTRAINT proses_pfmea_yayin_surum CHECK (pfmea_surum > 0),
  yayinlayan_kisi_id int NOT NULL REFERENCES kisi,
  yayin timestamptz NOT NULL DEFAULT now(),
  icerik jsonb NOT NULL,
  PRIMARY KEY (malzeme_id, revizyon),
  CONSTRAINT proses_pfmea_yayin_surum_tekil UNIQUE (malzeme_id, pfmea_surum)
);
CREATE INDEX proses_pfmea_yayin_yayinlayan_idx ON proses_pfmea_yayin (yayinlayan_kisi_id);

CREATE TRIGGER proses_pfmea_yayin_degismez BEFORE UPDATE OR DELETE ON proses_pfmea_yayin
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER proses_pfmea_yayin_bosaltilmaz BEFORE TRUNCATE ON proses_pfmea_yayin
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
