-- 4706 (Risk c): başlatma kaydı kartın okutulduğunu mu yoksa istasyondaki malzemeden sistemce mi bulunduğunu söyler. Eski ve gerekçeli
-- satırlarda boştur.
ALTER TABLE stok_refakat_baslatma
  ADD COLUMN kaynak text,
  ADD CONSTRAINT stok_refakat_baslatma_kaynak_degeri CHECK (kaynak IS NULL OR (kaynak IN ('okutuldu', 'sistem') AND refakat_partisi_id IS NOT NULL));
