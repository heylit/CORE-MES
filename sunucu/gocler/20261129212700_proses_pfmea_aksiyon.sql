-- PFMEA adım 6 optimizasyon (3923-3; karar 3923 a, AIAG-VDA El Kitabı): zincir başına birden çok önleme ya da tespit aksiyonu ve aksiyon
-- sonrası şiddet, olasılık, tespit puanı. Eski satırdaki tek aksiyon yeni tabloya KOPYALANIR; eski sütunlar silinmez, türü değişmez.
-- Uygulama bundan sonra eski sütunlara yazmaz (zincir kaydı onları boş yazar); aksiyonun tek kaynağı proses_pfmea_aksiyon olur.

CREATE TABLE proses_pfmea_aksiyon (
  malzeme_id int NOT NULL,
  satir_sira int NOT NULL,
  sira int NOT NULL CONSTRAINT proses_pfmea_aksiyon_sira CHECK (sira > 0),
  tur text NOT NULL CONSTRAINT proses_pfmea_aksiyon_tur CHECK (tur IN ('onleme', 'tespit')),
  metin text NOT NULL CONSTRAINT proses_pfmea_aksiyon_metin CHECK (btrim(metin) <> '' AND char_length(metin) <= 300),
  -- Sorumlu metindir (3848-2 ile aynı gerekçe: PFMEA yazan rollerin kişi listesi okuma yetkisi yok).
  sorumlu text CONSTRAINT proses_pfmea_aksiyon_sorumlu CHECK (sorumlu IS NULL OR (btrim(sorumlu) <> '' AND char_length(sorumlu) <= 80)),
  son_gun date,
  durum text NOT NULL DEFAULT 'acik' CONSTRAINT proses_pfmea_aksiyon_durum CHECK (durum IN ('acik', 'tamam', 'iptal')),
  tamamlanma date,
  kanit text CONSTRAINT proses_pfmea_aksiyon_kanit CHECK (kanit IS NULL OR (btrim(kanit) <> '' AND char_length(kanit) <= 300)),
  PRIMARY KEY (malzeme_id, satir_sira, sira),
  -- Zincir listesi bütün yazılır (sil ve ekle): aksiyonlar zincirle birlikte gider ve yeniden yazılır.
  CONSTRAINT proses_pfmea_aksiyon_satir FOREIGN KEY (malzeme_id, satir_sira) REFERENCES proses_pfmea_satiri (malzeme_id, sira) ON DELETE CASCADE,
  CONSTRAINT proses_pfmea_aksiyon_tamamlanma CHECK (durum = 'tamam' OR tamamlanma IS NULL)
);

ALTER TABLE proses_pfmea_satiri
  ADD COLUMN sonra_siddet smallint CONSTRAINT proses_pfmea_satiri_sonra_siddet CHECK (sonra_siddet BETWEEN 1 AND 10),
  ADD COLUMN sonra_olasilik smallint CONSTRAINT proses_pfmea_satiri_sonra_olasilik CHECK (sonra_olasilik BETWEEN 1 AND 10),
  ADD COLUMN sonra_tespit smallint CONSTRAINT proses_pfmea_satiri_sonra_tespit CHECK (sonra_tespit BETWEEN 1 AND 10);

-- Eski aksiyonun türü kayıtlı değildi: önleme sayılır (el kitabında önce önleme). Kapanmış aksiyonun tarihi bilinmiyor: tamamlanma boş.
INSERT INTO proses_pfmea_aksiyon (malzeme_id, satir_sira, sira, tur, metin, sorumlu, son_gun, durum)
SELECT malzeme_id, sira, 1, 'onleme', aksiyon, aksiyon_sorumlu, aksiyon_son_gun, CASE WHEN aksiyon_kapandi THEN 'tamam' ELSE 'acik' END
  FROM proses_pfmea_satiri WHERE aksiyon IS NOT NULL;

DO $$
BEGIN
  IF (SELECT count(*) FROM proses_pfmea_satiri WHERE aksiyon IS NOT NULL) <> (SELECT count(*) FROM proses_pfmea_aksiyon) THEN
    RAISE EXCEPTION 'PFMEA aksiyon kopyası eksik: eski aksiyon sayısı yeni tablodakine eşit değil.';
  END IF;
END $$;
