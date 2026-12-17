-- 4543 a: talebin kategorisi (malzeme, hizmet, dış üretim, idari işler, takımhane gibi). Talep türünden ayrıdır, davranış taşımaz;
-- liste satın alma ayarlarındadır, talepte listeden seçilir ya da serbest yazılır. Var olan talepler boş kalır.
ALTER TABLE satin_alma_talep
  ADD COLUMN kategori text CONSTRAINT satin_alma_talep_kategori CHECK (kategori IS NULL OR (btrim(kategori) = kategori AND kategori <> '' AND length(kategori) <= 60));

CREATE TABLE satin_alma_talep_kategorisi (
  ad text PRIMARY KEY CONSTRAINT satin_alma_talep_kategorisi_ad CHECK (btrim(ad) = ad AND ad <> '' AND length(ad) <= 60),
  sira smallint NOT NULL DEFAULT 0
);
INSERT INTO satin_alma_talep_kategorisi (ad, sira) VALUES ('Malzeme', 0), ('Hizmet', 1), ('Dış üretim', 2), ('İdari işler', 3), ('Takımhane', 4);
