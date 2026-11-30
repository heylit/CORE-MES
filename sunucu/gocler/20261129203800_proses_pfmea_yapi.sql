-- PFMEA yedi adım (3923-2; karar 3923 a, AIAG-VDA El Kitabı): 1 planlama (kapsam, tarih, ekip), 2 yapı (operasyonun 4M iş öğeleri),
-- 3 işlev (adım ve iş öğesi işlevi, ürün karakteristiği balonu). Hata zincirinin nedeni iş öğesine bağlanabilir. Yalnız ekler: yeni boş
-- tablolar ve boş olabilen sütunlar; var olan hiçbir satır değişmez. Belge bütün yazılır ve proses_pfmea.surum artar (3848-2 ile aynı).

ALTER TABLE proses_pfmea
  ADD COLUMN kapsam text CONSTRAINT proses_pfmea_kapsam CHECK (kapsam IS NULL OR (btrim(kapsam) <> '' AND char_length(kapsam) <= 1000)),
  ADD COLUMN baslangic date,
  ADD COLUMN hedef_tarih date,
  ADD CONSTRAINT proses_pfmea_tarihler CHECK (baslangic IS NULL OR hedef_tarih IS NULL OR hedef_tarih >= baslangic);

-- Ekip metindir: PFMEA yazan rollerin kişi listesi okuma yetkisi yok (3848-2 ile aynı gerekçe).
CREATE TABLE proses_pfmea_ekip (
  malzeme_id int NOT NULL REFERENCES proses_pfmea,
  sira int NOT NULL CONSTRAINT proses_pfmea_ekip_sira CHECK (sira > 0),
  ad text NOT NULL CONSTRAINT proses_pfmea_ekip_ad CHECK (btrim(ad) <> '' AND char_length(ad) <= 80),
  gorev text CONSTRAINT proses_pfmea_ekip_gorev CHECK (gorev IS NULL OR (btrim(gorev) <> '' AND char_length(gorev) <= 80)),
  PRIMARY KEY (malzeme_id, sira)
);

-- İş öğesi (4M, gerekirse metot ve ölçüm): operasyonun nedenleri taşıyan öğesi. Operasyon ürünün kalıcı OP numarasıdır.
CREATE TABLE proses_pfmea_is_ogesi (
  malzeme_id int NOT NULL REFERENCES proses_pfmea,
  sira int NOT NULL CONSTRAINT proses_pfmea_is_ogesi_sira CHECK (sira > 0),
  op_no int NOT NULL,
  tur text NOT NULL CONSTRAINT proses_pfmea_is_ogesi_tur CHECK (tur IN ('insan', 'makine', 'malzeme', 'ortam', 'metot', 'olcum')),
  ad text NOT NULL CONSTRAINT proses_pfmea_is_ogesi_ad CHECK (btrim(ad) <> '' AND char_length(ad) <= 120),
  PRIMARY KEY (malzeme_id, sira),
  CONSTRAINT proses_pfmea_is_ogesi_operasyon FOREIGN KEY (malzeme_id, op_no) REFERENCES rota_op_numarasi
);

-- İşlev: iş öğesi boşsa adımın işlevidir. Balon Kalite Merkezi'ndeki ürün karakteristiğidir (numarayla, 3848-2 ile aynı).
CREATE TABLE proses_pfmea_islev (
  malzeme_id int NOT NULL REFERENCES proses_pfmea,
  sira int NOT NULL CONSTRAINT proses_pfmea_islev_sira CHECK (sira > 0),
  op_no int NOT NULL,
  is_ogesi_sira int,
  metin text NOT NULL CONSTRAINT proses_pfmea_islev_metin CHECK (btrim(metin) <> '' AND char_length(metin) <= 200),
  balon_no int CONSTRAINT proses_pfmea_islev_balon_no CHECK (balon_no > 0),
  PRIMARY KEY (malzeme_id, sira),
  CONSTRAINT proses_pfmea_islev_operasyon FOREIGN KEY (malzeme_id, op_no) REFERENCES rota_op_numarasi,
  CONSTRAINT proses_pfmea_islev_is_ogesi FOREIGN KEY (malzeme_id, is_ogesi_sira) REFERENCES proses_pfmea_is_ogesi (malzeme_id, sira)
);

-- Hata zincirinin nedeni (FC) bir iş öğesinde doğar; boş olabilir (eski zincirler ve iş öğesi yazılmamış yapı).
ALTER TABLE proses_pfmea_satiri
  ADD COLUMN neden_is_ogesi_sira int,
  ADD CONSTRAINT proses_pfmea_satiri_neden_is_ogesi FOREIGN KEY (malzeme_id, neden_is_ogesi_sira) REFERENCES proses_pfmea_is_ogesi (malzeme_id, sira);
