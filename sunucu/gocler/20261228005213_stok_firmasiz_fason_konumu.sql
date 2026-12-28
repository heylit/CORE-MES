-- Firması seçilmemiş fasona giden parça tek bir konumda durur; firma seçilince firmanın konumuna geçer (5382). Elle açılmış firmasız fason
-- konumları işaretsiz kalır. firma_yeri: konumdaki parça fabrikada değil, bir firmadadır; stok sorguları bu soruyu yalnız buradan sorar.
ALTER TABLE stok_konum
  ADD COLUMN firmasiz_fason boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT stok_konum_firmasiz_fason CHECK (NOT firmasiz_fason OR (tur = 'fason' AND firma_id IS NULL AND aktif));
ALTER TABLE stok_konum
  ADD COLUMN firma_yeri boolean NOT NULL GENERATED ALWAYS AS (firma_id IS NOT NULL OR firmasiz_fason) STORED;
CREATE UNIQUE INDEX stok_konum_firmasiz_fason_tek ON stok_konum (firmasiz_fason) WHERE firmasiz_fason;
