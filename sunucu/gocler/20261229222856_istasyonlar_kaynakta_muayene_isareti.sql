-- 5526: kaynağında muayene tipini koddan değil işaretten tanır; birden çok tip işaretlenebilir. Yalnız ekleme; tek yazım KYM tipinin işaretidir.
ALTER TABLE istasyonlar_operasyon_tipi
  ADD COLUMN kaynakta_muayene boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT istasyonlar_operasyon_tipi_muayene_gkk_degil CHECK (NOT kaynakta_muayene OR kod <> 'GKK');
UPDATE istasyonlar_operasyon_tipi SET kaynakta_muayene = true WHERE kod = 'KYM';
